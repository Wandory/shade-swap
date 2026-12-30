import { showLP } from './lp-view.js'
import './analytics.css'
import { speeds } from './power.js'
import { localMetrics, percentile, periods } from './analytics.js'
import { feeFor } from './route.js'
import { el } from './ui.js'

const fmt = (n) => n.toLocaleString('en-US', { maximumSignificantDigits: 4 })
const pct = (n) => n.toFixed(2) + '%'
const date = (d) =>
  new Date(d).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
function card(host, title, value, sub, cls = '') {
  const box = el('div', '', 'stat ' + cls)
  box.append(el('span', title), el('strong', value), el('small', sub))
  host.append(box)
  return box
}
function bar(host, label, value, fraction) {
  const row = el('div', '', 'statLine'),
    track = el('div', '', 'track'),
    fill = el('div')
  fill.style.width = Math.max(0, Math.min(fraction * 100, 100)) + '%'
  track.append(fill)
  row.append(el('span', label), track, el('b', value))
  host.append(row)
}
const palette = [
  '#506eac',
  '#58a998',
  '#9badce',
  '#e5ac68',
  '#ad90c7',
  '#719cba',
]
const duration = (seconds) => {
  if (seconds == null) return '—'
  const t = Math.round(seconds)
  return (t >= 60 ? Math.floor(t / 60) + 'm ' : '') + (t % 60) + 's'
}
function block(host, title, caption, cls = '') {
  const section = el('div', '', 'stat report ' + cls)
  section.append(el('b', title), el('small', caption))
  host.append(section)
  return section
}
function line(host, key, value) {
  const row = el('div', '', 'metricRow')
  row.append(el('span', key), el('b', value))
  host.append(row)
  return row
}
function network(host, title, items, volume) {
  const box = block(host, title, 'Share of ETH payouts · this browser', 'orbit')
  const rows =
    items.length > 6
      ? [
          ...items.slice(0, 5),
          ['Other', items.slice(5).reduce((s, x) => s + x[1], 0)],
        ]
      : items
  const chart = el('div', '', 'networkChart'),
    ring = el('div', '', 'networkRing'),
    list = el('div')
  let cursor = 0
  const sectors = rows.map(([name, value], i) => {
    const share = (value / volume) * 100
    const row = line(list, name, fmt(share) + '%')
    row.style.setProperty('--swatch', palette[i])
    row.title = fmt(value) + ' ETH'
    const start = cursor
    cursor += share
    return palette[i] + ' ' + start + '% ' + cursor + '%'
  })
  ring.style.background = 'conic-gradient(' + sectors.join(',') + ')'
  const center = el('div')
  center.append(
    el('strong', String(items.length)),
    el('small', items.length === 1 ? 'network' : 'networks'),
  )
  ring.append(center)
  chart.append(ring, list)
  box.append(chart)
}
function personal(host, finishedAt) {
  host.replaceChildren()
  const { input, output, n, volume, fees, times, phases, external } =
    localMetrics(localStorage, finishedAt)
  if (n) {
    const total = phases.reduce((a, b) => a + b, 0)
    const box = block(
      host,
      'Route timing',
      'Average time per stage · ' + times.length + ' timed routes',
      'timing',
    )
    if (total) {
      const ribbon = el('div', '', 'stageStrip')
      phases.forEach((v, i) => {
        const piece = el('div')
        piece.style.width = (v / total) * 100 + '%'
        piece.style.background = palette[i]
        ribbon.append(piece)
      })
      box.append(ribbon)
      ;[
        'Deposit & funding',
        'Private transfer',
        'Return bridge',
        'Payout',
      ].forEach((label, i) => {
        line(
          box,
          label,
          duration(phases[i] / times.length) +
            ' · ' +
            fmt((100 * phases[i]) / total) +
            '%',
        ).style.setProperty('--swatch', palette[i])
      })
      box.append(
        el(
          'small',
          'Bridge includes lock, epoch wait and mint. Timings include pauses.',
        ),
      )
    } else box.append(el('small', 'No complete timing records.'))
    const speed = block(
      host,
      'Speed',
      'Ethereum entry to payout · this browser',
      'timing',
    )
    line(speed, 'Median', duration(percentile(times, 0.5)))
    line(speed, '90th percentile', duration(percentile(times, 0.9)))
    line(
      speed,
      'Under 20 minutes',
      times.length
        ? fmt((100 * times.filter((s) => s < 1200).length) / times.length) + '%'
        : '—',
    )
    line(
      speed,
      'Median including external legs',
      duration(percentile(external, 0.5)),
    )
    line(speed, 'Service fees', fmt(fees) + ' ETH')
    line(speed, 'Total paid out', fmt(volume) + ' ETH')
    network(host, 'Input networks', input, volume)
    network(host, 'Output networks', output, volume)
  } else
    block(
      host,
      'Route timings & network shares',
      'Complete a swap in this browser to see the bridge breakdown, median, P90 and both network charts. No route history is uploaded.',
      'spanAll',
    )
  const samples = Object.entries(speeds()).filter(
    ([k, v]) => Number(k) > 0 && Number.isFinite(v) && v > 0,
  )
  const bench = block(
    host,
    'Proof benchmark',
    'Local test · one proof per thread setting',
    'spanAll',
  )
  const btn = el('button', 'Open Performance ↗', 'reloadData')
  btn.onclick = () => document.getElementById('power').click()
  bench.append(btn)
  if (samples.length) {
    const max = Math.max(...samples.map((x) => x[1]))
    samples.forEach(([k, v]) =>
      bar(bench, k + ' threads', duration(v), v / max),
    )
  }
}
function totals(rows) {
  const sum = (f) => rows.reduce((s, b) => s + f(b), 0)
  const n = sum((b) => b.swaps),
    eth = sum((b) => b.eth)
  return [
    eth,
    n,
    n ? eth / n : 0,
    n ? sum((b) => b.minutes * b.swaps) / n : 0,
    rows.length,
  ]
}
function history(host, near, { batches, minimum, funding, performance: perf }) {
  host.replaceChildren()
  if (!batches.length) {
    block(
      host,
      'ETH paid to users',
      'For privacy, totals appear after at least ' +
        minimum +
        ' new payouts and the next UTC day. Individual swaps are never listed.',
      'spanAll',
    )
  } else {
    const [eth, n, mean, time] = totals(batches)
    const volume = card(
      host,
      'Payout volume',
      fmt(eth) + ' ETH',
      'Rounded total',
      'leader',
    )
    near.pricesReady.then(() => {
      if (near.ethPrice() > 0)
        volume.lastChild.textContent =
          '≈ $' + (eth * near.ethPrice()).toFixed(2) + ' at current rates'
    })
    card(
      host,
      'Confirmed payouts',
      n.toLocaleString('en-US'),
      batches.length +
        ' reporting ' +
        (batches.length === 1 ? 'period' : 'periods'),
    )
    card(
      host,
      'Mean payout',
      fmt(mean) + ' ETH',
      'Rounded ETH volume ÷ payouts',
    )
    card(
      host,
      'All-time average',
      Math.round(time) + ' min',
      'Includes early, slower swaps',
    )
    const chart = block(
      host,
      'ETH paid to users',
      'Each bar combines payouts from one reporting period. Dates are in UTC.',
      'timeline',
    )
    const frame = el('div', '', 'plotFrame'),
      plot = el('div', '', 'batchPlot'),
      tip = el('div', '', 'plotTip')
    tip.hidden = true
    tip.setAttribute('aria-hidden', 'true')
    frame.append(plot, tip)
    chart.append(frame)
    const max = Math.max(...batches.map((b) => b.eth))
    function hide() {
      tip.hidden = true
    }
    for (const b of batches) {
      const column = el('button', '', 'batchColumn')
      const when = date(b.date)
      const text =
        fmt(b.eth) +
        ' ETH · ' +
        b.swaps +
        ' payouts · ' +
        b.minutes +
        ' min avg.'
      column.setAttribute('aria-label', when + ' · ' + text)
      column.style.setProperty(
        '--height',
        Math.max(1, max ? (b.eth / max) * 100 : 0) + '%',
      )
      column.append(el('span'))
      const show = () => {
        tip.replaceChildren(el('b', when), el('div', text))
        tip.hidden = false
        const f = frame.getBoundingClientRect(),
          c = column.getBoundingClientRect()
        tip.style.left =
          Math.max(
            0,
            Math.min(
              f.width - tip.offsetWidth,
              c.left - f.left + (c.width - tip.offsetWidth) / 2,
            ),
          ) + 'px'
      }
      column.onpointerenter = column.onfocus = column.onclick = show
      column.onpointerleave = (e) => {
        if (e.pointerType === 'mouse') hide()
      }
      column.onblur = hide
      column.onkeydown = (e) => {
        if (e.key === 'Escape') hide()
      }
      plot.append(column)
    }
    plot.onscroll = hide
    plot.scrollLeft = plot.scrollWidth
    const dates = el('div', '', 'plotDates')
    if (batches.length > 1) dates.append(el('small', date(batches[0].date)))
    dates.append(el('small', date(batches.at(-1).date)))
    chart.append(
      dates,
      el(
        'small',
        'At least ' + minimum + ' new payouts per period. Totals are rounded.',
      ),
    )
    const ledger = block(
      host,
      'Period comparison',
      'Published totals compared with the previous period',
      'ledger',
    )
    const ranges = el('div', '', 'plotTabs'),
      table = el('div')
    ledger.append(ranges, table)
    function compare(days) {
      const [a, b] = periods(batches, Date.now(), days).map(totals)
      table.replaceChildren()
      ;[
        'Volume',
        'Payouts',
        'Mean payout',
        'Average time',
        'Reporting periods',
      ].forEach((label, i) => {
        const unit = [' ETH', '', ' ETH', ' min', ''][i]
        const value = a[4] ? fmt(a[i]) + unit : '—'
        const delta =
          b[4] && a[4] && b[i]
            ? '  ' +
              (a[i] > b[i] ? '+' : '') +
              fmt(100 * (a[i] / b[i] - 1)) +
              '%'
            : ''
        line(
          table,
          label,
          value + (b[4] ? ' (' + fmt(b[i]) + unit + ')' + delta : ''),
        )
      })
      for (const b of ranges.children)
        b.setAttribute('aria-pressed', String(b.value === String(days)))
    }
    for (const days of [7, 30, 90]) {
      const button = el('button', days + 'D')
      button.value = days
      button.onclick = () => compare(days)
      ranges.append(button)
    }
    compare(7)
    if (perf) {
      card(host, 'Median', perf.median + ' min', perf.n + ' timed payouts')
      card(host, '90th percentile', perf.p90 + ' min', 'Quote to ETH payout')
      card(host, 'Under 20 minutes', perf.under20 + '%', 'Timed payouts only')
      card(
        host,
        'Recorded fees',
        fmt(perf.fees) + ' ETH',
        'Timed payouts. Older totals may include LP fees.',
      )
    }
  }
  const relay = block(
    host,
    'Relay funding',
    'Operating funds from the fee collector. Updated after at least three new transfers.',
    'spanAll',
  )
  if (funding) {
    line(
      relay,
      'Total ETH used for gas and OCT purchases',
      fmt(funding.totalEth) + ' ETH',
    )
    line(relay, 'Confirmed top-ups', String(funding.transfers))
  } else relay.append(el('small', 'No funding group published yet.'))
}
async function marketData(host) {
  const response = await fetch('/service/market', {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(20000),
  })
  if (!response.ok) throw Error()
  const { bridge, gas, pool, block } = await response.json()
  host.replaceChildren()
  if (pool) {
    const { sizes, amounts, fee } = pool
    const impacts = amounts.map((o, i) =>
      o == null ? null : Math.max(0, 100 * (1 - o / (amounts[0] * sizes[i]))),
    )
    const plot = el('div', '', 'stat impact')
    plot.append(
      el('b', 'Price impact'),
      el('small', 'ETH → wOCT · relative to 0.0001 ETH'),
    )
    const max = Math.max(...impacts.filter(Number.isFinite), 0.001)
    sizes.slice(1).forEach((n, j) => {
      const v = impacts[j + 1]
      bar(
        plot,
        n / 1e4 + ' ETH',
        v == null ? 'No quote' : v > 0 && v < 0.01 ? '<0.01%' : pct(v),
        v / max,
      )
    })
    plot.append(
      el(
        'small',
        'Read-only simulations at Ethereum block ' +
          block +
          '. Excludes the return trade and gas.',
      ),
    )
    host.append(plot)
    card(
      host,
      'Indicative rate',
      fmt(amounts[0] * 1e4) + ' wOCT',
      'Per ETH · small quote',
    )
    card(host, 'Pool fee', pct(Number(fee) / 10000), 'Each direction')
  } else
    card(
      host,
      'Pool',
      'Unavailable',
      'Quote provider did not respond',
      'impact',
    )
  if (gas != null) {
    card(
      host,
      'Ethereum gas',
      fmt(Number(gas) / 1e9) + ' gwei',
      'Network estimate',
    )
    card(
      host,
      'Service fee',
      fmt(Number(feeFor(BigInt(gas))) / 1e18) + ' ETH',
      'Indicative · updates with gas',
    )
  }
  if (bridge) {
    for (const [k, label] of [
      ['burn', 'Ethereum → Octra'],
      ['mint', 'Octra → Ethereum'],
    ]) {
      const remaining = Number(bridge[k]) / 1e6,
        max = Number(bridge[k + 'Max']) / 1e6,
        limit = Number(bridge[k + 'Limit']) / 1e6
      const used = max
        ? Math.min(100, Math.max(0, (1 - remaining / max) * 100))
        : 0
      const cell = card(
        host,
        label,
        fmt(remaining) + ' OCT',
        bridge.paused ? 'Bridge paused' : 'Remaining today · UTC',
        'capacity',
      )
      const dial = el('div', max ? pct(used) : '—', 'dial')
      dial.style.setProperty('--used', used + '%')
      dial.title = 'Daily capacity used'
      cell.append(
        dial,
        el('small', 'Daily cap used · ' + fmt(limit) + ' OCT per transfer'),
      )
    }
  } else
    card(
      host,
      'Bridge capacity',
      'Unavailable',
      'Could not read the bridge contract',
      'spanAll',
    )
}
export function mountActivity(panel, near, finishedAt) {
  let last = 0
  let previous
  return function load(lp = false) {
    if (lp !== previous) last = 0
    previous = lp
    if (Date.now() - last < 30000) return
    last = Date.now()
    panel.innerHTML =
      '<div class="chartHead"><h1>Analytics</h1><a href="#docs/' +
      (lp ? 'liquidity' : 'metrics') +
      '">How it’s measured ↗</a></div><div class="lpTabs" role="navigation" aria-label="Analytics views"><a href="#analytics">Overview</a><a href="#analytics/lp">Liquidity (LP)</a></div>'
    panel
      .querySelectorAll('.lpTabs a')
      [lp ? 1 : 0].setAttribute('aria-current', 'page')
    if (lp) return showLP(panel)
    panel.insertAdjacentHTML(
      'beforeend',
      '<p>Confirmed ETH payouts through Shade Swap</p><div class="statGrid" role="status">Loading totals…</div><div class="chartHead"><h2>Market &amp; bridge</h2><button class="reloadData">Refresh ↻</button></div><p>Shared Ethereum pool and bridge limits · updates every two minutes</p><div class="statGrid" role="status">Reading Ethereum…</div><div class="chartHead"><h2>Route insights</h2><small>This browser only</small></div><p>Completed swaps saved on this device</p><div class="statGrid personal"></div>',
    )
    const privatePanel = panel.querySelector('.personal')
    const toggle = el('button', 'Show my stats', 'reloadData')
    privatePanel.before(toggle)
    privatePanel.hidden = true
    toggle.setAttribute('aria-expanded', 'false')
    toggle.onclick = () => {
      privatePanel.hidden = !privatePanel.hidden
      toggle.setAttribute('aria-expanded', String(!privatePanel.hidden))
      toggle.textContent = privatePanel.hidden
        ? 'Show my stats'
        : 'Hide my stats'
      privatePanel.replaceChildren()
      if (!privatePanel.hidden) personal(privatePanel, finishedAt)
    }
    const [stats, marketPanel] = panel.querySelectorAll('.statGrid')
    const reload = panel.querySelector('.reloadData')
    reload.onclick = () => {
      last = 0
      load()
    }
    reload.disabled = true
    const report = fetch('/service/activity', {
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(10000),
    })
      .then((r) => {
        if (!r.ok) throw Error()
        return r.json()
      })
      .then((data) => history(stats, near, data))
      .catch(
        () => (stats.textContent = 'Payout data is temporarily unavailable.'),
      )
    const live = marketData(marketPanel).catch(
      () =>
        (marketPanel.textContent = 'Market data is temporarily unavailable.'),
    )
    Promise.allSettled([report, live]).then(() => (reload.disabled = false))
  }
}
