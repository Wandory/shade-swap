import { chooseAccent } from './appearance.js'
import { mountPages } from './pages.js'
import { bindExit, resendExit, payoutKey } from './market.js'
import {
  createIcons,
  Wallet,
  History,
  ArrowUpDown,
  SlidersHorizontal,
  Clipboard,
  ChevronRight,
  X,
  ChevronDown,
  Cpu,
} from 'lucide'
import {
  createPublicClient,
  http,
  formatEther,
  formatUnits,
  isAddress,
  keccak256,
  toHex,
  zeroAddress,
} from 'viem'
import { amount, estimate, token } from './engine.js'
import { mount, flow, icon, name as network } from './intents.js'
import { switchTo, useAccount, nativeReserve } from './holdings.js'
import { paintSteps, stepDetails } from './steps.js'
import { dryRun } from './trial.js'
import { measure } from './speed.js'
import {
  labels,
  sequence,
  validate,
  tick,
  service,
  replay,
  pollDelay,
  getAhead,
} from './workflow.js'
import { units, check, eq, Notice, patience } from './ethereum.js'
import {
  fresh,
  unlock,
  hasKeys,
  lock,
  cool,
  keep,
  restore,
  erase,
  keyMessage,
  openKeys,
  restoreKeys,
  depositKey,
} from './vault.js'
import { canFloat, floating, setFloat, openFloat, closeFloat, payoutFloat } from './float.js'
import {
  localWallet,
  depositAddress,
  checkDeposit,
  clearDeposit,
  spendable,
  depositReserve,
  sendBack,
  returnPlan,
} from './deposit.js'
import {
  gasFee,
  Entry,
  liquidityFee,
  netInput,
  feeFor,
  splitReserve,
} from './route.js'
import { budgets, fee as octFee } from './octra.js'
import { recover } from './recovery.js'
import { turnBack, byServer, returnable } from './rescue.js'
import {
  cores,
  threaded,
  maxLanes,
  presets,
  getLanes,
  setLanes,
  speeds,
  saveSpeed,
} from './power.js'
import {
  el,
  mark,
  toast,
  raiseToasts,
  notify,
  canNotify,
  notifyOn,
  setNotify,
  rows,
  pop,
  group,
} from './ui.js'

const $ = (id) => document.getElementById(id),
  modal = document.querySelector('dialog')
createIcons({
  icons: {
    Wallet,
    History,
    ArrowUpDown,
    SlidersHorizontal,
    Clipboard,
    ChevronRight,
    X,
    ChevronDown,
    Cpu,
  },
})
function show(title, html, action) {
  $('find')?.remove()
  $('pauseSwap')?.remove()
  delete modal.dataset.tone
  modal.classList.remove('wide')
  modal.querySelector('h2').textContent = title
  $('content').innerHTML = html
  $('content').scrollTop = 0
  if (action) $('content').querySelector('.primary').onclick = action
  if (!modal.open) {
    modal.showModal()
    raiseToasts()
  }
}
$('close').onclick = () => modal.close()
modal.addEventListener('click', (e) => {
  if (e.target === modal) modal.close()
})

let account,
  balance,
  live,
  revision = 0,
  tolerance = 300
let provider
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4)
const fmt = (x) => formatEther(x).replace(/(\.\d{7})\d+$/, '$1')
const oct = (x) =>
  Number(units(x)).toLocaleString('en-US', { maximumFractionDigits: 4 })
const input = () => amount($('amount').value)
function note(text, kind = '') {
  $('msg').textContent = text
  $('msg').dataset.kind = kind
}
function reset() {
  account = balance = null
  $('wallet').classList.remove('on')
  $('wallet').querySelector('span').textContent = 'Connect'
  near.balances()
  checkRecipient()
  refresh()
}
let walletVersion = 0
const walletCall = (method, params = []) => provider.request({ method, params })
async function readWallet(connect = false) {
  const request = ++walletVersion
  const previous = account
  try {
    const [address] = await walletCall(
      connect ? 'eth_requestAccounts' : 'eth_accounts',
    )
    check(isAddress(address), 'Connect a wallet address.')
    // Any network is fine here. The wallet switches when a swap needs it.
    const mainnet = BigInt(await walletCall('eth_chainId')) === 1n
    const value = mainnet
      ? await walletCall('eth_getBalance', [address, 'latest'])
      : String(await client.getBalance({ address }))
    check(
      typeof value === 'string' && /^(0x[0-9a-f]+|[0-9]+)$/i.test(value),
      'Could not read the ETH balance.',
    )
    const [current] = await walletCall('eth_accounts')
    if (request !== walletVersion) return false
    check(eq(address, current), 'The account changed. Connect again.')
    const funds = BigInt(value)
    const changed = !eq(account, address) || balance !== funds
    account = address
    balance = funds
    $('wallet').classList.add('on')
    $('wallet').querySelector('span').textContent = short(account)
    near.balances(changed)
    if (changed) {
      refresh()
      checkRecipient()
      autoQuote()
    }
    if (!eq(previous, account))
      toast(previous ? 'Account changed' : 'Wallet connected', short(account))
    return !previous || eq(previous, account)
  } catch (e) {
    if (request !== walletVersion) return false
    reset()
    note(
      e instanceof Notice
        ? e.message
        : e.code === 4001
          ? 'Connection request rejected.'
          : 'The wallet returned no balance. Check the connection.',
      'warn',
    )
    return false
  }
}
function syncWallet() {
  if (account && !document.hidden && !starting && !near.paying())
    void readWallet()
}
function attachWallet(candidate) {
  if (
    !candidate?.request ||
    provider === candidate ||
    account ||
    (provider && !candidate.isRabby)
  )
    return
  provider = candidate
  const changed = () => {
    if (provider === candidate && account && !starting && !near.paying())
      void readWallet()
  }
  candidate.on?.('accountsChanged', changed)
  candidate.on?.('chainChanged', changed)
}
function discoverWallet() {
  attachWallet(
    window.ethereum?.providers?.find((p) => p.isRabby) || window.ethereum,
  )
  window.dispatchEvent(new Event('eip6963:requestProvider'))
}
window.addEventListener('eip6963:announceProvider', (e) => {
  if (e.detail?.provider?.isRabby || e.detail?.info?.rdns === 'io.rabby')
    attachWallet(e.detail.provider)
})
window.addEventListener('ethereum#initialized', discoverWallet)
document.addEventListener('visibilitychange', syncWallet)
window.addEventListener('focus', syncWallet)
setInterval(syncWallet, 30000)
$('balance').onclick = () => (account ? readWallet() : $('wallet').click())
$('wallet').onclick = async () => {
  if (account) {
    const address = account
    show('Wallet', '')
    line(address, 'oct-address')
    const info = rows([
      ['Network', 'Ethereum Mainnet'],
      ['Balance', formatEther(balance) + ' ETH'],
    ])
    $('content').append(info)
    const value = info.querySelector('div:last-child dd')
    button('Copy address', () => copy(address, 'Address copied'))
    button('Refresh balance', async () => {
      if ((await readWallet()) && eq(account, address)) {
        value.textContent = formatEther(balance) + ' ETH'
        pop(value)
      } else value.textContent = 'Check the selected account and network'
    })
    button('Disconnect', () => {
      walletVersion++
      reset()
      modal.close()
      toast('Wallet disconnected', '', 'info')
    })
    return
  }
  if (!provider) discoverWallet()
  if (!provider)
    return show(
      'No wallet found',
      '<p>Install Rabby or another Ethereum wallet, or open this page in the browser inside your wallet. Then select Ethereum Mainnet.</p>',
    )
  await readWallet(true)
}
for (const button of $('parts').children)
  button.onclick = async () => {
    if (!account) return $('wallet').click()
    if (!(await readWallet())) return
    const have = near.spendable()
    if (!have) return
    const max = 'max' in button.dataset
    let n = max
      ? have.n
      : (have.n * BigInt(parseInt(button.textContent))) / 100n
    // The wallet pays the deposit gas from the same ETH.
    if (max && have.native) {
      const gas = await client.getGasPrice().catch(() => 0n)
      n -= gas * 2000000n
      if (!gas || n <= 0n)
        return note('There is not enough ETH to cover gas.', 'warn')
    }
    if (max && !have.native && have.network) {
      try {
        const wallet = provider,
          owner = account
        await switchTo(wallet, have.network)
        n -= await nativeReserve(wallet, have.network, owner, n)
        const current = near.spendable()
        check(
          wallet === provider &&
            owner === account &&
            current?.assetId === have.assetId &&
            current.network === have.network &&
            current.n === have.n &&
            eq((await wallet.request({ method: 'eth_accounts' }))[0], owner),
          'The account or asset changed. Try again.',
        )
        check(n > 0n, 'Not enough balance for network gas.')
      } catch (e) {
        return note(errorText(e), 'warn')
      }
    }
    $('amount').value = cut(formatUnits(n, have.decimals), max ? 8 : 6)
    near.clear()
  }
async function copy(text, done) {
  try {
    await navigator.clipboard.writeText(text)
    toast(done)
  } catch {
    toast('Copy it manually', 'The browser blocked the clipboard.', 'warn')
  }
}
$('paste').onclick = async () => {
  try {
    $('recipient').value = (await navigator.clipboard.readText()).trim()
    $('recipient').dispatchEvent(new Event('input'))
  } catch {
    toast('Paste it manually', 'The browser blocked the clipboard.', 'warn')
  }
}
// Report the address as it is typed, before the review.
function checkRecipient() {
  const value = $('recipient').value.trim()
  const box = $('recipient').parentElement
  const valid = near.nonEvm()
    ? !!value && !/\s/.test(value)
    : isAddress(value) && !eq(value, zeroAddress)
  const same = valid && eq(value, account)
  box.classList.toggle('good', valid && !same)
  box.classList.toggle('bad', !!value && (!valid || same))
  $('recipientHint').textContent = !value
    ? ''
    : same
      ? 'This is your connected wallet. Use a different address.'
      : valid
        ? ''
        : 'This is not a valid Ethereum address.'
}
$('recipient').oninput = checkRecipient

const client = createPublicClient({
  transport: http('https://ethereum-rpc.publicnode.com', {
    retryCount: 2,
    timeout: 14000,
  }),
  cacheTime: 0,
})
const secret = () => toHex(crypto.getRandomValues(new Uint8Array(32)))
// The fee is fixed by Ethereum gas, so it eats small amounts. Say it early.
const costly = (feeShare, impact = 0) =>
  impact > 3
    ? 'The OCT pool is small. This amount moves the price by ' +
      Number(impact.toFixed(1)) +
      '%. Send less, or split it.'
    : feeShare > 8
      ? 'Fees take about ' +
        Math.round(feeShare) +
        '% of this amount. The gas budget is fixed for this quote.'
      : ''
// Clock times make a long swap easy to plan around.
const hm = (t) =>
  new Date(t).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })
const few = (n) => String(Number(Number(n).toPrecision(4)))
// The route as a schedule, then what the payout becomes if OCT moves.
function plan({ from, to, out, got }) {
  const list = el('ol', '', 'plan')
  const start = Date.now()
  let at = 0
  const add = (minutes, chain, title, text, cls = '') => {
    at += minutes
    const item = el('li', '', cls),
      words = el('div')
    words.append(el('span', title), el('small', text))
    item.append(el('time', hm(start + at * 60000)), icon(chain), words)
    list.append(item)
  }
  const eth = (t) => t.blockchain === 'eth' && t.symbol === 'ETH'
  add(
    0,
    from.blockchain,
    'You pay ' + $('amount').value.trim() + ' ' + from.symbol,
    'On ' + network(from.blockchain) + ', confirmed in your wallet',
  )
  if (!eth(from)) add(2, 'eth', 'It becomes ETH', 'Swapped by NEAR Intents')
  add(
    2,
    'oct',
    'It moves privately on Octra',
    threaded()
      ? 'Keep this tab open'
      : 'One thread in this browser, so it is slow. Keep the screen on',
  )
  const middle = Math.round(
    13 + proofs.reduce((sum, x) => sum + usually(x), 0) / 60,
  )
  const money = '≈ ' + few(out) + ' ' + to.symbol
  const worth = got
    ? dollars(got) + ' at the OCT price now'
    : 'At the OCT price of that moment'
  if (eth(to)) add(middle, 'eth', money + ' arrives', worth, 'last')
  else {
    add(
      middle,
      'eth',
      'ETH goes to NEAR Intents',
      'Automatic payout in ' + to.symbol + ' on ' + network(to.blockchain),
    )
    add(2, to.blockchain, money + ' arrives', worth, 'last')
  }
  return { list, arrives: hm(start + at * 60000) }
}
function forecast({ to, out, got, least, arrives }) {
  const row = (move) => [
    'OCT ' + (move < 0 ? 'falls ' : 'rises ') + Math.abs(move) + '%',
    few(out * (1 + move / 100)) +
      ' ' +
      to.symbol +
      (got ? ' · ' + dollars(got * (1 + move / 100)) : ''),
    move < 0 ? 'risk' : 'gain',
  ]
  const box = el('div', '', 'forecast')
  box.append(
    el('p', 'Your payout uses the OCT price at about ' + arrives),
    rows([least ? ['You get at least', least] : row(-5), row(5)]),
  )
  return box
}
// Everything the user gives up, in one place and before any signature.
const dollars = (n) =>
  '$' +
  n.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
