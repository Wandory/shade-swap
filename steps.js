import { labels, sequence } from './workflow.js'

// A submitted transaction is not a confirmation. Only advance() moves the cursor.
export function routeSteps({
  quoted = false,
  job,
  entry,
  exit,
  error = false,
} = {}) {
  const rows = []
  function add(text, confirmed, blocked = false) {
    rows.push({
      text,
      state: confirmed ? 'complete' : blocked ? 'blocked' : 'waiting',
    })
  }
  function external(leg, input) {
    if (leg.status === 'SKIPPED') {
      add('NEAR Intents payout skipped', false, true)
      return
    }
    const ok = leg.status === 'SUCCESS'
    const received =
      ok ||
      [
        'KNOWN_DEPOSIT_TX',
        'PROCESSING',
        'INCOMPLETE_DEPOSIT',
        'REFUNDED',
      ].includes(leg.status)
    const failed = [
      'FAILED',
      'REFUNDED',
      'INCOMPLETE_DEPOSIT',
      'EXPIRED',
    ].includes(leg.status)
    add(
      'NEAR Intents · ' + (input ? 'deposit order' : 'payout order'),
      !!leg.created,
    )
    add(
      'Payment detected on ' + (input ? leg.network : 'Ethereum'),
      received,
      !received && failed,
    )
    add(
      leg.status === 'REFUNDED'
        ? 'Funds returned'
        : leg.status === 'INCOMPLETE_DEPOSIT'
          ? 'Incomplete payment'
          : leg.status === 'EXPIRED'
            ? 'Payment window expired'
            : leg.status === 'FAILED'
              ? 'Swap failed'
              : 'Swap ' +
                (input
                  ? leg.symbol + ' → ETH'
                  : 'ETH → ' +
                    leg.symbol +
                    (leg.network ? ' on ' + leg.network : '')),
      ok,
      failed,
    )
  }
  add('Route quoted', quoted || !!job || !!entry?.created)
  if (entry) external(entry, true)
  add('Create Octra wallets A and B', !!(job?.octA && job?.octB))
  const cursor = sequence.indexOf(job?.step)
  for (const [index, key] of sequence.entries()) {
    if (key === 'done') break
    if (
      job?.back &&
      [
        'registerB',
        'registerA',
        'encrypt',
        'stealth',
        'claim',
        'decrypt',
      ].includes(key) &&
      !job.hashes?.[key]
    )
      continue
    if (key === 'claim')
      add('Transfer detected on B', !!job?.detected || cursor > index)
    if (key === 'settle' && job?.recovered)
      add('wOCT collected instead of ETH', false, true)
    else add(labels[key], cursor > index && (key !== 'settle' || !!job?.paid))
  }
  if (exit) external(exit, false)
  const next = rows.find((r) => r.state !== 'complete')
  if (
    next &&
    next.state === 'waiting' &&
    (error || job || entry?.created || exit?.created)
  )
    next.state = error ? 'blocked' : 'current'
  return rows
}
export function paintSteps(list, model) {
  const rows = routeSteps(model)
  const count = rows.filter((r) => r.state === 'complete').length
  const title = count + ' of ' + rows.length
  const signature = JSON.stringify(rows)
  if (list.dataset.steps !== signature) {
    list.dataset.steps = signature
    const items = rows.map(({ text, state }, i) => {
      const item = document.createElement('li'),
        mark = document.createElement('span')
      item.className = state
      if (state === 'current') item.setAttribute('aria-current', 'step')
      mark.textContent =
        state === 'complete' ? '✓' : state === 'blocked' ? '!' : String(i + 1)
      mark.setAttribute(
        'aria-label',
        {
          complete: 'Done',
          current: 'Current step',
          blocked: 'Stopped',
          waiting: 'Waiting',
        }[state],
      )
      item.append(mark, document.createTextNode(text))
      return item
    })
    list.replaceChildren(...items)
  }
  return { count, total: rows.length, title }
}
export function stepDetails(model, open = false) {
  const details = document.createElement('details'),
    summary = document.createElement('summary'),
    list = document.createElement('ol')
  details.className = 'stepDetails'
  details.open = open
  list.className = 'stepList'
  details.append(summary, list)
  const update = (state) => {
    const info = paintSteps(list, state)
    summary.textContent = 'Route steps · ' + info.title
    return info
  }
  return { details, update, ...update(model) }
}