const ETHER = { symbol: 'ETH', blockchain: 'eth' }
function showCosts({
  from = ETHER,
  to = ETHER,
  out,
  paid,
  got,
  paidEth,
  fee,
  lp = 0,
  impact = 0,
  poolFee = 0,
  least,
  loss,
  swapIn,
}) {
  const share = (percent) => Number(percent.toFixed(2)) + '%'
  // Money first when a price is known, the share always.
  const cost = (percent) =>
    (paid ? dollars((paid * percent) / 100) + ' · ' : '') + share(percent)
  const feeShare = ((fee - lp) / paidEth) * 100
  const { list, arrives } = plan({ from, to, out, got })
  const form = $('octraForm')
  const first = !form.classList.contains('withQuote')
  const before = first && $('swapPanel').getBoundingClientRect()
  collapseAnimation?.cancel()
  form.classList.add('withQuote')
  $('limits').replaceChildren(
    list,
    forecast({ to, out, got: paid ? got : 0, least, arrives }),
    rows(
      [
        ['Gas & relay', cost(feeShare), feeShare > 5 ? 'high' : ''],
        lp > 0 && ['Liquidity · 0.5% of ETH', cost((lp / paidEth) * 100)],
        ['Price impact', cost(impact), impact > 3 ? 'high' : ''],
        ['Pool fees', cost(poolFee)],
        swapIn > 0.05 && ['Swap between networks', cost(swapIn)],
        [
          'You lose in total',
          (paid ? dollars(paid - got) + ' · ' : '') + share(loss),
          'total' + (loss > 5 ? ' high' : ''),
        ],
      ].filter(Boolean),
    ),
    Object.assign(document.createElement('small'), {
      textContent:
        'Deposit gas is separate. Unused service reserves are not refunded.' +
        (lp > 0
          ? ' The fee wallet owns the full-range wOCT/ETH positions funded by the liquidity fee.'
          : ''),
    }),
  )
  if (
    first &&
    before.width &&
    matchMedia('(min-width: 800px) and (prefers-reduced-motion: no-preference)')
      .matches
  ) {
    const panel = $('swapPanel')
    const after = panel.getBoundingClientRect()
    const dx = before.left - after.left,
      dy = before.top - after.top
    const timing = { duration: 400, easing: 'cubic-bezier(.22,1,.36,1)' }
    panel.animate(
      [
        {
          transform: 'translateY(' + dy + 'px)',
          clipPath: 'inset(0 ' + dx + 'px 0 round 24px)',
        },
        { transform: 'none', clipPath: 'inset(0 0 round 24px)' },
      ],
      timing,
    )
    for (const part of form.querySelectorAll('.swapInputs,.swapActions'))
      part.animate(
        [{ transform: 'translateX(' + dx + 'px)' }, { transform: 'none' }],
        timing,
      )
    $('limits').animate(
      [
        { opacity: 0, transform: 'translateX(-48px)' },
        { opacity: 1, transform: 'none' },
      ],
      { ...timing, delay: 55, fill: 'backwards' },
    )
  }
  risky = impact > 10 || loss > 15 ? share(loss) : null
  accepted = null
}
// A big loss needs a second press on a button that names it.
let risky = null,
  accepted = null
function agree(direct = false) {
  if (!risky) return true
  const dest = $('recipient').value.trim()
  if (direct && accepted && accepted.dest === dest && accepted.until > Date.now()) {
    accepted = null
    $('start').textContent = 'Swap'
    return true
  }
  if (direct) {
    const review = { dest, until: Date.now() + 30000 }
    accepted = review
    setTimeout(() => {
      if (accepted === review) cancelDirectReview()
    }, 30000)
  }
  $('start').textContent = 'Swap anyway and lose ' + risky
  return false
}
function cancelDirectReview() {
  if (!accepted) return
  accepted = null
  $('start').textContent = 'Swap'
}
$('recipient').addEventListener('input', cancelDirectReview)
const errorText = (e) =>
  String(e.shortMessage || e.message || 'Something went wrong').slice(0, 260)
// A swap window is a sky with the time and a sea with the steps. Everything
// added later belongs to the sea.
const into = () => $('content').querySelector('.deep') || $('content')
function sea({ tone, big, text }) {
  modal.classList.add('wide')
  modal.dataset.tone = tone
  const stage = el('div', '', 'stage'),
    sky = el('div', '', 'sky'),
    deep = el('div', '', 'deep'),
    title = el('strong', big)
  title.style.setProperty('--size', Math.min(100, 800 / big.length) + 'px')
  // The waves keep their place when the window is drawn again.
  deep.style.setProperty('--at', -(Date.now() % 72000) + 'ms')
  sky.append(title, el('p', text))
  stage.append(sky, deep)
  $('content').append(stage)
  return { sky, deep }
}
function line(text, cls = '') {
  const e = el('p', text, cls)
  into().append(e)
  return e
}
function button(t, fn, cls = '') {
  const b = el('button', t, cls)
  b.onclick = fn
  into().append(b)
  return b
}
function fold(title, ...nodes) {
  const d = el('details', '', 'fold')
  d.append(el('summary', title), ...nodes)
  into().append(d)
  return d
}
// Cuts a decimal number, never up: 0.003391620455 -> 0.00339162.
function cut(text, digits) {
  const [whole, part = ''] = text.split('.')
  if (whole.length >= digits) return whole
  const zeros = whole === '0' ? part.match(/^0*/)[0].length : 0
  const keep = whole === '0' ? zeros + digits : digits - whole.length
  const short = part.slice(0, keep).replace(/0+$/, '')
  return short ? whole + '.' + short : whole
}
// A long amount gets smaller letters. Nothing around it moves.
function fitAmount() {
  const e = $('amount')
  e.style.fontSize = ''
  let size = parseFloat(getComputedStyle(e).fontSize)
  while (size > 16 && e.scrollWidth > e.clientWidth)
    e.style.fontSize = --size + 'px'
  e.scrollLeft = 0
}
addEventListener('resize', fitAmount)
let model = {},
  activeId
function displayRoute(next) {
  model = next
  const info = paintSteps($('routeSteps'), model)
  $('route').setAttribute('aria-label', 'Route steps · ' + info.title)
  $('route').classList.toggle('live', !!(model.quoted || running))
}
function draft(entry, exit) {
  activeId = null
  displayRoute({ entry, exit })
}
function quoted(value) {
  if (!activeId) displayRoute({ ...model, quoted: value })
}
let quoteTimer
function autoQuote() {
  clearTimeout(quoteTimer)
  if (!$('amount').value.trim()) return
  quoteTimer = setTimeout(() => {
    if (modal.open || running || starting || live) return
    void (near.direct() ? price() : near.guess())
  }, 450)
}
function busy(on) {
  $('receive').classList.toggle('loading', on)
  $('start').classList.toggle('loading', on)
  $('start').disabled = $('quote').disabled = on
}
let collapseAnimation
function clearQuotePanel() {
  const form = $('octraForm')
  const panel = $('swapPanel')
  const animate = form.classList.contains('withQuote') &&
    matchMedia('(min-width: 800px) and (prefers-reduced-motion: no-preference)').matches
  const before = animate && panel.getBoundingClientRect()
  $('limits').replaceChildren()
  form.classList.remove('withQuote')
  if (!before?.width) return
  for (const part of [panel, ...form.querySelectorAll('.swapInputs,.swapActions')])
    for (const animation of part.getAnimations()) animation.cancel()
  const after = panel.getBoundingClientRect()
  const extra = before.width - after.width
  if (extra <= 0) return
  // Keep the input column at its compact width as the card folds back in.
  const padding = parseFloat(getComputedStyle(panel).paddingRight)
  collapseAnimation = panel.animate([
    { marginInline: -extra / 2 + 'px', paddingRight: padding + extra + 'px',
      transform: 'translateY(' + (before.top - after.top) + 'px)' },
    { marginInline: '0px', paddingRight: padding + 'px', transform: 'none' },
  ], { duration: 280, easing: 'cubic-bezier(.22,1,.36,1)' })
}
function refresh() {
  near.discardReview()
  risky = accepted = null
  clearTimeout(quoteTimer)
  quoted(false)
  fitAmount()
  revision++
  live = null
  note('')
  busy(false)
  $('quote').classList.remove('counting')
  clearQuotePanel()
  $('out').textContent = '0.00'
  $('out').classList.remove('ready')
  near.money(null)
  $('start').textContent = 'Swap'
}
let starting = false
let running = null,
  view = null,
  paused = false

function paintPower() {
  const n = getLanes()
  $('powerLabel').textContent = n + (n === 1 ? ' thread' : ' threads')
}
function openPower() {
  show('Performance', '')
  const max = maxLanes(),
    total = cores()
  line(
    max > 1 || total === 1
      ? 'Private transfers need heavy math, done on this device. Several proofs run at once, so more threads finish sooner and load the device more.'
      : 'Private transfers need heavy math, done on this device. The browser inside a wallet app lets a site use one thread only, whatever the phone can do.',
    'lead',
  )
  const head = el('div', '', 'powerHead'),
    value = el('strong'),
    text = el('span')
  head.append(value, text)
  const grid = el('div', '', 'cores')
  grid.setAttribute('aria-hidden', 'true')
  const shown = Math.min(total, 64)
  grid.style.gridTemplateColumns =
    'repeat(' + (shown <= 16 ? shown : shown <= 32 ? 16 : 22) + ', 1fr)'
  const cells = Array.from({ length: shown }, (_, i) => {
    const c = el('i')
    c.style.setProperty('--i', i)
    if (i < max) c.onclick = () => choose(i + 1)
    else c.className = 'off'
    grid.append(c)
    return c
  })
  const range = el('input')
  range.type = 'range'
  range.id = 'lanes'
  range.min = 1
  range.max = max
  range.step = 1
  range.disabled = max === 1
  range.setAttribute('aria-label', 'Threads for proofs')
  range.oninput = () => choose(range.value)
  const modes = group('Presets', presets(max), getLanes(), (n) => choose(n))
  $('content').append(head, grid)
  if (max > 1) $('content').append(range)
  if (max > 1) $('content').append(modes)
  const warning = line('', 'warning')
  function paint() {
    const n = getLanes()
    value.textContent = n
    text.textContent =
      (n === 1 ? 'thread' : 'threads') +
      ' · ' +
      n +
      ' of ' +
      total +
      (total === 1 ? ' core' : ' cores')
    cells.forEach((c, i) => c.classList.toggle('lit', i < n))
    range.value = n
    range.setAttribute('aria-valuetext', n + ' threads')
    range.style.setProperty(
      '--fill',
      (max === 1 ? 100 : ((n - 1) / (max - 1)) * 100) + '%',
    )
    modes.paint(n)
    warning.textContent = !threaded()
      ? 'One thread works, but the private part takes longer. A computer with a wallet extension uses all its cores.'
      : n === total && total > 2
        ? 'All cores are busy during a proof. Other apps may slow down.'
        : ''
    warning.hidden = !warning.textContent
    paintPower()
    results()
  }
  function choose(n) {
    setLanes(n)
    paint()
  }
  if (running)
    line('A swap is running. A new value applies from the next proof.')
  const board = el('div', '', 'speeds')
  const status = el('p', '', 'hint')
  status.setAttribute('role', 'status')
  function results() {
    const all = Object.entries(speeds())
      .map(([n, s]) => [Number(n), s])
      .sort((a, b) => a[0] - b[0])
    const worst = Math.max(...all.map(([, s]) => s))
    board.replaceChildren(
      ...all.map(([n, s]) => {
        const r = el('div', '', n === getLanes() ? 'current' : ''),
          bar = el('i')
        bar.style.width = (s / worst) * 100 + '%'
        const track = el('b')
        track.append(bar)
        r.append(
          el('span', n + (n === 1 ? ' thread' : ' threads')),
          track,
          el('em', s + ' s'),
        )
        return r
      }),
    )
    board.hidden = !all.length
  }
  $('content').append(board, status)
  paint()
  if (running) return
  status.textContent =
    'The speed test builds one real proof with a public test key. Nothing is sent. It can take a few minutes.'
  const test = button('Run speed test', () => {
    const n = getLanes()
    test.disabled = range.disabled = true
    modes.inert = grid.inert = true
    grid.classList.add('working')
    const finish = () => {
      test.disabled = false
      range.disabled = max === 1
      modes.inert = grid.inert = false
      grid.classList.remove('working')
    }
    measure(modal, n, {
      onTick: (s) =>
        (status.textContent =
          'Building a test proof · ' + s + ' s. Close this window to stop.'),
      onDone: (s, used) => {
        saveSpeed(used, s)
        finish()
        results()
        status.textContent =
          'One key registration proof took ' +
          s +
          ' s on ' +
          used +
          (used === 1 ? ' thread' : ' threads') +
          '. Network time is not included.'
        toast('Speed test finished', s + ' s on ' + used + ' threads')
        notify('Speed test finished', 'The result is ready.')
      },
      onFail: () => {
        finish()
        status.textContent =
          'The test did not finish. Check WebAssembly support and free memory.'
        toast('Speed test failed', 'Try fewer threads.', 'warn')
      },
    })
  })
  test.id = 'speedTest'
}
$('power').onclick = openPower

$('settings').onclick = () => {
  show('Settings', '')
  chooseAccent($('content'))
  if (canNotify()) {
    const row = el('label', '', 'switch'),
      text = el('span'),
      box = el('input')
    box.type = 'checkbox'
    box.id = 'notify'
    box.setAttribute('role', 'switch')
    box.checked = notifyOn()
    text.append(
      el('strong', 'Notifications'),
      el(
        'small',
        'Tell me when a swap finishes or needs me, if this tab is hidden.',
      ),
    )
    box.onchange = async () => {
      const wanted = box.checked
      box.checked = await setNotify(wanted)
      if (wanted && !box.checked)
        toast('Notifications blocked', 'Allow them in the browser.', 'warn')
    }
    row.append(text, box)
    $('content').append(row)
  }
  const speed = el('button', '', 'setting more'),
    label = el('span')
  label.append(
    el('strong', 'Performance'),
    el('small', getLanes() + ' of ' + cores() + ' cores for proofs'),
  )
  speed.append(label, el('i', '', 'down'))
  speed.onclick = openPower
  $('content').append(speed)
  button('How the route works', diagnostics).id = 'diagnostics'
}
async function previewOnly(x) {
  // A local estimate never creates a ticket or permits signing.
  const gas = await client.getGasPrice()
  const [a, standard] = await Promise.race([
    Promise.all([budgets(), octFee('standard')]),
    new Promise((_, reject) =>
      setTimeout(() => reject(Error('timeout')), 5000),
    ),
  ]).catch(() => [null, null])
  const fee = feeFor(gas)
  return {
    fee: String(fee),
    ...(a ? splitReserve(a, standard) : { reserve: '0' }),
    enabled: false,
    partial: !a,
    warning: a
      ? 'Local estimate. The Octra bridge status was not checked.'
      : 'This estimate does not include Octra fees.',
  }
}
// A quiet refresh keeps the old numbers on screen until the new ones arrive.
async function price(mode) {
  // With another token on either side, the form shows that token's amounts.
  // This quote then only prepares the ETH part and leaves the form alone.
  const paint = near.direct()
  const quiet = !paint || (mode === 'quiet' && !!live)
  if (quiet) revision++
  else refresh()
  const id = revision,
    x = input()
  if (!x) return note('Enter an ETH amount.', 'warn')
  if (!quiet) {
    busy(true)
    $('start').textContent = 'Getting quote'
  }
  try {
    let q
    try {
      q = await service('quote', { input: String(x), liquidity: true })
    } catch (error) {
      if (id !== revision) return
      try {
        q = await previewOnly(x)
        q.warning =
          'Swaps are unavailable. ' + errorText(error) + ' ' + q.warning
      } catch {
        throw error
      }
    }
    const fee = BigInt(q.fee)
    if (q.warning) q.enabled = false
    const net = netInput(x, fee)
    const r = q.result
      ? {
          ...q.result,
          oct: BigInt(q.result.oct),
          output: BigInt(q.result.output),
          bridgeState: {
            ...q.result.bridgeState,
            mint: BigInt(q.result.bridgeState.mint),
          },
        }
      : await estimate(client, net, BigInt(q.reserve))
    if (id !== revision) return
    const b = r.bridgeState
    const floor = (r.output * BigInt(10000 - tolerance)) / 10000n
    const minimum = (r.oct * 995n) / 1000n
    check(floor > 0n && minimum > BigInt(q.reserve), 'The amount is too small.')
    live = { ...q, r, net, minimum: String(minimum), floor: String(floor) }
    quoted(!b.reason && !q.partial)
    if (paint) {
      $('out').textContent = String(
        Number(Number(formatEther(r.output)).toPrecision(6)),
      )
      $('out').classList.add('ready')
      if (!quiet) pop($('out'))
      near.money(Number(formatEther(r.output)))
      const loss = Number(((x - r.output) * 10000n) / x) / 100
      const share = Number(formatUnits((fee * 10000n) / x, 2))
      showCosts({
        paid: Number(formatEther(x)) * near.ethPrice(),
        got: Number(formatEther(r.output)) * near.ethPrice(),
        out: Number(formatEther(r.output)),
        paidEth: Number(formatEther(x)),
        fee: Number(formatEther(fee)),
        lp: Number(formatEther(BigInt(q.liquidityFee || 0))),
        impact: q.result?.impact ?? r.impact,
        poolFee: q.result?.poolFee ?? r.poolFee,
        least: null,
        loss,
      })
    }
    if (q.warning || b.reason)
      note([q.warning, b.reason].filter(Boolean).join(' '), 'warn')
    else if (q.enabled)
      note(
        paint
          ? costly(
              (Number(fee) / Number(x)) * 100,
              q.result?.impact ?? r.impact,
            )
          : '',
        'warn',
      )
    else if (!q.pilot) note('Preview mode. This server does not accept funds.')
    const ring = $('quote')
    ring.classList.remove('counting')
    void ring.offsetWidth
    ring.classList.add('counting')
    if (paint)
      setTimeout(() => {
        if (id === revision) renew()
      }, 60000)
  } catch (e) {
    if (id !== revision) return
    if (quiet) refresh()
    note(errorText(e), 'warn')
    revisionError = revision
  } finally {
    if (id === revision || revisionError === revision) {
      busy(false)
      const short = account && balance !== null && x >= balance
      $('start').textContent =
        !live || live.r.bridgeState.reason
          ? 'Try again'
          : live.enabled && short
            ? 'Not enough ETH'
            : 'Swap'
      $('start').disabled = !!(live?.enabled && short)
    }
  }
}
let revisionError
let stale = false
// Quotes live for a minute. Renew them only while someone is looking.
function renew() {
  if (document.hidden) return (stale = true)
  if (accepted && accepted.until > Date.now()) {
    const id = revision
    setTimeout(() => {
      if (id === revision) renew()
    }, accepted.until - Date.now() + 1)
    return
  }
  if (live && !modal.open && !running && !starting) void price('quiet')
  else if (live) stale = true
}
function renewStale() {
  if (!stale || document.hidden) return
  stale = false
  renew()
}
document.addEventListener('visibilitychange', renewStale)
modal.addEventListener('close', renewStale)
$('quote').onclick = price
const warning =
  'Experimental bridge. Public amounts and timing can link your addresses, and the operator sees both ends of the route. With few swaps they are easy to match. Each proof takes minutes, so keep this tab open.'
$('route').onclick = () => {
  const list = $('routeSteps')
  list.hidden = !list.hidden
  $('route').setAttribute('aria-expanded', String(!list.hidden))
}
function diagnostics() {
  show(
    'How the route works',
    '<ol class="how"><li>You sign a free message. Your browser turns it into the keys of two new Octra wallets. Nobody else gets them.</li><li>You confirm the deposit. It pays the service, buys wOCT and sends it to the bridge.</li><li>Your browser encrypts the balance, sends the private transfer, claims it and withdraws the OCT.</li><li>The operator pays the gas. The payout contract swaps wOCT for ETH and sends it to the recipient.</li></ol>',
  )
  line(warning, 'warning')
  fold(
    'Other networks',
    el(
      'p',
      '1Click converts your deposit to ETH before Octra and routes the payout to the selected asset. Keep this tab open for automatic retries. The provider sees the addresses of its own parts. After you connect, public RPC providers can see your wallet address when Shade Swap checks balances across EVM networks.',
    ),
  )
  fold(
    'What stays on this device',
    el(
      'p',
      'The swap record, with addresses and transaction hashes, and an encrypted copy of its keys. The keys are erased when the swap ends. If this browser loses them, the wallet that started the swap can restore them with the same signature, as long as you still have the route record. Clearing site data removes your local history.',
    ),
  )
  legacyImport()
  button('Test wallet creation', async (e) => {
    const btn = e.currentTarget
    btn.disabled = true
    try {
      const j = { id: crypto.randomUUID() }
      await fresh(j, toHex(crypto.getRandomValues(new Uint8Array(65))))
      lock(j.id)
      line(j.octA + '\n' + j.octB, 'oct-address')
      line('Two empty test addresses. The keys were not saved.')
    } catch (e) {
      line(errorText(e), 'warning')
    }
  })
}
const key = (id) => 'veil.v4.' + id
const load = (id) => JSON.parse(localStorage.getItem(key(id)))
function persist(j) {
  validate(j)
  const stored = load(j.id)
  check(
    !stored || stored.rev === j.rev,
    'This route was updated in another tab',
  )
  const rev = (j.rev || 0) + 1
  // When each step began, for the timeline.
  j.times = { ...j.times }
  j.times[j.step] ??= Date.now()
  localStorage.setItem(key(j.id), JSON.stringify({ ...j, rev }))
  j.rev = rev
  if (activeId === j.id) displayRoute(near.jobModel(j))
}
function download(j) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(
    new Blob([JSON.stringify(j)], { type: 'application/json' }),
  )
  a.download = 'veil-' + j.id + '.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
$('start').onclick = async (final) => {
  if (!live || live.warning || live.r.bridgeState.reason || !live.ticket)
    await price()
  if (!live || live.r.bridgeState.reason) {
    $('msg').scrollIntoView({ block: 'nearest' })
    return
  }
  if (live.enabled && !account) {
    await $('wallet').onclick()
    if (!account) return
    if (!live) await price()
    if (!live || live.r.bridgeState.reason) return
  }
  const x = input(),
    dest = $('recipient').value.trim(),
    q = live,
    from = account
  if (q.partial) {
    show('Incomplete quote', '')
    line(q.warning, 'warning')
    button(
      'Try again',
      () => {
        modal.close()
        $('start').click()
      },
      'primary',
    )
    return
  }
  if (
    (q.enabled || q.pilot) &&
    !q.warning &&
    !final?.market &&
    (!isAddress(dest) || eq(dest, zeroAddress) || eq(from, dest))
  ) {
    $('recipient').focus()
    return note('Enter a different, valid Ethereum address.', 'warn')
  }
  if (q.enabled) {
    if (!final && !agree(true)) return
    return begin(final)
  }
  show('Review swap', '')
  const sum = el('div', '', 'summary')
  sum.append(
    el('small', 'You send'),
    el('strong', formatEther(x) + ' ETH'),
    el('small', 'Recipient gets about'),
    el('strong', fmt(q.r.output) + ' ETH'),
  )
  $('content').append(sum)
  if (q.warning) line(q.warning, 'warning')
  $('content').append(
    rows([
      ['Recipient', isAddress(dest) ? dest : 'Not set', 'address-row'],
      ['Minimum payout', formatEther(BigInt(q.floor)) + ' ETH'],
      [
        'Gas & relay',
        formatEther(BigInt(q.fee) - BigInt(q.liquidityFee || 0)) + ' ETH',
      ],
      ...(q.vault
        ? [['Liquidity · 0.5%', formatEther(BigInt(q.liquidityFee)) + ' ETH']]
        : []),
      ['Octra fees', units(q.reserve) + ' OCT'],
      ['Threads for proofs', getLanes() + ' of ' + cores() + ' cores'],
    ]),
  )
  if (near.onward())
    line(
      'NEAR Intents automatically converts ETH to ' +
        near.onward().symbol +
        ' for ' +
        near.onward().recipient,
      'warning',
    )
  line(warning, 'warning')
  fold(
    'Fees in detail',
    rows([
      ['Spent on wOCT', formatEther(q.net) + ' ETH'],
      ['Minimum bought', units(q.minimum) + ' wOCT'],
      ['Reserve for wallet A', units(q.reserve) + ' OCT'],
      ['Paid by the service for wallet B', units(q.funding) + ' OCT'],
    ]),
    el(
      'p',
      'The gas budget goes to a separate fee wallet. Any quoted liquidity fee funds full-range wOCT/ETH positions owned by that wallet. The service pays the payout gas and the fees of wallet B from its own balance, so your payment does not lead to the payout. Unused reserve is not returned. Deposit gas is paid separately. The final amount may change significantly as OCT and token prices move.',
    ),
  )
  if (!q.enabled) {
    if (q.warning) {
      button(
        'Check the bridge again',
        async () => {
          modal.close()
          await $('start').onclick()
        },
        'primary',
      )
    }
    if (q.pilot && !q.warning) {
      line(
        'The server will create and store two empty service keys, used only to pay fees. Your own keys stay on this device. No ETH is charged now.',
      )
      button(
        'Create service accounts and continue',
        async (e) => {
          const btn = e.currentTarget
          btn.disabled = true
          try {
            if (!account) await $('wallet').onclick()
            check(account, 'Connect a wallet on Ethereum Mainnet first.')
            check(
              isAddress(dest) && !eq(dest, zeroAddress) && !eq(dest, account),
              'Enter a different Ethereum address and refresh the quote.',
            )
            check(
              navigator.locks &&
                window.indexedDB &&
                crypto.subtle &&
                window.Worker,
              'This browser has no support for local keys or storage.',
            )
            await service('activate', { consent: 'manual-mainnet-v1' })
            modal.close()
            await price()
            if (live?.enabled && !live.r.bridgeState.reason)
              await $('start').onclick()
          } catch (e) {
            line(errorText(e), 'warning')
            btn.disabled = false
          }
        },
        'primary',
      )
    } else line('Preview only. This server does not accept funds.')
    const report = line('', 'hint')
    button('Simulate without funds', async (e) => {
      const btn = e.currentTarget
      btn.disabled = true
      report.textContent = 'Checking both swaps on Ethereum…'
      try {
        const r = await dryRun(client, q.net, BigInt(q.reserve))
        report.textContent =
          'Ethereum simulation · ' +
          formatEther(q.net) +
          ' ETH → ' +
          units(r.bought) +
          ' wOCT. After the reserve, ' +
          units(r.net) +
          ' wOCT → ' +
          formatEther(r.out) +
          ' ETH. Bridge and Octra transfers are not simulated. No funds were sent.'
        toast('Simulation passed', 'No funds were sent.')
      } catch {
        report.textContent =
          'Ethereum simulation is unavailable or was rejected. No funds were sent.'
      } finally {
        btn.disabled = false
      }
    })
    return
  }
}
// Two wallet windows: a free signature that creates the keys, then the deposit.
async function begin(final) {
  if (starting || running)
    return toast('A swap is already running', 'Open History to see it.', 'info')
  starting = true
  note('')
  busy(true)
  $('start').textContent = 'Checking'
  let j
  try {
    check(
      navigator.locks && window.indexedDB && crypto.subtle && window.Worker,
      'This browser has no support for local keys or storage.',
    )
    const x = input(),
      dest = $('recipient').value.trim()
    await switchTo(provider, 'eth')
    check(await readWallet(), 'Check your wallet and try again.')
    // The deposit must be signed before the quote runs out.
    if (!live || live.deadline < Date.now() / 1000 + 150) {
      await price()
      busy(true)
    }
    const q = live,
      from = account
    check(
      q?.enabled && !q.warning && !q.r.bridgeState.reason && input() === x,
      'The quote changed. Check it and press Swap again.',
    )
    check(
      !final || final.recipient === dest,
      'Recipient changed. Check the route.',
    )
    check(!eq(from, dest), 'Enter a different, valid Ethereum address.')
    check(balance > x, 'Keep some ETH to pay for the deposit gas.')
    j = {
      id: crypto.randomUUID(),
      v: 2,
      host: location.host,
      created: Date.now(),
      source: from,
      dest,
      onward: final,
      ingress: near.ingress(),
      input: String(x),
      reserve: q.reserve,
      funding: q.funding,
      fee: q.fee,
      vault: q.vault,
      payee: q.payee,
      relay: q.relay,
      atMarket: true,
      deadline: q.deadline,
      ticket: q.ticket,
      salt: secret(),
      minimum: q.minimum,
      floor: q.floor,
      expectedEth: String(q.r.output),
      ethUsd: near.ethPrice(),
      quotedOct: String(q.r.oct - BigInt(q.reserve)),
      step: 'entry',
      hashes: {},
    }

    $('start').textContent = 'Confirm in wallet · 1 of 2'
    startFloat()
    await fresh(
      j,
      await walletCall('personal_sign', [
        toHex(keyMessage(j.id, location.host)),
        from,
      ]),
    )
    bindExit(j, depositKey(j.id))
    await near.prepareExit(j, q.r.output, q.intentPayout)
    await keep(j)
    persist(j)
    activeId = j.id
    displayRoute(near.jobModel(j))
    progress(j.id)
    void run(j.id)
  } catch (e) {
    closeFloat()
    if (j) await erase(j.id)
    note(
      e.code === 4001
        ? 'You rejected the request in the wallet. Nothing was sent.'
        : errorText(e),
      'warn',
    )
  } finally {
    starting = false
    if (!running) {
      busy(false)
      $('start').textContent = 'Swap'
    }
  }
}
// Chrome allows the small window only right after a click, so it opens with the
// first wallet request and goes away if the user changes their mind.
function startFloat() {
  setFloat({
    title: 'Veil',
    state: 'Confirm in wallet',
    hint: 'Then it runs by itself',
    step: 0,
    total: 20,
  })
  void openFloat(watchHidden)
}
// Swaps from another network: the ETH lands in the one-time wallet, and this
// page signs the deposit from it. The user confirms nothing after the payment.
async function newDeposit(id) {
  check(
    navigator.locks && window.indexedDB && crypto.subtle && window.Worker,
    'This browser has no support for local keys or storage.',
  )
  $('start').textContent = 'Confirm in wallet · 1 of 2'
  startFloat()
  const key = await openKeys(
    id,
    await walletCall('personal_sign', [
      toHex(keyMessage(id, location.host)),
      account,
    ]),
  )
  await keep({ id })
  return depositAddress(key)
}
async function startFrom(order, anyRate) {
  check(!starting && !running, 'Another swap is running. This one waits.')
  starting = true
  try {
    const { id, plan } = order
    check(await restoreKeys(id), 'Unlock this swap with your wallet first.')
    const source = depositAddress(depositKey(id))
    check(eq(source, order.req.recipient), 'These keys do not match the order.')
    let funds = 0n
    for (let i = 0; i < 40; i++) {
      funds = await client.getBalance({ address: source }).catch(() => 0n)
      if (funds >= (BigInt(order.q.minAmountOut) * 9n) / 10n) break
      await new Promise((r) => setTimeout(r, 3000))
    }
    check(funds > 0n, 'The ETH is not visible on Ethereum yet. Try again.')
    const x = spendable(funds, await client.getGasPrice())
    check(x > 0n, 'The amount does not cover Ethereum gas now.')
    const q = await service('quote', { input: String(x), liquidity: true })
    const reason = q.warning || q.result?.bridgeState?.reason
    check(q.enabled && !reason, reason || 'The Octra service is not available.')
    const output = BigInt(q.result.output)
    check(
      plan.market ||
        anyRate ||
        output * 10000n >= BigInt(plan.expected) * BigInt(9700 - tolerance),
      'The rate moved. You would now get about ' +
        fmt(output) +
        ' ETH. Continue or take your ETH back.',
    )
    const j = {
      id,
      v: 2,
      host: order.host,
      created: order.created,
      source,
      owner: order.owner,
      deposit: true,
      dest: plan.dest,
      onward: plan.final,
      ingress: near.arrived(order),
      input: String(x),
      reserve: q.reserve,
      funding: q.funding,
      fee: q.fee,
      vault: q.vault,
      payee: q.payee,
      relay: q.relay,
      atMarket: true,
      deadline: q.deadline,
      ticket: q.ticket,
      salt: secret(),
      minimum: String((BigInt(q.result.oct) * 995n) / 1000n),
      floor: String((output * BigInt(10000 - tolerance)) / 10000n),
      expectedEth: String(plan.expected),
      ethUsd: near.ethPrice(),
      quotedOct: String(BigInt(q.result.oct) - BigInt(q.reserve)),
      octQuoteEth: String(output),
      step: 'entry',
      hashes: {},
    }
    await fresh(j)
    bindExit(j, depositKey(j.id))
    await near.prepareExit(j, output, q.intentPayout)
    persist(j)
    near.handed(id, true)
    activeId = id
    displayRoute(near.jobModel(j))
    if (modal.open) progress(id)
  } finally {
    starting = false
  }
  void run(order.id)
}
async function takeBack(order) {
  check(await restoreKeys(order.id), 'Unlock this swap with your wallet first.')
  const { value } = await sendBack(depositKey(order.id), client, order.owner)
  await erase(order.id)
  await clearDeposit(order.id)
  return fmt(value)
}
async function signFor(id, owner, host = location.host) {
  if (provider) await useAccount(provider, owner)
  if (!provider) discoverWallet()
  check(provider, 'Open this page in the browser with your wallet.')
  await walletCall('eth_requestAccounts')
  const [current] = await walletCall('eth_accounts')
  check(
    eq(current, owner),
    'Select the wallet that started this swap: ' + owner,
  )
  return walletCall('personal_sign', [toHex(keyMessage(id, host)), current])
}
async function unlockOrder(order) {
  await openKeys(order.id, await signFor(order.id, order.owner, order.host))
  await keep(order)
}
async function unlockWithWallet(j) {
  await unlock(j, await signFor(j.id, j.owner || j.source, j.host))
  await keep(j)
}
modal.addEventListener('close', () => (view = null))
const proofs = [
  'registerB',
  'registerA',
  'encrypt',
  'stealth',
  'claim',
  'decrypt',
]
const proving = (j) =>
  proofs.includes(j.step) && !j.pending && (j.step !== 'claim' || !!j.detected)
const phases = [
  ['Deposit', ['entry', 'release', 'fund']],
  ['Private transfer', proofs],
  ['Back to Ethereum', ['lock', 'mint']],
  ['Payout', ['deploy', 'settle']],
]
// Typical seconds per step. The proofs are built ahead, all at the same time.
const typical = {
  entry: 45,
  release: 60,
  fund: 25,
  registerB: 25,
  registerA: 20,
  encrypt: 35,
  stealth: 45,
  claim: 35,
  decrypt: 40,
  lock: 20,
  mint: 660,
  deploy: 40,
  settle: 40,
}
// When each step began in this page, to see if it takes longer than usual.
const began = new Map()
function spent(j) {
  const slot = j.id + ':' + j.step
  if (!began.has(slot)) began.set(slot, Date.now())
  return (Date.now() - began.get(slot)) / 1000
}
// On one or two threads the network waits for the proofs.
const slower = () => ({ 1: 3.5, 2: 2.2, 3: 1.6 })[getLanes()] || 1
const usually = (step) =>
  (typical[step] || 30) * (proofs.includes(step) ? slower() : 1)
function pace(j) {
  const passed = spent(j),
    usual = usually(j.step)
  const rest = sequence
    .slice(sequence.indexOf(j.step) + 1)
    .reduce((sum, s) => sum + (typical[s] ? usually(s) : 0), 0)
  return {
    minutes: Math.max(
      1,
      Math.round((rest + Math.max(usual - passed, 20)) / 60),
    ),
    slow: passed > usual * 2 + 30,
  }
}
const minutesTo = (ends) =>
  Math.max(1, Math.round((ends - Date.now()) / 60000)) + ' min'
// The one thing to know right now, and its color.
async function retryExit(id) {
  await navigator.locks.request(
    'veil:exit:' + id,
    { ifAvailable: true },
    async (lock) => {
      if (!lock) return
      for (let i = 0; i < 30; i++) {
        const j = load(id)
        if (!j?.marketExit || !j.paid) return
        const refunded = near.jobModel(j).exit.status === 'REFUNDED'
        if (j.forwarded && !refunded) return followExit(j)
        const exhausted = j.forwarded && refunded && j.retry?.nonce === 1
        try {
          validate(j)
          await restoreKeys(id)
          await resendExit(
            j,
            depositKey(id),
            client,
            near.requote,
            persist,
            refunded,
          )
          if (view === id && modal.open) progress(id)
          return followExit(j)
        } catch (e) {
          if (i === 29 || !depositKey(id) || exhausted) {
            const saved = load(id)
            if (!saved || saved.rev !== j.rev) return
            saved.exitError = errorText(e)
            persist(saved)
            if (activeId === id) floatJob(saved)
            if (view === id && modal.open) progress(id)
            toast(
              'Check payout order',
              'Open History to resume or recover your wallet.',
              'warn',
            )
            return
          }
          await new Promise((resolve) =>
            setTimeout(resolve, Math.min(60000, 15000 * (i + 1))),
          )
        }
      }
    },
  )
}
function followExit(j) {
  if (activeId === j.id) floatJob(j)
  if (
    j.marketExit &&
    (!j.forwarded || near.jobModel(j).exit.status === 'REFUNDED')
  )
    return void retryExit(j.id)

  near
    .followExit(j, (status) => {
      if (activeId === j.id) {
        displayRoute(near.jobModel(j))
        floatJob(j)
        note(pendingExit(j) || labels.done)
      }
      if (view === j.id && modal.open && $('content').querySelector('.stage'))
        progress(j.id)
      if (status === 'REFUNDED' && j.marketExit) {
        void retryExit(j.id)
        return
      }
      if (status === 'SUCCESS') {
        if (j.marketExit) void erase(j.id)
        toast(
          'Swap complete',
          j.onward.symbol + ' delivered on ' + j.onward.network,
        )
        notify('Swap complete', 'NEAR Intents confirmed the final payout.')
      } else if (['FAILED', 'REFUNDED'].includes(status)) {
        toast(
          'Check payout order',
          'Open History for the NEAR Intents status.',
          'warn',
        )
      }
    })
    .catch(() =>
      toast(
        'Check payout order',
        'Open History for the current status.',
        'warn',
      ),
    )
}
function deliveredAmount(j) {
  if (!j.forwarded || pendingExit(j)) return ''
  const out = localStorage.getItem('veil.out.' + (j.retry?.order || j.order).id)
  return out && /^\d+$/.test(out)
    ? formatUnits(BigInt(out), j.order.b.decimals)
    : ''
}
function pendingExit(j) {
  if (!j.paid || !j.onward || j.step !== 'done') return ''
  const exit = near.jobModel(j).exit
  if (exit.status === 'SUCCESS') return ''
  if (j.v === 3) {
    if (j.marketExit && (!j.forwarded || exit.status === 'REFUNDED'))
      return j.exitError ? 'Check payout order' : 'Updating payout quote'
    if (!j.forwarded) return 'ETH paid on Ethereum'
    if (exit.status === 'REFUNDED') return 'NEAR Intents refunded'
    const order = j.retry?.order || j.order
    if (
      order &&
      (localStorage.getItem('veil.check.' + order.id) ||
        ((!exit.status || exit.status === 'PENDING_DEPOSIT') &&
          Date.now() > Date.parse(order.req.deadline) + 60000))
    )
      return 'Check payout order'
    if (['FAILED', 'INCOMPLETE_DEPOSIT', 'EXPIRED'].includes(exit.status))
      return 'Check payout order'
    return 'Delivering via NEAR Intents'
  }
  return exit.created ? 'Check payout order' : 'Final transfer required'
}
function finishedAt(j) {
  if (j.step !== 'done' || pendingExit(j)) return
  return j.forwarded
    ? Number(
        localStorage.getItem(
          'veil.delivered.' + (j.retry?.order || j.order).id,
        ),
      )
    : j.times?.done
}
function durationLabel(j) {
  const elapsed = finishedAt(j) - j.created
  if (!Number.isFinite(elapsed) || elapsed < 0) return ''
  const seconds = Math.round(elapsed / 1000)
  return [
    seconds >= 3600 && Math.floor(seconds / 3600) + 'h',
    seconds >= 60 && (Math.floor(seconds / 60) % 60) + 'm',
    (seconds % 60) + 's',
  ]
    .filter(Boolean)
    .join(' ')
}
function skyOf(j, id, error) {
  if (j.v === 3 && j.paid) {
    const pending = pendingExit(j)
    const delivered = deliveredAmount(j)
    return {
      tone: pending ? 'wait' : 'done',
      big: delivered
        ? few(delivered) + ' ' + j.onward.symbol
        : !pending
          ? 'Delivered'
          : fmt(BigInt(j.paid)) + ' ETH',
      text:
        !j.forwarded && !j.marketExit
          ? 'Paid to your Ethereum refund wallet'
          : (pending ? pending + ' · ' : 'Delivered · ') +
            j.onward.network +
            ' · ' +
            short(j.onward.recipient),
    }
  }
  if (pendingExit(j))
    return {
      tone: 'wait',
      big: few(formatEther(BigInt(j.paid))) + ' ETH',
      text:
        'Ethereum payout to ' +
        short(j.dest) +
        ' · ' +
        (near.jobModel(j).exit.network || j.onward.symbol) +
        ' transfer not confirmed',
    }
  if (j.step === 'done')
    return {
      tone: 'done',
      big: j.paid
        ? few(formatEther(BigInt(j.paid))) + ' ETH'
        : few(units(j.recovered || 0)) + ' wOCT',
      text: (j.paid ? 'paid out to ' : 'collected to ') + short(j.dest),
    }
  if (error) return { tone: 'stop', big: 'Needs you', text: error }
  if (j.recoverHash)
    return {
      tone: 'run',
      big: 'Collecting your OCT',
      text: 'Waiting for Ethereum. You do not need to do anything.',
    }
  if (running !== id)
    return {
      tone: 'idle',
      big: 'Paused',
      text:
        'About ' + pace(j).minutes + ' min of work left. Continue any time.',
    }
  if (hiccup)
    return {
      tone: 'wait',
      big: lowPrice.test(hiccup) ? 'Waiting for OCT' : 'Taking longer',
      text: hiccup,
    }
  return { tone: 'run', big: pace(j).minutes + ' min', text: '' }
}
const activity = (j) =>
  proving(j)
    ? 'Building the private proof'
    : j.step === 'entry' && !j.pending?.hash && !j.deposit
      ? 'Confirm in wallet · 2 of 2'
      : j.step === 'mint'
        ? 'Waiting for the bridge'
        : j.pending?.hash
          ? 'Waiting for confirmation'
          : j.step === 'claim'
            ? 'Looking for the incoming transfer'
            : 'Working on this step'
const headline = (j) =>
  (j.ingress?.paid || fmt(BigInt(j.input)) + ' ETH') +
  ' → ' +
  short(j.onward?.recipient || j.dest)
// Three short lines: what, where it is, how long. No step names or hashes.
function floatJob(j, problem = '') {
  if (!j) return closeFloat()
  const done = j.step === 'done',
    extra = j.ingress ? 1 : 0,
    { minutes, slow } = pace(j)
  if (done && j.onward && j.paid && !problem) {
    const result = payoutFloat(pendingExit(j), j.onward.network, j.onward.symbol)
    const total = phases.length + extra + 1
    return setFloat({
      title: headline(j), ...result, total,
      step: result.tone === 'done' ? total : total - 1,
    })
  }
  setFloat({
    title: headline(j),
    state: problem
      ? 'Needs you'
      : done
        ? 'Swap complete'
        : phases[phaseOf(j.step)][0],
    hint: problem
      ? 'Open Shade Swap to continue'
      : done
        ? 'ETH was paid out'
        : 'About ' + minutes + ' min left' + (slow ? ' · slow' : ''),
    step: done ? phases.length + extra : phaseOf(j.step) + extra,
    total: phases.length + extra,
    tone: problem ? 'stop' : done ? 'done' : '',
  })
}
// Chrome gives a hidden tab almost no processor time. Say so instead of
// letting the swap crawl in silence.
let slowed = false
// Shown while a step repeats after trouble with a node.
let hiccup = ''
let payoutStarted = 0
const payoutFailures = new Map()
const noServer =
  /operator balance|service is temporarily|relay service|gas went up|below your minimum/i
function watchHidden() {
  const j = running && load(running)
  const starving = document.hidden && !floating() && j && proving(j)
  if (starving && !slowed)
    notify(
      'Your swap has slowed down',
      'Chrome pauses hidden tabs. Bring Veil to the front.',
    )
  if (starving) slowed = true
  if (starving) document.title = '⚠ Bring this tab back · ' + pageTitle
  else if (j) paintRun(j)
}
document.addEventListener('visibilitychange', () =>
  setTimeout(watchHidden, 800),
)
const floatButton = () => {
  const b = el('button', 'Keep on top')
  b.onclick = async () => {
    if (!(await openFloat(watchHidden)))
      toast('Not available', 'Keep this tab visible instead.', 'warn')
    if (view && modal.open) progress(view)
  }
  return b
}
const phaseOf = (step) => phases.findIndex(([, steps]) => steps.includes(step))
// A timeline. Each phase shows when it finished, or when it should.
function phaseBar(at, state, withSwap, j) {
  const list = el('ol', '', 'phases')
  const extra = withSwap ? 1 : 0
  const names = phases.map(([title]) => title)
  if (withSwap) names.unshift('Swap to ETH')
  const finished = (i) => {
    if (!j) return null
    if (i < extra) return j.created
    const next = phases[i - extra + 1]
    return next ? next[1].map((s) => j.times?.[s]).find(Boolean) : j.times?.done
  }
  const clocks = names.map((title, i) => {
    const item = el('li', '', i < at ? 'past' : i > at ? '' : state)
    const time = el('time')
    item.append(time, el('i'), el('span', title))
    if (i === at && state === 'now') item.setAttribute('aria-current', 'step')
    list.append(item)
    return time
  })
  list.tick = (stuck) => {
    let ends = Date.now()
    clocks.forEach((time, i) => {
      if (i < at) {
        const t = finished(i)
        time.textContent = t ? hm(t) : ''
        return
      }
      if (state !== 'now') return
      if (stuck) return (time.textContent = i === at ? 'waiting' : '')
      const steps = i < extra ? [] : phases[i - extra][1]
      const from = i === at && j ? steps.indexOf(j.step) : 0
      ends +=
        i < extra
          ? 120000
          : steps.slice(from).reduce((sum, s, k) => {
              const left =
                i === at && !k && j
                  ? Math.max(usually(s) - spent(j), 20)
                  : usually(s)
              return sum + left * 1000
            }, 0)
      time.textContent = hm(ends)
    })
    return ends
  }
  list.tick()
  return list
}
const clock = (since) => {
  const t = Math.max(0, Math.floor((Date.now() - since) / 1000))
  return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0')
}
// Everything about a swap on one screen, next to the wave.
const explorer = (hash) =>
  hash.startsWith('0x')
    ? 'https://etherscan.io/tx/' + hash
    : 'https://octrascan.io/tx.html?hash=' + hash
const place = (address) =>
  address.startsWith('0x')
    ? 'https://etherscan.io/address/' + address
    : 'https://octrascan.io/address.html?addr=' + address
function opens(url, name) {
  const a = el('a', '↗', 'opens')
  a.href = url
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  a.setAttribute('aria-label', name + ' in the explorer')
  return a
}
function card(title, ...nodes) {
  const box = el('section', '', 'card')
  if (title) box.append(el('h3', title))
  box.append(...nodes.filter(Boolean))
  return box
}
function facts(list) {
  const dl = el('dl', '', 'facts')
  for (const [name, value, address, copyOnly] of list) {
    if (!value) continue
    const row = el('div'),
      dd = el('dd')
    if (address) {
      const b = el('button', value)
      b.title = 'Copy ' + address
      b.onclick = () => copy(address, name + ' copied')
      dd.append(b)
      if (!copyOnly) dd.append(opens(place(address), name))
    } else dd.append(value)
    row.append(el('dt', name), dd)
    dl.append(row)
  }
  return dl
}
function usdNote(amount) {
  if (!Number.isFinite(amount) || amount <= 0) return ''
  return ' (' + (amount < 0.01 ? '<$0.01' : dollars(amount)) + ')'
}
function paidOut(j, eth) {
  const paid = BigInt(j.paid)
  const value = el('span', eth(paid), 'payoutValue')
  value.title = formatEther(paid) + ' ETH'
  if (!/^\d+$/.test(j.expectedEth)) return value
  const expected = BigInt(j.expectedEth)
  if (!expected) return value
  const diff = paid - expected
  const bp = ((diff < 0n ? -diff : diff) * 10000n + expected / 2n) / expected
  const sign = diff < 0n ? '−' : diff > 0n ? '+' : ''
  const percent = diff && !bp ? '<0.01' : formatUnits(bp, 2)
  const comparison = el(
    'small',
    `Expected ${eth(expected)} · ${sign}${percent}%`,
  )
  comparison.title = 'Expected ' + formatEther(expected) + ' ETH'
  value.append(comparison)
  return value
}
function markNodes(diagram, complete) {
  const nodes = [...diagram.querySelectorAll(':scope > div:not(.link)')]
  const active = nodes.findIndex((n) => n.classList.contains('current'))
  nodes.forEach((node, i) => {
    const done = complete || i < active
    node.append(
      el(
        'span',
        done ? '✓' : i === active ? 'Now' : 'Next',
        done ? 'finished' : '',
      ),
    )
  })
}
function intentBoard(job, steps, expiry, chains) {
  const { a, b, q, req, plan } = job
  const incoming = plan?.stage === 'in'
  const amount = (x, t) => {
    const n = formatUnits(BigInt(x), t.decimals)
    const value = el(
      'span',
      String(Number(Number(n).toPrecision(7))) +
        ' ' +
        t.symbol +
        usdNote(Number(n) * Number(t.price)),
    )
    value.title = n + ' ' + t.symbol
    return value
  }
  const addr = (title, address) => [
    title,
    address && short(address),
    address,
    true,
  ]
  const board = el('div', '', 'board')
  const money = card(
    'Money',
    facts([
      ['Input', amount(q.amountIn, a)],
      ['Expected ' + (incoming ? 'ETH' : b.symbol), amount(q.amountOut, b)],
      ['Minimum', amount(q.minAmountOut, b)],
      ['Refund fee up to', q.refundFee && amount(q.refundFee, a)],
      ['Order expires', hm(expiry)],
    ]),
  )
  const wallets = card(
    'Order & wallets',
    facts([
      addr(
        'Recipient',
        incoming ? plan.final?.recipient || plan.dest : req.recipient,
      ),
      addr('Order address', q.depositAddress),
      addr('ETH wallet', incoming && req.recipient),
      addr('Refund to', req.refundTo),
      addr(a.symbol + ' asset', a.contractAddress || a.assetId),
      addr(b.symbol + ' asset', b.contractAddress || b.assetId),
    ]),
  )
  board.append(money, wallets)
  if (steps) {
    const route = card('', steps.details)
    route.classList.add('full')
    steps.details
      .querySelector('.stepList')
      .style.setProperty('--step-rows', Math.ceil(steps.total / 2))
    board.append(route)
  }
  let diagram
  const update = (at, complete = false) => {
    const next = flow(chains, at)
    markNodes(next, complete)
    next.classList.toggle('live', !complete)
    if (diagram) diagram.replaceWith(next)
    else board.prepend(next)
    diagram = next
  }
  update(incoming ? 0 : chains.length - 2)
  $('content').append(board)
  return update
}
function dashboard(j, id, steps, diagram) {
  const board = el('div', '', 'board')
  const list = steps.querySelector('.stepList')
  list.style.setProperty('--step-rows', Math.ceil(list.childElementCount / 2))
  // A step's row carries its time and its transaction.
  const items = new Map(
    [...steps.querySelectorAll('li')].map((li) => [
      li.lastChild.textContent,
      li,
    ]),
  )
  const put = (text, at, hash) => {
    const li = items.get(text)
    if (!li) return
    const end = el('span', '', 'when')
    if (at) end.append(el('time', hm(at)))
    if (hash) end.append(opens(explorer(hash), text))
    li.append(end)
  }
  sequence.forEach((step, i) => {
    if (step !== 'done')
      put(labels[step], j.times?.[sequence[i + 1]], j.hashes[step])
  })
  put('Transfer detected on B', j.detected)
  const oct = (a) => a.slice(0, 7) + '…' + a.slice(-5)
  const known = (a) => a && [short(a), a]
  const price = j.ethUsd || near.ethPrice()
  const eth = (wei) =>
    fmt(BigInt(wei)) +
    ' ETH' +
    usdNote(Number(formatEther(BigInt(wei))) * price)
  const octPrice =
    j.quotedOct && Number(j.quotedOct) > 0
      ? (Number(formatEther(BigInt(j.octQuoteEth || j.expectedEth))) * price) /
        Number(units(j.quotedOct))
      : 0
  const octAmount = (amount, symbol) =>
    few(units(amount)) +
    ' ' +
    symbol +
    usdNote(Number(units(amount)) * octPrice)
  const route = card('', steps)
  route.classList.add('full')
  diagram.classList.toggle('live', !!running && j.step !== 'done')
  const delivered = deliveredAmount(j)
  markNodes(diagram, j.step === 'done' && !pendingExit(j))
  board.append(
    diagram,
    card(
      'Money',
      facts([
        [
          'You paid',
          j.ingress?.paid
            ? j.ingress.paid + usdNote(j.ingress.paidUsd)
            : eth(j.input),
        ],
        ['Gas & relay', eth(gasFee(j))],
        ...(j.vault ? [['Liquidity · 0.5%', eth(liquidityFee(j.input))]] : []),
        ['On the way', j.net && octAmount(j.net, 'OCT')],
        [
          j.forwarded ? 'To NEAR Intents' : j.paid ? 'Paid out' : 'Payout',
          j.paid
            ? paidOut(j, eth)
            : j.recovered
              ? octAmount(j.recovered, 'wOCT')
              : j.atMarket
                ? 'at the OCT price then'
                : 'at least ' + eth(j.floor),
        ],
        [
          'Expected',
          !j.paid && !j.recovered && j.expectedEth && eth(j.expectedEth),
        ],
        [
          'Received',
          delivered &&
            few(delivered) +
              ' ' +
              j.onward.symbol +
              usdNote(Number(delivered) * Number(j.order.b.price)),
        ],
        ['Started', hm(j.created)],
        ['Finished', finishedAt(j) && hm(finishedAt(j))],
      ]),
    ),
    card(
      'Wallets',
      facts([
        ['From', ...(known(j.owner || j.source) || [])],
        [
          j.marketExit ? 'Retry wallet' : j.v === 3 ? 'ETH refund' : 'To',
          ...(known(j.dest) || []),
        ],
        [
          'Recipient',
          j.v === 3 && short(j.onward.recipient),
          j.onward?.recipient,
          true,
        ],
        ['Octra A', oct(j.octA), j.octA],
        ['Octra B', oct(j.octB), j.octB],
        ['Payout contract', ...(known(j.target) || [])],
      ]),
    ),
    route,
  )
  const sending = j.pending?.hash || j.recoverHash
  if (sending) {
    const li = steps.querySelector('.current')
    if (li && !li.querySelector('.when')) {
      const end = el('span', '', 'when')
      end.append(opens(explorer(sending), 'Current step'))
      li.append(end)
    }
  }
  return board
}
function progress(id, error = '') {
  const j = load(id)
  validate(j)
  const same = view === id && modal.open

  const waysOpen = same && $('content').querySelector('.waysOut')?.open
  const scroll = same ? $('content').scrollTop : 0
  view = id
  const index = sequence.indexOf(j.step)
  const state = { ...near.jobModel(j), error: !!error }
  if (activeId === id) displayRoute(state)
  const steps = stepDetails(state, true)
  show(
    j.step !== 'done'
      ? headline(j)
      : j.recovered
        ? 'OCT collected'
        : pendingExit(j) || labels.done,
    '',
  )
  const diagram = flow(
    [
      ...(j.ingress?.chain ? [j.ingress.chain] : []),
      'eth',
      'oct',
      'eth',
      ...(state.exit?.chain && !j.recovered ? [state.exit.chain] : []),
    ],
    (index === 0
      ? 0
      : index < 10
        ? 1
        : j.step === 'done' && state.exit?.chain && !j.recovered
          ? 3
          : 2) + (j.ingress?.chain ? 1 : 0),
  )
  const bar = phaseBar(
    (j.step === 'done' ? phases.length : phaseOf(j.step)) + (j.ingress ? 1 : 0),
    error ? 'stop' : running === id ? 'now' : 'wait',
    !!j.ingress,
    j,
  )
  const { sky, deep } = sea(skyOf(j, id, error))
  const total = durationLabel(j)
  if (total) {
    const caption = sky.querySelector('p')
    const duration = el('span', total, 'totalTime')
    const delivery = el('span', j.paid ? 'Delivered in ' : 'Collected in ')
    delivery.append(duration)
    const network = j.forwarded ? j.onward.network : 'Ethereum'
    const recipient = j.forwarded ? j.onward.recipient : j.dest
    caption.classList.add('resultCaption')
    caption.replaceChildren(
      delivery,
      el('span', network + ' · ' + short(recipient)),
    )
  }
  deep.append(bar)
  if (j.step === 'done') {
    if (j.recovered) {
      line(
        'The OCT is in the recipient wallet on Ethereum, as the token wOCT.',
        'hint',
      )
      if (provider)
        button('Show wOCT in my wallet', () =>
          walletCall('wallet_watchAsset', {
            type: 'ERC20',
            options: { address: token, symbol: 'wOCT', decimals: 6 },
          }).catch(() => toast('Add it by address', token, 'info')),
        )
    }
  }
  if (running === id) {
    const box = el('div', '', 'working')
    const text = el('div')
    const elapsed = el('small')
    text.append(el('strong', activity(j)), elapsed)
    box.append(el('i', '', proving(j) ? 'pulse' : 'spin'), text)
    const steps = phases[phaseOf(j.step)]?.[1] || []
    if (steps.length > 1) {
      const parts = el('div', '', 'parts')
      parts.setAttribute('aria-hidden', 'true')
      for (const s of steps)
        parts.append(
          el(
            'b',
            '',
            s === j.step
              ? 'on'
              : steps.indexOf(s) < steps.indexOf(j.step)
                ? 'full'
                : '',
          ),
        )
      text.append(parts)
    }
    ;(bar.querySelector('.now') || deep).append(box)
    const update = () => {
      const ends = bar.tick(hiccup)
      if (!hiccup) {
        sky.firstChild.textContent = minutesTo(ends)
        sky.lastChild.textContent = 'arrives around ' + hm(ends)
      }
      elapsed.textContent =
        clock(j.created) +
        ' passed' +
        (pace(j).slow ? ', slower than usual' : '') +
        (sequence.indexOf(j.step) >= sequence.indexOf('lock')
          ? '. Do not close this tab.'
          : floating()
            ? ''
            : '. Keep this tab visible.')
    }
    update()
    const timer = setInterval(() => {
      if (!elapsed.isConnected || !modal.open) clearInterval(timer)
      else update()
    }, 1000)
    if (
      canFloat() &&
      !floating() &&
      sequence.indexOf(j.step) < sequence.indexOf('lock')
    ) {
      if (slowed)
        line(
          'Chrome slowed this swap while the tab was hidden. Keep a small window on top and it runs at full speed.',
          'warning',
        )
      deep.append(floatButton())
    }
  }
  const acts = el('div', '', 'acts')
  const ways = waysOut(j, id, error)
  if (ways) {
    const back = returnable(j)
    ways.open = !!waysOpen || !!error || (back && running !== id)
    const own = el('button', back ? 'Take it back' : 'Manual recovery')
    own.onclick = () => {
      ways.open = !ways.open
      if (ways.open) ways.scrollIntoView({ block: 'nearest' })
    }
    acts.append(own)
  }
  const completed = j.step === 'done' && j.paid && !pendingExit(j)
  let leftover
  if (
    (completed || (j.step === 'done' && j.recovered)) &&
    j.deposit &&
    j.owner &&
    !j.leftoverReturned
  )
    leftover = button('Check leftover ETH', async () => {
      try {
        await navigator.locks.request('veil:' + id, async () => {
          const saved = load(id)
          check(
            saved?.step === 'done' &&
              saved.deposit &&
              eq(saved.source, j.source) &&
              eq(saved.owner, j.owner),
            'Reopen the swap.',
          )
          check(!saved.leftoverReturned, 'This balance was already returned.')
          const { balance, cost } = await returnPlan(
            client,
            saved.source,
            saved.owner,
          )
          const gas =
            (cost * 125n) / 100n < balance ? (cost * 125n) / 100n : balance - 1n
          if (
            !confirm(
              'Return leftover ETH to your original Ethereum account ' +
                saved.owner +
                '? Balance: ' +
                formatEther(balance) +
                ' ETH. Maximum fee: ' +
                formatEther(gas) +
                ' ETH. This transfer is public.',
            )
          )
            return
          try {
            const key = await openKeys(
              id,
              await signFor(id, saved.owner, saved.host),
            )
            check(
              eq(depositAddress(key), saved.source),
              'Wrong deposit wallet.',
            )
            const { value, hash } = await sendBack(
              key,
              client,
              saved.owner,
              gas,
            )
            saved.leftoverReturned = { hash, value: String(value) }
            persist(saved)
            if (view === id && modal.open) progress(id)
            toast('ETH returned', formatEther(value) + ' ETH')
          } finally {
            lock(id)
          }
        })
      } catch (e) {
        toast('Deposit wallet', errorText(e), 'warn')
      }
    })
  const orderButton = j.step === 'done' && j.paid && j.onward && near.exit(j)
  if (
    j.marketExit &&
    (j.exitError || j.recovered || pendingExit(j) === 'Check payout order')
  ) {
    line(
      j.exitError || 'Check the provider status before recovering this wallet.',
      'warning',
    )
    if (j.forwarded && !j.exitError)
      button('Check payout status', () => followExit(j))
    if (j.exitError)
      button('Resume payout', async () => {
        try {
          if (!(await restoreKeys(id))) await unlockWithWallet(j)
          await retryExit(id)
        } catch (e) {
          toast('Cannot resume', errorText(e), 'warn')
        }
      })
    button('Recover temporary wallet', async () => {
      if (
        !confirm(
          'This downloads a private key that controls the retry wallet. Never share it. Check pending transactions before moving funds.',
        )
      )
        return
      try {
        await unlockWithWallet(j)
        download({
          id: j.id + '-retry-wallet',
          address: j.dest,
          privateKey: payoutKey(j, depositKey(id)),
        })
      } catch (e) {
        toast('Cannot recover wallet', errorText(e), 'warn')
      }
    })
  }
  if (running === id) {
    const stop = button(paused ? 'Pausing…' : 'Pause', () => {
      paused = true
      stop.disabled = true
      stop.textContent = 'Pausing…'
    })
    stop.disabled = paused
    stop.title = 'Stops after the current step'
    stop.id = 'pauseSwap'
    $('close').before(stop)
  } else if (j.step !== 'done') {
    if (!hasKeys(j) && !['mint', 'deploy', 'settle'].includes(j.step)) {
      line('Sign the same free message to continue this swap.')
      const open = button(
        'Unlock with wallet',
        async () => {
          open.disabled = true
          try {
            await unlockWithWallet(j)
            progress(id)
            void run(id)
          } catch (e) {
            open.disabled = false
            toast(
              'Not unlocked',
              e.code === 4001 ? 'You rejected the signature.' : errorText(e),
              'warn',
            )
          }
        },
        'primary',
      )
    } else if (j.step === 'entry' && j.pending && !j.pending.hash)
      line(
        'Check the transaction hash in your wallet. Do not send funds again.',
        'warning',
      )
    else if (!j.recoverHash)
      button(
        j.step === 'entry' && !j.pending ? 'Sign and start' : 'Continue',
        () => run(id),
        'primary',
      )
    if (j.pending?.submitted && Date.now() - j.pending.submitted > 150000)
      button('Resend the same transaction', async () => {
        try {
          await replay(j)
          run(id)
        } catch (e) {
          line(errorText(e), 'warning')
        }
      })
    if (j.recoverHash && (j.recoverLost || error)) {
      button('Check recovery', () => followRecovery(id))
      if (j.recoverLost > 30)
        button('Stop tracking cancelled transaction', async () => {
          if (
            !confirm(
              'Only continue if your wallet confirms cancellation or removal and there is no replacement. This stops local tracking and does not cancel a transaction on Ethereum.',
            )
          )
            return
          try {
            await navigator.locks.request('veil:' + id, async () => {
              const fresh = load(id)
              check(
                fresh?.recoverHash === j.recoverHash && fresh.recoverLost > 30,
                'Reopen the swap.',
              )
              await recover(fresh, client, provider, () => persist(fresh), true)
            })
            progress(id)
          } catch (e) {
            toast('Check recovery', errorText(e), 'warn')
          }
        })
      const replacement = el('input')
      replacement.placeholder = 'Replacement transaction hash'
      const use = el('button', 'Check replacement')
      use.onclick = async () => {
        try {
          const hash = replacement.value.trim()
          check(/^0x[0-9a-f]{64}$/i.test(hash), 'Check the hash.')
          await navigator.locks.request('veil:' + id, async () => {
            const candidate = load(id)
            check(
              candidate?.recoverHash === j.recoverHash &&
                candidate.rev === j.rev,
              'Reopen the swap.',
            )
            candidate.recoverHash = hash
            const receipt = await client.getTransactionReceipt({ hash })
            check(receipt.status === 'success', 'Replacement is not confirmed.')
            await recover(candidate, client, provider, () => persist(candidate))
            if (candidate.step === 'done') await finishRecovery(candidate)
          })
          progress(id)
        } catch (e) {
          toast('Check recovery', errorText(e), 'warn')
        }
      }
      fold('My wallet replaced the transaction', replacement, use)
    }
    if (j.step === 'entry' && !j.deposit && j.pending && !j.pending.hash) {
      button('Look for deposit', async () => {
        try {
          const toBlock = await client.getBlockNumber()
          const logs = await client.getLogs({
            event: Entry.abi.find((x) => x.name === 'Order'),
            args: { ticket: keccak256(j.ticket) },
            fromBlock: toBlock > 900n ? toBlock - 900n : 0n,
            toBlock,
          })
          check(
            logs.length === 1,
            'No unique payment in recent blocks. Check your wallet history. Do not send again.',
          )
          const tx = await client.getTransaction({
            hash: logs[0].transactionHash,
          })
          check(
            eq(tx.from, j.source) && !tx.to && tx.value === BigInt(j.input),
            'Check the payment in your wallet.',
          )
          j.pending = { hash: tx.hash }
          persist(j)
          progress(id)
        } catch (e) {
          toast('Check deposit', errorText(e), 'warn')
        }
      })
    }
    if (j.step === 'entry' && !j.deposit) {
      const hash = el('input')
      hash.placeholder = '0x…'
      hash.setAttribute('aria-label', 'Ethereum transaction hash')
      const save = el('button', 'Use this hash')
      save.onclick = () => {
        const h = hash.value.trim()
        if (!/^0x[0-9a-f]{64}$/i.test(h))
          return toast(
            'Check the hash',
            'It has 64 characters after 0x.',
            'warn',
          )
        j.pending = { hash: h }
        persist(j)
        progress(id)
      }
      fold('I already sent the deposit', hash, save)
    }
    if (['deploy', 'settle'].includes(j.step) && !j.pending && !j.recoverHash)
      button('Collect wOCT yourself', async (e) => {
        e.target.disabled = true
        try {
          await navigator.locks.request(
            'veil:' + j.id,
            { ifAvailable: true },
            async (l) => {
              check(
                l && load(j.id).rev === j.rev,
                'The status changed. Open the route again.',
              )
              await recover(j, client, provider, () => persist(j))
            },
          )
          progress(j.id)
          void followRecovery(j.id)
        } catch (err) {
          toast(
            'Not done yet',
            err.code === 4001 ? 'You rejected the request.' : errorText(err),
            'warn',
          )
          e.target.disabled = false
        }
      })
  }
  const board = dashboard(j, id, steps.details, diagram)
  if (completed) {
    acts.classList.add('resultActions')
    const toggle = el('button', 'Hide details')
    toggle.setAttribute('aria-expanded', 'true')
    toggle.onclick = () => {
      const hidden = board.classList.toggle('hideCards')
      toggle.textContent = hidden ? 'Show details' : 'Hide details'
      toggle.setAttribute('aria-expanded', String(!hidden))
    }
    acts.append(toggle)
  }
  deep.append(acts, ...(ways ? [ways] : []))
  if (leftover) deep.append(leftover)
  if (j.leftoverReturned) {
    const link = el(
      'a',
      'Returned ' +
        formatEther(BigInt(j.leftoverReturned.value)) +
        ' ETH to original wallet',
    )
    link.href = 'https://etherscan.io/tx/' + j.leftoverReturned.hash
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    deep.append(link)
  }
  $('content').append(board)
  if (
    !running &&
    !(j.marketExit && (j.recovered || pendingExit(j))) &&
    !(j.forwarded && pendingExit(j) === 'Delivering via NEAR Intents') &&
    (j.step === 'done' || (j.step === 'entry' && !j.pending && !j.deposit))
  ) {
    const remove = button('Delete record', async () => {
      if (!remove.dataset.armed) {
        remove.dataset.armed = '1'
        remove.classList.add('danger')
        remove.textContent = 'Delete this route and its keys for good?'
        return
      }
      remove.disabled = true
      try {
        await navigator.locks.request('veil:' + id, { ifAvailable: true }, async (held) => {
          check(held, 'This swap is busy')
          await navigator.locks.request('veil:exit:' + id, { ifAvailable: true }, async (exit) => {
            const current = load(id)
            check(exit && current && current.rev === j.rev && !current.pending,
              'Reopen this swap before deleting it')
            check(!current.marketExit || !pendingExit(current), 'Payout still pending')
            await clearDeposit(id, true)
            await erase(id, true)
            near.clearHistory(current)
            localStorage.removeItem(key(id))
          })
        })
        if (activeId === id) near.resetPlan()
        if (view === id && modal.open) modal.close()
        toast('Record deleted', '', 'info')
      } catch {
        remove.disabled = false
        toast('Record not deleted', 'Reopen the swap and try again.', 'warn')
      }
    })
    acts.append(remove)
  }
  if (completed && orderButton instanceof HTMLButtonElement) {
    orderButton.classList.remove('primary')
    acts.append(orderButton)
  }
  $('content').scrollTop = scroll
}
const pageTitle = document.title
// A phone that turns its screen off stops the swap.
let awake = null
async function stayAwake(on) {
  try {
    if (!on) {
      await awake?.release()
      awake = null
    } else if (!document.hidden && (!awake || awake.released))
      awake = await navigator.wakeLock?.request('screen')
  } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (running) void stayAwake(true)
})
function paintRun(j) {
  void stayAwake(!!j)
  const index = j ? sequence.indexOf(j.step) : 0
  document.title = j
    ? pageTitle +
      ' (' +
      index +
      '/' +
      (sequence.length - 1) +
      ') ' +
      labels[j.step]
    : pageTitle
  $('historyBtn').classList.toggle('busy', !!j)
}
// The user never depends on Veil's server: whatever it cannot do or pay for,
// the user's own wallet can.
// Collecting wOCT is a single transaction of the user. Follow it to the end and
// say that the money has arrived.
async function finishRecovery(j) {
  if (!j.marketExit) await erase(j.id)
  await clearDeposit(j.id)
}
const collecting = new Set()
async function followRecovery(id) {
  if (collecting.has(id)) return
  collecting.add(id)
  const redraw = (problem) => {
    if (view === id && modal.open) progress(id, problem)
  }
  try {
    for (;;) {
      const j = load(id)
      if (!j?.recoverHash) return
      let problem = ''
      // Another tab may be following the same order.
      await navigator.locks
        .request('veil:' + id, async () => {
          const fresh = load(id)
          if (fresh?.recoverHash)
            await recover(fresh, client, provider, () => persist(fresh))
        })
        .catch((e) => {
          problem = errorText(e)
        })
      const now = load(id)
      if (problem) {
        redraw(problem)
        if (!now.recoverHash) toast('Not collected', problem, 'warn')
        return
      }
      if (now.step === 'done') {
        await finishRecovery(now)
        redraw()
        toast(
          'OCT collected',
          units(now.recovered) + ' wOCT arrived at ' + short(now.dest),
        )
        return notify('Your OCT has arrived', 'Open Shade Swap to see the details.')
      }
      if (!now.recoverHash) return redraw()
      await new Promise((r) => setTimeout(r, 4000))
    }
  } finally {
    collecting.delete(id)
  }
}
async function takeOver(id, prepare, only, stop) {
  if (!provider) discoverWallet()
  check(provider, 'Open this page in the browser with your wallet.')
  await walletCall('eth_requestAccounts')
  await switchTo(provider, 'eth')
  if (only) await useAccount(provider, only)
  paused = true
  // A proof under way must not finish and leave this page.
  if (stop && running === id) cool()
  while (running === id) await new Promise((r) => setTimeout(r, 200))
  const j = load(id)
  check(j.step !== 'done', 'The swap has just finished.')
  const next = (await prepare(j)) || j
  persist(next)
  view = id
  void run(id)
}
const lowPrice = /below your minimum/
function waysOut(j, id, error) {
  if (
    !(byServer.includes(j.step) || returnable(j)) ||
    j.pending?.part ||
    j.recoverHash
  )
    return
  const failed = payoutFailures.get(id) === j.step
  const stuck =
    ['deploy', 'settle'].includes(j.step) &&
    !j.pending?.hash &&
    running === id &&
    Date.now() - Math.max(j.times?.[j.step] || Date.now(), payoutStarted) >=
      15 * 60000
  if (!returnable(j) && !failed && !stuck) return
  const list = []
  const offer = (...one) => list.push(one)
  const alone = (extra) => (j) => {
    Object.assign(j, { self: true, pending: null }, extra)
  }
  if (returnable(j))
    offer(
      'Return the money to my wallet',
      'The private part has not begun. The OCT goes back through the bridge and becomes ETH again. You pay the Ethereum gas.',
      (j) => turnBack(j, client, tolerance),
      null,
      true,
    )
  else {
    if (!j.self)
      offer(
        'Finish with my own wallet',
        'Automatic payout is delayed. You can wait or finish with your own Ethereum wallet and pay gas. Using your original wallet may link the deposit and payout. This cannot speed up the bridge.',
        alone(),
      )
    if (
      !j.atMarket &&
      [2, 3].includes(j.v) &&
      !j.anyPrice &&
      lowPrice.test(error + (running === id ? hiccup : ''))
    )
      offer(
        'Sell at the current price',
        'Goes below your minimum. Only the recipient wallet can agree to that: ' +
          short(j.dest),
        alone({ anyPrice: '1' }),
        j.dest,
      )
  }
  if (!list.length) return
  const box = el('details', '', 'fold waysOut')
  box.append(el('summary', 'Get the money without Veil’s server'))
  for (const [title, text, prepare, only, stop] of list) {
    const b = el('button', title)
    b.onclick = async () => {
      b.disabled = true
      b.textContent = 'Preparing…'
      try {
        await takeOver(id, prepare, only, stop)
      } catch (e) {
        b.disabled = false
        b.textContent = title
        toast(
          'Not started',
          e.code === 4001 ? 'You rejected the request.' : errorText(e),
          'warn',
        )
      }
    }
    box.append(el('p', text), b)
  }
  return box
}
async function run(id) {
  if (running) return
  running = id
  payoutStarted = Date.now()
  payoutFailures.delete(id)
  paused = false
  slowed = false
  hiccup = ''
  let failure = ''
  let cleanup = ''
  const pulse = setInterval(() => floatJob(load(id)), 1000)
  try {
    await navigator.locks.request(
      'veil:' + id,
      { ifAvailable: true },
      async (l) => {
        check(l, 'This route is open in another tab')
        try {
          const j = load(id)
          const save = () => {
            persist(j)
            if (view === id && modal.open) progress(id)
          }
          // Only the deposit is signed here. Later steps must not need its key: it
          // is not loaded after a reload.
          const signer =
            j.deposit && j.step === 'entry'
              ? localWallet(depositKey(id), client, id)
              : provider
          void getAhead(j).catch(() => {})
          // After a reload the last operation may never have left this page.
          if (/^[a-f0-9]{64}$/.test(j.pending?.hash || ''))
            await replay(j).catch(() => (j.pending.resent = 0))
          let retries = 0
          while (!paused && j.step !== 'done') {
            if (view === id && modal.open) progress(id)
            paintRun(j)
            note(labels[j.step] + ' · open History for details')
            const previous = j.step
            try {
              if (j.deposit && j.step === 'entry') {
                const alive = await checkDeposit(j, client)
                save()
                check(
                  alive,
                  'The deposit did not go through in time. Your ETH is still in this swap.',
                )
              }
              // After the deposit only the user's own wallet ever signs.
              await tick(
                j,
                client,
                j.step === 'entry' ? signer : provider,
                save,
              )
              retries = 0
              payoutFailures.delete(id)
              hiccup = ''
            } catch (e) {
              // Before the deposit is on its way, a problem goes to the user.
              const sent =
                j.step !== 'entry' || !!j.pending?.hash || !!j.deposit
              const exhausted = !sent || ++retries > patience(e)
              if (byServer.includes(j.step) && !j.self) {
                // An ordinary bridge wait or a moving market is not a relay outage.
                const outage = noServer.test(e.message) || !e.retry
                if (exhausted || (outage && retries >= 2))
                  payoutFailures.set(id, j.step)
                else payoutFailures.delete(id)
              }
              if (exhausted) throw e
              // Step names only: no addresses or amounts.
              console.warn('Veil repeats', j.step)
              // Waiting for the bridge is normal. A server that cannot pay is not.
              if (retries > 1 && noServer.test(e.message)) hiccup = e.message
              else if (retries > 2 && !e.retry)
                hiccup = 'A network node is not answering well. Trying again.'
            }
            // Everything the next steps will need can be built now.
            if (previous !== j.step) void getAhead(j).catch(() => {})
            if (previous === j.step)
              await new Promise((r) => setTimeout(r, pollDelay(j)))
            else if (j.step !== 'done') {
              const was = phaseOf(previous)
              if (was !== phaseOf(j.step))
                toast(
                  phases[was][0] + ' done',
                  'Next: ' + phases[phaseOf(j.step)][0].toLowerCase(),
                )
            }
          }
          if (j.step === 'done') {
            if (!j.marketExit) await erase(id)
            await clearDeposit(id)
          }
        } catch (e) {
          const left = load(id)
          if (
            left?.step === 'entry' &&
            !left.pending &&
            (left.deposit ||
              e.code === 4001 ||
              (e instanceof Notice &&
                !e.retry &&
                /quote expired|terms changed/i.test(e.message)))
          ) {
            if (left.deposit) near.handed(id, false)
            else await erase(id)
            localStorage.removeItem(key(id))
            cleanup = left.deposit ? 'order' : 'cancel'
          }
          throw e
        }
      },
    )
  } catch (e) {
    failure = e.code === 4001 ? 'You rejected the transaction.' : errorText(e)
  } finally {
    clearInterval(pulse)
    cool()
    running = null
    floatJob(load(id), failure || (paused ? 'Paused.' : ''))
    paintRun(null)
    // Nothing was sent: leave no unfinished record behind.
    const left = load(id)
    if (cleanup === 'order') {
      busy(false)
      $('start').textContent = 'Swap'
      return near.reopen(id, failure)
    }
    if (!left) {
      if (!cleanup) {
        busy(false)
        $('start').textContent = 'Swap'
        return
      }
      if (activeId === id) near.resetPlan()
      if (view === id && modal.open) modal.close()
      busy(false)
      $('start').textContent = 'Swap'
      note(failure, 'warn')
      toast('Nothing was sent', failure, 'warn')
      return
    }
    busy(false)
    $('start').textContent = 'Swap'
    const done = load(id).step === 'done'
    if (activeId === id)
      displayRoute({ ...near.jobModel(load(id)), error: !!failure })
    const pending = pendingExit(load(id))
    note(failure || pending || labels[load(id).step], failure ? 'warn' : '')
    if (view === id && modal.open) progress(id, failure)
    if (failure) {
      toast('The swap needs you', failure, 'warn')
      notify('Your swap needs you', 'Open Shade Swap to continue.')
    } else if (pending) {
      const hint =
        left.v === 3
          ? 'Open History for payout details.'
          : 'Open History and select the second wallet to finish the transfer.'
      if (left.forwarded || left.marketExit) followExit(left)
      toast(pending, hint, 'info')
      notify(pending, hint)
    } else if (done) {
      toast('Swap complete', 'ETH was paid to the recipient.')
      notify('Swap complete', 'Open Shade Swap to see the details.')
    } else toast('Paused', 'Continue from History at any time.', 'info')
  }
}
$('historyBtn').onclick = () => {
  view = null
  show('History', '')
  const notice = el('div', '', 'historyNotice')
  notice.append(
    el('strong', 'Saved in this browser only'),
    el(
      'p',
      'Clearing site data deletes your swap history and can prevent recovery. Keep it until all swaps are complete.',
    ),
  )
  $('content').append(notice)
  const jobs = Object.keys(localStorage)
    .filter((k) => k.startsWith('veil.v4.'))
    .map((k) => JSON.parse(localStorage[k]))
    .sort((a, b) => b.created - a.created)
  let day = ''
  for (const j of jobs) {
    const when = new Date(j.created),
      ago = Math.round(
        (new Date().setHours(0, 0, 0, 0) -
          new Date(when).setHours(0, 0, 0, 0)) /
          86400000,
      ),
      title =
        ago < 1
          ? 'Today'
          : ago === 1
            ? 'Yesterday'
            : when.toLocaleDateString('en-GB', {
                day: 'numeric',
                month: 'long',
              })
    if (title !== day) $('content').append(el('h3', (day = title), 'day'))
    const b = button('', () => progress(j.id), 'job')
    const paid = j.ingress?.paid || fmt(BigInt(j.input)) + ' ETH',
      left = el('span'),
      right = el('span', '', 'end'),
      pending = pendingExit(j),
      delivered = deliveredAmount(j),
      state = pending
        ? 'wait'
        : j.step === 'done'
          ? 'ok'
          : running === j.id
            ? 'run'
            : 'wait'
    left.append(
      el('strong', paid),
      el('small', 'to ' + short(j.v === 3 ? j.onward.recipient : j.dest)),
    )
    right.append(
      el(
        'strong',
        delivered
          ? few(delivered) + ' ' + j.onward.symbol
          : j.paid
            ? fmt(BigInt(j.paid)) + ' ETH'
            : j.recovered
              ? few(units(j.recovered)) + ' wOCT'
              : phases[phaseOf(j.step)]?.[0] || '',
      ),
      el(
        'em',
        pending ||
          (state === 'ok'
            ? 'Done at ' +
              hm(
                Number(
                  localStorage.getItem(
                    'veil.delivered.' + (j.retry?.order || j.order)?.id,
                  ),
                ) ||
                  j.times?.done ||
                  j.created,
              )
            : state === 'run'
              ? 'About ' + pace(j).minutes + ' min left'
              : 'Continue'),
        state,
      ),
    )
    const symbol = paid.split(' ')[1]
    b.append(
      icon(symbol === 'ETH' ? 'eth' : j.ingress?.chain, symbol),
      left,
      right,
    )
  }
  const count = near.history()
  if (!jobs.length && !count) {
    const empty = el('div', '', 'empty')
    empty.append(
      el('strong', 'No swaps yet'),
      el('p', 'Routes you start are kept here, on this device only.'),
    )
    $('content').append(empty)
  }
}
function legacyImport() {
  const file = document.createElement('input')
  file.type = 'file'
  file.accept = '.json'
  fold(
    'Legacy backups',
    button('Import older swap record', () => file.click()),
  )
  file.onchange = async () => {
    try {
      const f = file.files[0]
      check(f.size < 50000, 'This recovery file has the wrong size')
      const j = JSON.parse(await f.text())
      validate(j)
      check(
        /^[0-9a-f-]{36}$/.test(j.id) && !load(j.id),
        'This record already exists or is damaged',
      )
      button(
        'Unlock with wallet',
        async () => {
          try {
            await unlockWithWallet(j)
            persist(j)
            progress(j.id)
            toast('Swap restored')
          } catch (e) {
            line(errorText(e), 'warning')
          }
        },
        'primary',
      )
    } catch (e) {
      line(errorText(e), 'warning')
    }
  }
}

const near = mount({
  $,
  show,
  modal,
  line,
  button,
  draft,
  quoted,
  displayRoute,
  note,
  busy,
  autoQuote: () => autoQuote(),
  cancelQuote: () => clearTimeout(quoteTimer),
  newDeposit,
  startFrom,
  takeBack,
  unlockOrder,
  dropKeys: erase,
  phaseBar,
  intentBoard,
  sea,
  into,
  hm,
  short,
  setFloat,
  closeFloat,
  costly,
  showCosts,
  agree,
  onArrive: () => {
    toast('ETH arrived', 'Confirm the private part in your wallet.')
    notify('Your ETH arrived', 'Open Shade Swap to continue the swap.')
  },
  getTolerance: () => tolerance,
  account: () => account,
  balance: () => balance,
  wallet: () => provider,
  refresh,
  preview: async (x) => {
    let q
    try {
      q = await service('quote', { input: String(x), liquidity: true })
    } catch {
      q = await previewOnly(x)
    }
    const r =
      q.result ||
      (await estimate(client, netInput(x, BigInt(q.fee)), BigInt(q.reserve)))
    check(!r.bridgeState.reason, r.bridgeState.reason)
    return {
      out: BigInt(r.output),
      enabled: q.enabled && !q.warning,
      intentPayout: q.intentPayout,
      fee: BigInt(q.fee),
      lp: BigInt(q.liquidityFee || 0),
      impact: r.impact || 0,
      poolFee: r.poolFee || 0,
    }
  },
  gas: async () => depositReserve(await client.getGasPrice()),
})
mountPages($, near, finishedAt)
refresh()
paintPower()
discoverWallet()
// Pick up swaps that were interrupted by a reload or a closed tab.
async function resumeAll() {
  for (const k of Object.keys(localStorage).filter((k) =>
    k.startsWith('veil.v4.'),
  )) {
    try {
      const j = JSON.parse(localStorage[k])
      if (j.recoverHash) {
        progress(j.id)
        void followRecovery(j.id)
        continue
      }
      if (j.step === 'done') {
        if (
          (j.marketExit &&
            j.paid &&
            near.jobModel(j).exit.status !== 'SUCCESS') ||
          (j.forwarded &&
            !['SUCCESS', 'FAILED', 'REFUNDED'].includes(
              near.jobModel(j).exit.status,
            ))
        )
          followExit(j)
        continue
      }
      if (j.step === 'entry' && !j.pending?.hash && !j.deposit) continue
      const { held } = await navigator.locks.query()
      if (running || held.some((l) => l.name === 'veil:' + j.id)) continue
      const needsKeys = !['mint', 'deploy', 'settle'].includes(j.step)
      if (needsKeys && !(await restore(j))) {
        toast('A swap is waiting', 'Open History and unlock it.', 'warn')
        continue
      }
      activeId = j.id
      // Left alone for a while before the private part: the user may want the
      // money back instead, and that is possible only until it goes on.
      const last = Math.max(j.created, ...Object.values(j.times || {}))
      if (returnable(j) && Date.now() - last > 15 * 60000) {
        progress(j.id)
        toast('Your swap is waiting', 'Continue it or take the money back.')
        continue
      }
      progress(j.id)
      toast('Continuing your swap', labels[j.step], 'info')
      await run(j.id)
    } catch {}
  }
  if (!running) near.follow()
}
void resumeAll()

// Closing the tab stops the proofs. Ask first while a swap is running.
window.addEventListener('beforeunload', (e) => {
  if (running) e.preventDefault()
})

// A static deployment has no relay. Keep quotes available without starting a deposit.
if (location.hostname.endsWith('.chatgpt.site')) {
  const start = $('start')
  const previewLabel = () => {
    if (start.textContent !== 'Preview only · Octra relay offline')
      start.textContent = 'Preview only · Octra relay offline'
    if (!start.disabled) start.disabled = true
  }
  previewLabel()
  new MutationObserver(previewLabel).observe(start, {
    childList: true,
    attributes: true,
    attributeFilter: ['disabled'],
  })
  start.onclick = null
}
