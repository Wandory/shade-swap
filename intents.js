import { tokenLogos, networkLogos } from './logos.js'
const tokenNames = new Map(
  Object.entries({
    ETH: 'Ether',
    USDC: 'USD Coin',
    WETH: 'Wrapped Ether',
    WBTC: 'Wrapped Bitcoin',
    USDT: 'Tether USD',
    cbBTC: 'Coinbase Wrapped BTC',
    DAI: 'Dai',
    BTC: 'Bitcoin',
    SOL: 'Solana',
    USDe: 'Ethena USDe',
  }),
)
const tokenName = (t) =>
  tokenNames.get(t.symbol) || t.coingeckoId?.replaceAll('-', ' ') || t.symbol
import { stepDetails } from './steps.js'
import {
  displayBalance,
  walletBalances,
  externalBalances,
  switchTo,
  chainId,
} from './holdings.js'
import {
  formatUnits,
  parseUnits,
  isAddress,
  zeroAddress,
  encodeFunctionData,
  decodeFunctionResult,
  erc20Abi,
} from 'viem'
const chains = {
  near: 'NEAR',
  zec: 'Zcash',
  base: 'Base',
  qtc: 'QTC',
  prl: 'PRL',
  eth: 'Ethereum',
  abs: 'Abstract',
  sui: 'Sui',
  btc: 'Bitcoin',
  sol: 'Solana',
  fogo: 'Fogo',
  arb: 'Arbitrum',
  doge: 'Dogecoin',
  xrp: 'XRP',
  gnosis: 'Gnosis',
  starknet: 'Starknet',
  bera: 'Berachain',
  bsc: 'BNB Chain',
  monad: 'Monad',
  xlayer: 'X Layer',
  plasma: 'Plasma',
  pol: 'Polygon',
  tron: 'Tron',
  ton: 'TON',
  op: 'Optimism',
  avax: 'Avalanche',
  stellar: 'Stellar',
  cardano: 'Cardano',
  aptos: 'Aptos',
  ltc: 'Litecoin',
  bch: 'Bitcoin Cash',
  aleo: 'Aleo',
  dash: 'Dash',
  hood: 'Robinhood',
  adi: 'ADI',
  scroll: 'Scroll',
  movement: 'Movement',
  miden: 'Miden',
  hypercore: 'HyperCore',
  oct: 'Octra',
}
const files = {
  oct: 'octra',
  hypercore: 'hyper-evm',
  near: 'near-protocol',
  eth: 'ethereum',
  abs: 'abstract',
  btc: 'bitcoin',
  sol: 'solana',
  arb: 'arbitrum-one',
  bera: 'berachain',
  bsc: 'binance-smart-chain',
  xlayer: 'x-layer',
  pol: 'polygon',
  op: 'optimism',
  avax: 'avalanche',
  ltc: 'litecoin',
  hood: 'robinhood',
  doge: 'DOGE',
  zec: 'ZEC',
  bch: 'BCH',
  aleo: 'ALEO',
  dash: 'DASH',
}
const icons = new Set(
  'base sui xrp gnosis starknet monad plasma tron ton stellar cardano aptos scroll movement BTC ETH USDC USDT SOL ZEC LTC BCH DOGE ALEO DASH NEAR DAI BNB TRX XRP POL WBTC SUI ADA APT AVAX LINK UNI'.split(
    ' ',
  ),
)
export const name = (c) => (Object.hasOwn(chains, c) ? chains[c] : c)
function el(tag, txt = '', cls = '') {
  let e = document.createElement(tag)
  e.className = cls
  e.textContent = txt
  return e
}
export function icon(c, s) {
  const b = el('b', '', 'icon ' + (c === 'oct' ? 'oct' : ''))

  const f = s
    ? Object.hasOwn(tokenLogos, s) && tokenLogos[s]
    : Object.hasOwn(networkLogos, c)
      ? networkLogos[c]
      : Object.hasOwn(files, c)
        ? files[c]
        : icons.has(c)
          ? c
          : null
  b.dataset.symbol = s || c
  const fallback = () => {
    b.classList.add('initials')
    b.textContent = (s || c).slice(0, 2).toUpperCase()
  }
  if (!f) fallback()
  else {
    const img = el('img')
    img.alt = ''
    img.onerror = fallback
    img.src = '/assets/' + (f.endsWith('.png') ? f : f + '.svg')
    b.append(img)
  }
  return b
}
export function flow(path, step) {
  const row = el('div', '', 'nodes')
  path.forEach((c, i) => {
    if (i)
      row.append(
        el(
          'div',
          '',
          'link ' +
            (step === undefined || step === i || (step === 0 && i === 1)
              ? 'moving'
              : step > i
                ? 'done'
                : ''),
        ),
      )
    const node = el('div', '', i === step ? 'current' : '')
    node.append(icon(c), el('small', name(c)))
    row.append(node)
  })
  return row
}
const prefix = 'veil.near.'
export function orderExpiry(req, q) {
  return Math.min(
    Date.parse(req.deadline),
    Date.parse(q.deadline),
    q.timeWhenInactive ? Date.parse(q.timeWhenInactive) : Infinity,
  )
}
export function incomingOrder(store, now = Date.now()) {
  const candidates = []
  for (const k of Object.keys(store)) {
    if (!k.startsWith(prefix)) continue
    let o
    try {
      o = JSON.parse(store.getItem(k))
    } catch {
      continue
    }
    if (
      o?.plan?.stage !== 'in' ||
      o.continued ||
      o.returned ||
      !o.a ||
      !o.q ||
      !o.req ||
      !(now - o.created < 86400000)
    )
      continue
    const status = store.getItem('veil.status.' + o.id)
    if (['FAILED', 'REFUNDED'].includes(status)) continue
    const known = [
      'SUCCESS',
      'KNOWN_DEPOSIT_TX',
      'PROCESSING',
      'INCOMPLETE_DEPOSIT',
    ].includes(status)
    if (
      !known &&
      !o.sent &&
      (status === 'EXPIRED' || now >= orderExpiry(o.req, o.q))
    )
      continue
    if (!known && !o.sent && chainId(o.a.blockchain) && o.q.depositMemo == null)
      continue
    candidates.push({ o, priority: known ? 2 : o.sent ? 1 : 0 })
  }
  return candidates.sort(
    (a, b) => b.priority - a.priority || b.o.created - a.o.created,
  )[0]?.o
}
const states = {
  EXPIRED: 'Order expired',
  PENDING_DEPOSIT: 'Waiting for payment',
  KNOWN_DEPOSIT_TX: 'Payment detected',
  INCOMPLETE_DEPOSIT: 'Incomplete payment',
  PROCESSING: 'Swapping',
  SUCCESS: 'Swap complete',
  FAILED: 'Swap failed',
  REFUNDED: 'Funds returned',
}
async function api(path, body) {
  const res = await fetch('https://1click.chaindefuser.com/v0/' + path, {
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(20000),
    ...(body
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        }
      : {}),
  })
  const data = await res.json()
  if (!res.ok)
    throw Error(
      String(data.message || '1Click error ' + res.status).slice(0, 220),
    )
  return data
}
const evm = new Set(
  'eth arb base op bsc pol avax gnosis monad plasma xlayer bera scroll abs hood adi'.split(
    ' ',
  ),
)
const label = (t) => t.symbol + ' · ' + name(t.blockchain)
const units = (x, t) => formatUnits(BigInt(x), t.decimals) + ' ' + t.symbol
function check(
  ok,
  msg = '1Click returned a different quote. Refresh and try again.',
) {
  if (!ok) throw Error(msg)
}
function address(a, t) {
  check(
    a &&
      !/\s/.test(a) &&
      a.length <= 256 &&
      (!evm.has(t.blockchain) ||
        (isAddress(a) && a.toLowerCase() !== zeroAddress)),
    'Check the address on ' + name(t.blockchain),
  )
}
async function quote(req) {
  const { quote: q, quoteRequest: r } = await api('quote', req)
  check(
    Object.keys(req).every((k) =>
      k === 'deadline'
        ? Date.parse(req[k]) === Date.parse(r[k])
        : r[k] === req[k],
    ) &&
      !r.appFees?.length &&
      q.amountIn === req.amount &&
      BigInt(q.minAmountOut) > 0n &&
      BigInt(q.amountOut) >= BigInt(q.minAmountOut),
  )
  return q
}
export function mount({
  $,
  show,
  modal,
  line,
  button,
  draft,
  quoted,
  displayRoute,
  getTolerance,
  account,
  balance,
  wallet,
  refresh,
  preview,
  gas,
  note,
  busy,
  autoQuote,
  cancelQuote,
  onArrive,
  newDeposit,
  startFrom,
  takeBack,
  unlockOrder,
  dropKeys,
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
}) {
  const eth = {
    assetId: 'nep141:eth.omft.near',
    symbol: 'ETH',
    blockchain: 'eth',
    decimals: 18,
  }
  const native = (t) => t.assetId === eth.assetId
  let pair = [eth, eth],
    list,
    version = 0,
    loading
  const originalStart = $('start').onclick,
    originalPrice = $('quote').onclick
  const feedback = note
  const finalAddress = () => $('recipient').value.trim()
  const refundAddress = () =>
    evm.has(pair[0].blockchain) ? account() : account()?.toLowerCase()
  const onward = () =>
    native(pair[1])
      ? undefined
      : {
          assetId: pair[1].assetId,
          chain: pair[1].blockchain,
          network: name(pair[1].blockchain),
          recipient: finalAddress(),
          symbol: pair[1].symbol,
        }
  const networks = (a, b) => [
    ...(!native(a) ? [a.blockchain] : []),
    'eth',
    'oct',
    'eth',
    ...(!native(b) ? [b.blockchain] : []),
  ]
  function render() {
    const [a, b] = pair
    $('map').replaceChildren(flow(networks(a, b)))
    pair.forEach((t, i) => {
      const title = el('span', t.symbol)
      $(i ? 'to' : 'from').replaceChildren(
        icon(t.blockchain, t.symbol),
        title,
        el('i', '', 'down'),
      )
      $(i ? 'to' : 'from').setAttribute(
        'aria-label',
        (i ? 'Receive ' : 'Pay ') +
          t.symbol +
          ' on ' +
          name(t.blockchain) +
          '. Choose token and network',
      )
    })
    $('recipient').placeholder = 'Address on ' + name(b.blockchain)
    document.querySelector('[for=recipient]').textContent =
      'Recipient · ' + name(b.blockchain)
    $('info').hidden = native(a) && native(b)
    // Say what the user will do, not how the legs are named.
    $('info').textContent = [
      !native(a) &&
        'First, ' + a.symbol + ' becomes ETH in a temporary wallet.',
      !native(b) &&
        'NEAR Intents delivers ' +
          label(b) +
          '. A returned payout can be retried from a temporary Ethereum wallet. Keep your swap record.',
      !evm.has(a.blockchain) &&
        'If the initial deposit is refunded, claim it on NEAR Intents with your connected Ethereum wallet.',
      '1Click sees the addresses of its own part.',
    ]
      .filter(Boolean)
      .join(' ')
    money()
    paintBalances()
  }
  let ingress, tracked
  function resetPlan() {
    tracked = null
    draft(
      ingress ||
        (!native(pair[0])
          ? { symbol: pair[0].symbol, network: name(pair[0].blockchain) }
          : null),
      onward(),
    )
  }
  function jobModel(job) {
    let exit = job.onward
    if (job.v === 3 && exit) {
      const status =
        job.recovered || (job.paid && !job.forwarded && !job.marketExit)
          ? 'SKIPPED'
          : localStorage.getItem(
              'veil.status.' + (job.retry?.order || job.order).id,
            )
      return {
        job,
        entry: job.ingress,
        exit: { ...exit, created: true, status, automatic: true },
      }
    }
    if (exit) {
      if (!exit.chain) {
        const token = list?.find((t) => t.assetId === exit.assetId)
        if (token)
          exit = {
            ...exit,
            chain: token.blockchain,
            network: name(token.blockchain),
          }
      }
      const id = localStorage.getItem('veil.exit.' + job.id)
      if (id)
        exit = {
          ...exit,
          created: true,
          status: localStorage.getItem('veil.status.' + id),
        }
    }
    return { job, entry: job.ingress, exit }
  }
  function clear() {
    resetPlan()
    version++
    shown = null
    refresh()
    render()
    autoQuote()
  }
  function change(p) {
    ingress = undefined

    if (p[0].assetId !== pair[0].assetId) {
      $('amount').value = ''
    }
    if (p[1].assetId !== pair[1].assetId) {
      $('recipient').value = ''
    }
    pair = p
    clear()
  }
  // Dollar values next to both amounts, from the 1Click price list.
  const usd = (n) =>
    '≈ $' +
    n.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  const typed = () => {
    const s = $('amount').value.trim().replace(',', '.')
    return /^\d+(\.\d*)?$/.test(s) ? Number(s) : 0
  }
  let shown = null
  function money(out) {
    if (out !== undefined) shown = out
    const [a, b] = pair
    const paid = typed() * (Number(a.price) || 0),
      got = (shown || 0) * (Number(b.price) || 0)
    $('usd').textContent = paid ? usd(paid) : name(a.blockchain)
    $('usdOut').textContent = got ? usd(got) : name(b.blockchain)
  }
  let cache, observeAccount, updatePicker
  // One in-memory snapshot per connected account, shared by both pickers.
  function preloadBalances() {
    const owner = account()
    if (cache?.owner !== owner) {
      cache?.controller.abort()
      cache = null
    }
    if (
      !owner ||
      !wallet() ||
      cache?.pending ||
      (cache && Date.now() - cache.time < 30000)
    )
      return
    const snapshot = {
      owner,
      controller: new AbortController(),
      pending: true,
      values: cache?.values || new Map(),
    }
    cache = snapshot
    const valid = () => cache === snapshot && account() === owner
    const apply = (values) => {
      if (!valid() || !values.size) return
      for (const [id, n] of values) snapshot.values.set(id, n)
      paintBalances(false)
      updatePicker?.()
    }
    load()
      .then(async (tokens) => {
        if (!valid()) return
        // Let fast wallet replies avoid unnecessary public RPC requests.
        const seen = new Set()
        const local = walletBalances(tokens, owner, wallet(), (values) => {
          for (const key of values.keys()) seen.add(key)
          apply(values)
        })
        await Promise.race([
          local,
          new Promise((resolve) => setTimeout(resolve, 500)),
        ])
        if (!valid()) return
        const missing = tokens.filter((t) => !native(t) && !seen.has(t.assetId))
        const remote = externalBalances(
          missing,
          owner,
          snapshot.controller.signal,
          (values) => {
            for (const id of seen) values.delete(id)
            apply(values)
          },
        )
        await Promise.all([local, remote])
      })
      .then(() => {
        snapshot.pending = false
        snapshot.time = Date.now()
      })
      .catch(() => {
        if (valid()) cache = null
      })
  }
  const held = (t) => {
    if (!account()) return null
    if (native(t)) return balance()
    if (cache?.owner === account() && cache.values.has(t.assetId))
      return cache.values.get(t.assetId)
    return null
  }
  function paintBalances(fetch = true) {
    const [a, b] = pair
    const text = (t) => {
      const n = held(t)
      if (n === null || n === undefined) return ''
      return 'Balance: ' + displayBalance(n, t).short + ' ' + t.symbol
    }
    $('balance').textContent = text(a) || (account() ? '' : 'Balance')
    $('mode').textContent = text(b)
    for (const [id, t] of [
      ['balance', a],
      ['mode', b],
    ]) {
      const n = held(t)
      $(id).title = n ? formatUnits(n, t.decimals) + ' ' + t.symbol : ''
    }
    $('parts').hidden = !!account() && !held(a)
    if (fetch) preloadBalances()
  }
  const spendable = () => {
    const n = held(pair[0])
    return n
      ? {
          n,
          assetId: pair[0].assetId,
          decimals: pair[0].decimals,
          native: native(pair[0]),
          network:
            !pair[0].contractAddress && chainId(pair[0].blockchain)
              ? pair[0].blockchain
              : null,
        }
      : null
  }
  // A live estimate for any pair, before addresses are entered. The outer legs
  // use list prices; the exact 1Click quote comes with the swap.
  async function guess() {
    const [a, b] = pair,
      v = version,
      amount = typed()
    // An exact quote may already be under way.
    if (!amount || $('start').disabled) return
    try {
      busy(true)
      await load()
      check(eth.price && (native(a) || a.price) && (native(b) || b.price))
      const wei = native(a)
        ? parseUnits($('amount').value.trim().replace(',', '.'), 18)
        : BigInt(Math.floor(((amount * a.price) / eth.price) * 0.995 * 1e9)) *
          10n ** 9n
      const middle = await preview(wei)
      if (v !== version) return
      const ethOut = Number(formatUnits(middle.out, 18))
      const out = native(b) ? ethOut : ((ethOut * eth.price) / b.price) * 0.995
      $('out').textContent = String(Number(out.toPrecision(6)))
      $('out').classList.add('ready')
      money(out)
      quoted(true)
      const paid = amount * (native(a) ? eth.price : a.price),
        got = out * (native(b) ? eth.price : b.price),
        paidEth = paid / eth.price,
        fee = Number(formatUnits(middle.fee, 18)),
        loss = 100 - (got / paid) * 100
      showCosts({
        from: a,
        to: b,
        out,
        paid,
        got,
        paidEth,
        fee,
        lp: Number(formatUnits(middle.lp || 0n, 18)),
        impact: middle.impact,
        poolFee: middle.poolFee,
        loss,
        swapIn: loss - (fee / paidEth) * 100 - middle.impact - middle.poolFee,
      })
      if (middle.enabled)
        feedback(costly((fee / paidEth) * 100, middle.impact), 'warn')
      else feedback('Preview mode. This server does not accept funds.')
    } catch (err) {
      if (v === version)
        feedback(
          err instanceof TypeError
            ? 'No connection to the price service.'
            : err.message,
          'warn',
        )
    } finally {
      if (v === version) busy(false)
    }
  }
  async function load() {
    if (!list) {
      loading ??= api('tokens').finally(() => (loading = null))
      const ts = await loading
      eth.price = ts.find(native)?.price
      list = [
        eth,
        ...ts.filter(
          (t) =>
            !native(t) &&
            !/deprecated/i.test(t.symbol) &&
            Number.isInteger(t.decimals) &&
            t.decimals >= 0 &&
            t.decimals <= 80,
        ),
      ]
    }
    return list
  }
  modal.addEventListener('close', () => {
    if (!modal.open) observeAccount?.()
  })
  async function pick(i) {
    observeAccount?.()
    show(
      i ? 'Select output token' : 'Select input token',
      `
      <div id="market">
        <aside id="netPanel">
          <input type="search" id="networkSearch" aria-label="Search networks" placeholder="Search networks" autocomplete="off">
          <div id="chains" aria-label="Networks"></div>
        </aside>
        <div id="assetPanel">
          <button id="chooseChain" aria-expanded="false"></button>
          <div id="quick"></div>
          <div id="tokens" aria-label="Tokens">${'<div class="ghost"></div>'.repeat(6)}</div>
          <div id="portfolio"></div>
        </div>
      </div>`,
    )
    const find = el('input')
    find.type = 'search'
    find.id = 'find'
    find.placeholder = 'Token name or address'
    find.autocomplete = 'off'
    find.setAttribute('aria-label', 'Search tokens')
    $('close').before(find)
    const grid = $('chains'),
      rows = $('tokens'),
      networkSearch = $('networkSearch'),
      quick = $('quick'),
      choose = $('chooseChain'),
      portfolio = $('portfolio'),
      market = $('market')
    if (matchMedia('(min-width:701px)').matches) find.focus()
    let net = ''
    const active = () => grid.isConnected && modal.open
    const priority = [
      'base',
      'sol',
      'arb',
      'eth',
      'btc',
      'xrp',
      'op',
      'bsc',
      'pol',
      'near',
      'tron',
      'ton',
      'avax',
      'sui',
      'gnosis',
    ]
    const popular = [
      'ETH',
      'USDC',
      'USDT',
      'WETH',
      'WBTC',
      'BTC',
      'SOL',
      'BNB',
      'wNEAR',
      'cbBTC',
      'DAI',
      'USDe',
      'USDT0',
      'wBTC',
    ]
    let tokens
    try {
      tokens = await load()
    } catch {
      tokens = [eth]
      grid.before(el('small', '1Click is offline. Only ETH is available.'))
    }
    if (!active()) return
    const nets = [...new Set(tokens.map((t) => t.blockchain))].sort(
      (a, b) =>
        (priority.includes(a) ? priority.indexOf(a) : 99) -
          (priority.includes(b) ? priority.indexOf(b) : 99) ||
        name(a).localeCompare(name(b)),
    )
    const networkLabel = (c) => (c ? name(c) : 'All networks')
    function panel(open) {
      market.classList.toggle('showChains', open)
      choose.setAttribute('aria-expanded', String(open))
      if (open) networkSearch.focus()
    }
    choose.onclick = () => panel(true)
    function chains() {
      const query = networkSearch.value.trim().toLowerCase()
      const entries = ['', ...nets].filter(
        (c) => !c || [c, name(c)].join(' ').toLowerCase().includes(query),
      )
      grid.replaceChildren(
        ...entries.map((c) => {
          const item = el('button', '', 'tile')
          item.dataset.chain = c
          item.append(
            c ? icon(c) : el('b', '⊞', 'all'),
            el('span', networkLabel(c)),
          )
          if (c === net) item.classList.add('chosen')
          item.setAttribute('aria-pressed', String(c === net))
          item.onclick = () => {
            net = c
            find.value = ''
            networkSearch.value = ''
            panel(false)
            chains()
            chips()
            filter()
          }
          return item
        }),
      )
      if (query && entries.length === 1)
        grid.append(el('p', 'No network found'))
    }
    function chips() {
      choose.replaceChildren(
        net ? icon(net) : el('b', '⊞', 'all'),
        el('span', networkLabel(net)),
        el('i', '', 'down'),
      )
      find.placeholder = 'Token or address'
      const available = tokens.filter((t) => !net || net === t.blockchain)
      const shortcuts = popular
        .map((s) => available.find((t) => t.symbol === s))
        .filter(Boolean)
        .slice(0, 5)
      quick.replaceChildren(
        ...shortcuts.map((t) => {
          const b = el('button')
          b.dataset.symbol = t.symbol
          b.append(icon(t.blockchain, t.symbol), el('span', t.symbol))
          b.onclick = () => {
            find.value = find.value === t.symbol ? '' : t.symbol
            filter()
          }
          return b
        }),
      )
      quick.hidden = !quick.children.length
    }
    function filter(reset = true) {
      const query = find.value.toLowerCase().trim()
      for (const b of quick.children)
        b.classList.toggle('chosen', b.dataset.symbol.toLowerCase() === query)
      const words = query.split(/\s+/)
      const available = tokens.filter(
        (t) =>
          (!net || net === t.blockchain) &&
          words.every((w) =>
            [label(t), tokenName(t), t.contractAddress, t.assetId]
              .join(' ')
              .toLowerCase()
              .includes(w),
          ),
      )
      const rank = (t) =>
        (t.symbol.toLowerCase() === query ? -500 : 0) +
        (popular.includes(t.symbol) ? popular.indexOf(t.symbol) : 100) +
        nets.indexOf(t.blockchain) * 1.3
      const amounts = new Map()
      for (const t of available) {
        const n = held(t)
        if (n > 0n) amounts.set(t, displayBalance(n, t))
      }
      available.sort(
        (a, b) =>
          Number(amounts.has(b)) - Number(amounts.has(a)) ||
          (amounts.get(b)?.usd || 0) - (amounts.get(a)?.usd || 0) ||
          rank(a) - rank(b),
      )
      const children = []
      for (const t of available) {
        const value = amounts.get(t)
        const b = el('button'),
          title = el('span', t.symbol, 'tokenTitle')
        const id = t.contractAddress || t.assetId
        title.append(
          el(
            'small',
            (net ? tokenName(t) : name(t.blockchain)) +
              (t.contractAddress
                ? '  ' + id.slice(0, 6) + '…' + id.slice(-4)
                : ''),
          ),
        )
        b.title = id
        const badge = el('div', '', 'badge')
        badge.append(icon(t.blockchain, t.symbol), icon(t.blockchain))
        b.append(badge, title)
        if (t.assetId === pair[i].assetId) b.append(el('span', '✓', 'tick'))
        if (value) {
          const amount = el('span', value.short, 'owned')
          amount.title = value.exact + ' ' + t.symbol
          if (value.usd >= 0.01)
            amount.append(
              el(
                'small',
                '≈ $' +
                  value.usd.toLocaleString('en-US', {
                    maximumFractionDigits: 2,
                  }),
              ),
            )
          b.append(amount)
        }
        b.onclick = () => {
          const p = [...pair]
          p[i] = t
          change(p)
          modal.close()
        }
        children.push(b)
      }
      const top = reset ? 0 : rows.scrollTop
      rows.replaceChildren(
        ...(children.length ? children : [el('p', 'No tokens found')]),
      )
      rows.scrollTop = top
    }
    function balances() {
      portfolio.replaceChildren()
      if (!account()) {
        const connect = el('button', 'Connect wallet to see balances')
        connect.onclick = async () => {
          await $('wallet').onclick()
          if (active() && !account())
            connect.textContent = 'Select Ethereum in your wallet and try again'
        }
        portfolio.append(connect)
      }
      preloadBalances()
      filter(false)
    }
    let frame
    updatePicker = () => {
      if (frame || !active()) return
      frame = requestAnimationFrame(() => {
        frame = null
        if (active()) filter(false)
      })
    }
    const observer = new MutationObserver(() => {
      if (active()) balances()
    })
    observer.observe($('wallet'), { childList: true, subtree: true })
    observeAccount = () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
      updatePicker = null
      find.remove()
    }
    find.oninput = () => {
      panel(false)
      filter()
    }
    networkSearch.oninput = () => {
      chains()
      grid.scrollTop = 0
    }
    chains()
    chips()
    balances()
  }
  $('from').onclick = () => pick(0)
  $('to').onclick = () => pick(1)
  $('amount').oninput = clear
  function request(a, b, x, recipient, refundTo) {
    address(recipient, b)
    address(refundTo, evm.has(a.blockchain) ? a : eth)
    check(x > 0n, 'Not enough ETH after the gas reserve.')
    return {
      dry: true,
      swapType: 'EXACT_INPUT',
      slippageTolerance: getTolerance(),
      originAsset: a.assetId,
      destinationAsset: b.assetId,
      amount: String(x),
      depositType: 'ORIGIN_CHAIN',
      recipientType: 'DESTINATION_CHAIN',
      refundType: evm.has(a.blockchain) ? 'ORIGIN_CHAIN' : 'INTENTS',
      recipient,
      refundTo,
      deadline: new Date(Date.now() + 7200000).toISOString(),
    }
  }
  const flexible = (b, amount, to, refund) => ({
    ...request(eth, b, amount, to, refund),
    swapType: 'FLEX_INPUT',
    depositMode: 'SIMPLE',
  })
  async function prepareExit(j, amount, supported) {
    if (!j.onward || !j.onward.automatic) return
    check(supported, 'Automatic payouts are unavailable. Try again later.')
    const b = (await load()).find((t) => t.assetId === j.onward.assetId)
    check(b && !native(b), 'Check the destination asset.')
    const req = {
      ...flexible(b, amount, j.onward.recipient, j.dest),
      dry: false,
      slippageTolerance: j.onward.tolerance,
    }
    const q = await quote(req)
    address(q.depositAddress, eth)
    check(
      q.depositMemo == null &&
        q.depositAddress.toLowerCase() !== j.dest.toLowerCase() &&
        BigInt(q.minAmountIn || 0) > 0n &&
        BigInt(q.minAmountIn) <= amount &&
        (j.marketExit || BigInt(q.minAmountOut) >= BigInt(j.onward.minimum)),
      'The payout quote changed. Review the route before continuing.',
    )
    // Leave room for Ethereum confirmations before the provider's deadline.
    const expiry = Math.min(
      Date.parse(req.deadline),
      Date.parse(q.deadline),
      q.timeWhenInactive ? Date.parse(q.timeWhenInactive) : Infinity,
    )
    const until = Math.floor(expiry / 1000) - 600
    check(
      until > Date.now() / 1000 + 1800,
      'The NEAR Intents deposit window is too short.',
    )
    j.v = 3
    j.intent = { address: q.depositAddress, min: String(q.minAmountIn), until }
    j.order = {
      id: crypto.randomUUID(),
      a: eth,
      b,
      req,
      q,
      created: Date.now(),
      plan: { stage: 'out', sourceId: j.id },
      automatic: true,
      sent: true,
    }
  }
  // Keep the reviewed estimate for one click. The payable 1Click order still
  // gets its own fresh quote and expiry checks inside place().
  let review
  function discardReview() {
    if (!review) return
    clearTimeout(review.timer)
    review = null
    $('start').textContent = 'Swap'
  }
  $('recipient').addEventListener('input', discardReview)
  async function run(start) {
    if (start) cancelQuote()
    const confirmed = start && review && Date.now() < review.until && review.valid()
      ? review.proceed
      : null
    discardReview()
    let needsApproval = false
    const [a, b] = pair
    if (native(a) && native(b)) return start ? originalStart() : originalPrice()
    const v = ++version,
      amount = $('amount').value.trim().replace(',', '.')
    try {
      if (confirmed) {
        busy(true)
        return await confirmed()
      }
      check(
        /^\d+(\.\d+)?$/.test(amount) &&
          (amount.split('.')[1]?.length || 0) <= a.decimals &&
          parseUnits(amount, a.decimals) > 0n,
        'Check the ' + a.symbol + ' amount',
      )
      const dest = $('recipient').value.trim(),
        final = onward()
      address(dest, b)
      if (!native(a) && !account()) await $('wallet').onclick()
      if (!native(a)) check(account(), 'Connect your Ethereum wallet first.')
      check(
        dest.toLowerCase() !== account()?.toLowerCase(),
        'Use a different Ethereum address for the Octra payout.',
      )
      const source = account(),
        x = parseUnits(amount, a.decimals)
      const req = native(a) ? null : request(a, eth, x, source, refundAddress())
      feedback('Checking each part of the route…')
      busy(true)
      await load()
      const first = req ? await quote(req) : null
      const reserve = await gas()
      const amountETH = first ? BigInt(first.minAmountOut) - reserve : x
      check(amountETH > 0n, 'The amount does not cover Ethereum gas.')
      const middle = await preview(amountETH)
      const last = final
        ? await quote(
            flexible(b, middle.out, final.recipient, '0x' + 'ab'.repeat(20)),
          )
        : null
      if (final) {
        check(
          middle.intentPayout && BigInt(last.minAmountIn || 0) > 0n,
          'Automatic payout is unavailable for this route.',
        )
        Object.assign(final, {
          automatic: true,
          tolerance: getTolerance(),
          market: true,
        })
      }
      if (
        v !== version ||
        modal.open ||
        source !== account() ||
        dest !== $('recipient').value.trim()
      )
        return
      $('out').textContent = String(
        Number(
          Number(
            formatUnits(BigInt(last?.amountOut ?? middle.out), b.decimals),
          ).toPrecision(6),
        ),
      )
      $('out').classList.add('ready')
      money(
        Number(formatUnits(BigInt(last?.amountOut ?? middle.out), b.decimals)),
      )
      quoted(true)
      feedback(
        'Through Octra · ' +
          units(amountETH, eth) +
          '. The payout rate will change before it is paid.',
      )
      if (!middle.enabled)
        return feedback(
          'Estimate only. The Octra service is not connected, so you cannot pay yet.',
        )
      const out = Number(
        formatUnits(BigInt(last?.amountOut ?? middle.out), b.decimals),
      )
      const paid = Number(amount) * (native(a) ? eth.price : a.price)
      const got = out * (native(b) ? eth.price : b.price)
      check(
        paid > 0 && got > 0 && eth.price > 0,
        'Price data unavailable. Refresh the quote before signing.',
      )
      const fee = Number(formatUnits(middle.fee, 18)),
        paidEth = paid / eth.price,
        loss = 100 - (100 * got) / paid
      showCosts({
        from: a,
        to: b,
        out,
        paid,
        got,
        paidEth,
        fee,
        lp: Number(formatUnits(middle.lp || 0n, 18)),
        impact: middle.impact,
        poolFee: middle.poolFee,
        loss,
        swapIn: loss - (100 * fee) / paidEth - middle.impact - middle.poolFee,
      })
      if (!start) return
      const proceed = () =>
        first
          ? place(a, eth, req, first, {
              stage: 'in',
              market: true,
              dest,
              final,
              reserve: String(reserve),
              expected: String(middle.out),
              origin: a.blockchain,
            })
          : originalStart(final)
      if (!agree()) {
        needsApproval = true
        const tolerance = getTolerance()
        review = {
          until: Date.now() + 30000,
          timer: setTimeout(discardReview, 30000),
          valid: () =>
            v === version && !modal.open &&
            pair[0] === a && pair[1] === b &&
            source === account() && dest === finalAddress() &&
            tolerance === getTolerance() &&
            amount === $('amount').value.trim().replace(',', '.'),
          proceed,
        }
        return
      }
      return await proceed()
    } catch (err) {
      if (v !== version) return
      feedback(
        err.code === 4001
          ? 'You rejected the payment. Nothing was sent.'
          : err.message,
        'warn',
      )
    } finally {
      if (v === version) {
        busy(false)
        if (!needsApproval) $('start').textContent = 'Swap'
      }
    }
  }
  $('quote').onclick = () => {
    discardReview()
    return pair.every(native) ? originalPrice() : guess()
  }
  $('start').onclick = () => run(true)
  async function resume(job) {
    const { dest, final, amountETH } = job.plan
    const saved = JSON.parse(localStorage.getItem(prefix + job.id))
    localStorage.setItem(
      prefix + job.id,
      JSON.stringify({ ...saved, continued: true }),
    )
    if (!account()) await $('wallet').onclick()
    check(
      account()?.toLowerCase() === job.req.recipient.toLowerCase(),
      'Select the Ethereum wallet that received the deposit.',
    )
    const b = final
      ? (await load()).find((t) => t.assetId === final.assetId)
      : eth
    check(b, 'The output token is unavailable right now.')
    change([eth, b])
    ingress = {
      symbol: job.a.symbol,
      network: name(job.a.blockchain),
      created: true,
      status: 'SUCCESS',
    }
    $('amount').value = formatUnits(BigInt(amountETH), 18)
    $('recipient').value = dest
    if (final) $('recipient').value = final.recipient
    clear()
    modal.close()
    await $('start').onclick()
  }
  const follow = (j, changed) => followPayout(j, changed, api, localStorage)
  function exit(j) {
    if (j.v === 3) {
      if (j.marketExit && j.exitError && !j.forwarded) return
      if (j.marketExit && !j.forwarded)
        return line(
          'Preparing the final transfer automatically. Keep this tab open.',
          'hint',
        )
      if (!j.forwarded)
        return line(
          'The NEAR Intents deposit could not be made. ETH was sent to ' +
            j.dest +
            ' instead.',
          'hint',
        )
      return button(
        'View NEAR Intents',
        () => track(j.retry?.order || j.order),
        'primary',
      )
    }
    const prior = Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix))
      .map((k) => JSON.parse(localStorage[k]))
      .find((o) => o.plan?.sourceId === j.id)
    if (prior) return button('Open payout order', () => track(prior), 'primary')
    const destination = jobModel(j).exit.network
    line(
      'Select ' +
        short(j.dest) +
        ' in your wallet and confirm the final transfer on Ethereum. The recipient is ' +
        short(j.onward.recipient) +
        '.',
      'hint',
    )
    let warning
    button(
      'Continue to ' +
        j.onward.symbol +
        (destination ? ' on ' + destination : ''),
      async (e) => {
        const btn = e.currentTarget
        btn.disabled = true
        warning?.remove()
        try {
          const b = (await load()).find((t) => t.assetId === j.onward.assetId)
          check(b && !native(b), 'Check the output token')
          const req = request(
            eth,
            b,
            BigInt(j.paid) - (await gas()) / 6n,
            j.onward.recipient,
            j.dest,
          )
          await place(eth, b, req, await quote(req), {
            stage: 'out',
            sourceId: j.id,
          })
        } catch (err) {
          warning = line(
            err.code === 4001
              ? 'You rejected the payment. Nothing was sent.'
              : err.message,
            'warning',
          )
        } finally {
          btn.disabled = false
        }
      },
      'primary',
    )
  }
  // Create the order and pay it at once. The form has already shown the amounts,
  // and the wallet shows the payment, so there is no window in between.
  let paying = false
  const payable = (t, q) =>
    evm.has(t.blockchain) && q.depositMemo == null && !!wallet()
  async function place(a, b, req, shown, plan) {
    const provider = wallet()
    const byWallet = evm.has(a.blockchain) && !!provider
    if (byWallet) {
      const [from] = await provider.request({ method: 'eth_requestAccounts' })
      check(
        from?.toLowerCase() === req.refundTo.toLowerCase(),
        'Select ' + req.refundTo + ' in your wallet and try again.',
      )
    }
    const id = crypto.randomUUID()
    const inward = plan.stage === 'in'
    const owner = account()
    try {
      return await order()
    } catch (err) {
      if (inward && !localStorage.getItem(prefix + id)) {
        closeFloat()
        await dropKeys(id)
      }
      throw err
    }
    async function order() {
      // Both confirmations come first: the keys, then the payment.
      const recipient = inward ? await newDeposit(id) : req.recipient
      const live = {
          ...req,
          recipient,
          dry: false,
          deadline: new Date(Date.now() + 7200000).toISOString(),
        },
        q = await quote(live)
      check(
        typeof q.depositAddress === 'string' &&
          orderExpiry(live, q) > Date.now() + 60000,
        'The order could not be created. Try again.',
      )
      address(q.depositAddress, a)
      // Older orders did not authorize market execution.
      check(
        plan.market ||
          BigInt(q.amountOut) * 100n >= BigInt(shown.amountOut) * 99n,
        'The rate moved. Check the new amount and press Swap again.',
      )
      const { reserve, ...rest } = plan
      if (reserve !== undefined)
        check(
          BigInt(q.minAmountOut) > BigInt(reserve),
          'The amount does not cover Ethereum gas.',
        )
      const job = {
        plan: rest,
        a,
        b,
        q,
        req: live,
        id,
        owner,
        local: inward,
        host: location.host,
        created: Date.now(),
      }
      localStorage.setItem(prefix + job.id, JSON.stringify(job))
      if (payable(a, q)) {
        try {
          await pay(job)
        } catch (err) {
          // Without a sent mark the wallet never received a payment request.
          const saved = JSON.parse(localStorage.getItem(prefix + job.id))
          if (!saved?.sent) {
            localStorage.removeItem(prefix + job.id)
            throw err
          }
        }
      }
      track(job, true)
    }
  }
  async function pay(job) {
    const { a, q, req } = job
    const provider = wallet()
    const call = (method, params = []) => provider.request({ method, params })
    const record = (sent) =>
      localStorage.setItem(prefix + job.id, JSON.stringify({ ...job, sent }))
    paying = true
    try {
      $('start').textContent = job.local
        ? 'Confirm in wallet · 2 of 2'
        : 'Confirm in wallet'
      await switchTo(provider, a.blockchain)
      const [from] = await call('eth_accounts')
      check(
        from?.toLowerCase() === req.refundTo.toLowerCase(),
        'The account changed. Try again.',
      )
      const amount = BigInt(q.amountIn)
      let tx = {
        from,
        to: q.depositAddress,
        value: '0x' + amount.toString(16),
        chainId: chainId(a.blockchain),
      }
      if (a.contractAddress) {
        const have = decodeFunctionResult({
          abi: erc20Abi,
          functionName: 'balanceOf',
          data: await call('eth_call', [
            {
              to: a.contractAddress,
              data: encodeFunctionData({
                abi: erc20Abi,
                functionName: 'balanceOf',
                args: [from],
              }),
            },
            'latest',
          ]),
        })
        check(
          have >= amount,
          'Not enough ' + a.symbol + ' on ' + name(a.blockchain) + '.',
        )
        tx = {
          ...tx,
          to: a.contractAddress,
          value: '0x0',
          data: encodeFunctionData({
            abi: erc20Abi,
            functionName: 'transfer',
            args: [q.depositAddress, amount],
          }),
        }
      }
      check(
        !JSON.parse(localStorage.getItem(prefix + job.id))?.sent,
        'Check your payment history.',
      )
      check(
        orderExpiry(req, q) > Date.now() + 60000,
        'Order expired or closing soon. Request a fresh quote.',
      )
      record(true)
      let hash
      try {
        hash = await call('eth_sendTransaction', [tx])
      } catch (err) {
        if (err.code === 4001) record(undefined)
        throw err
      }
      record(hash || true)
      // Optional: tells 1Click where to look, so it reacts sooner.
      if (hash)
        api('deposit/submit', {
          txHash: hash,
          depositAddress: q.depositAddress,
        }).catch(() => {})
    } finally {
      paying = false
    }
  }
  const saveOrder = (id, patch) => {
    const o = JSON.parse(localStorage.getItem(prefix + id))
    if (o) localStorage.setItem(prefix + id, JSON.stringify({ ...o, ...patch }))
    return { ...o, ...patch }
  }
  function track(job, fresh = false, failed = '') {
    const { a, b, q, req } = job
    const direct = payable(a, q)
    const stage = job.plan?.stage
    show(
      units(q.amountIn, a) +
        ' → ' +
        (stage === 'in' ? short(job.plan.dest) : label(b)),
      '',
    )
    const source =
      stage === 'out'
        ? JSON.parse(localStorage.getItem('veil.v4.' + job.plan.sourceId))
        : null
    if (source) localStorage.setItem('veil.exit.' + source.id, job.id)
    if (fresh) tracked = job.id
    function state(status) {
      if (stage === 'in')
        return {
          quoted: true,
          entry: {
            symbol: a.symbol,
            network: name(a.blockchain),
            created: true,
            status,
          },
          exit: job.plan.final,
        }
      if (source)
        return {
          ...jobModel(source),
          exit: {
            symbol: b.symbol,
            network: name(b.blockchain),
            created: true,
            status,
          },
        }
    }
    const previous = state(localStorage.getItem('veil.status.' + job.id))
    const steps = previous ? stepDetails(previous, true) : null
    if (steps) {
      if (tracked === job.id) displayRoute(previous)
    }
    const box = el('div', '', 'working'),
      spin = el('i', '', 'spin'),
      words = el('div'),
      status = el('strong', 'Checking status…'),
      hint = el('small'),
      pay = el('div')
    words.append(status, hint)
    box.append(spin, words)
    const incoming = stage === 'in'
    const wave = sea(
      incoming
        ? {
            tone: 'run',
            big: '27 min',
            text: 'arrives around ' + hm(Date.now() + 27 * 60000),
          }
        : {
            tone: 'run',
            big: b.symbol,
            text: 'Delivery on ' + name(b.blockchain),
          },
    )
    const chains = incoming
      ? [
          a.blockchain,
          'eth',
          'oct',
          'eth',
          ...(job.plan.final?.chain ? [job.plan.final.chain] : []),
        ]
      : stage === 'out'
        ? [
            ...(source?.ingress?.chain ? [source.ingress.chain] : []),
            'eth',
            'oct',
            'eth',
            b.blockchain,
          ]
        : [a.blockchain, 'near', b.blockchain]
    const bar = (state) => {
      if (!box.isConnected) return
      const next = phaseBar(0, state, true)
      $('content').querySelector('.phases')?.replaceWith(next)
      next.querySelector('.now, .stop')?.append(box)
      modal.dataset.tone = state === 'stop' ? 'stop' : 'run'
      if (state === 'stop') {
        wave.sky.firstChild.textContent = 'Needs you'
        wave.sky.lastChild.textContent =
          'See below what happened and what to do.'
      }
      return next
    }
    if (incoming) {
      const first = phaseBar(0, 'now', true)
      first.querySelector('.now').append(box)
      wave.deep.append(first)
    } else into().append(box)
    into().append(pay)
    const expiry = orderExpiry(req, q)
    const refreshPath = intentBoard(job, steps, expiry, chains)
    const params = new URLSearchParams({ depositAddress: q.depositAddress })
    if (q.depositMemo != null) params.set('depositMemo', q.depositMemo)
    function offer() {
      const sent =
        job.automatic || JSON.parse(localStorage.getItem(prefix + job.id))?.sent
      if (sent) return pay.replaceChildren()
      if (pay.childElementCount) return
      pay.append(
        el(
          'p',
          'Send exactly ' +
            units(q.amountIn, a) +
            ' once, on ' +
            name(a.blockchain) +
            '. If you already sent it, wait for the confirmation.',
          'warning',
        ),
      )
      // The wallet pays these at once. An address is shown only as a fallback.
      if (direct) return
      for (const [key, val] of [
        ['address', q.depositAddress],
        ['required memo', q.depositMemo],
      ]) {
        if (val == null) continue
        const copy = el('button', 'Copy ' + key)
        copy.onclick = async () => {
          if (Date.now() >= expiry - 60000) return
          try {
            await navigator.clipboard.writeText(val)
            copy.textContent = 'Copied'
          } catch {
            copy.textContent = 'Copy it manually'
          }
        }
        pay.append(el('p', val, 'oct-address'), copy)
      }
    }
    const open = () => modal.open && status.isConnected
    // Keep following this session's own order with the window closed.
    const alive = () => (open() || tracked === job.id) &&
      (job.automatic || localStorage.getItem(prefix + job.id) !== null)
    const unpaid = () =>
      !job.automatic &&
      !JSON.parse(localStorage.getItem(prefix + job.id))?.sent &&
      ![
        'KNOWN_DEPOSIT_TX',
        'PROCESSING',
        'INCOMPLETE_DEPOSIT',
        'SUCCESS',
      ].includes(localStorage.getItem('veil.status.' + job.id))
    const stop = () => {
      if (tracked === job.id) tracked = null
      spin.hidden = true
    }
    modal.addEventListener(
      'close',
      () => {
        if (!open() && unpaid()) stop()
      },
      { once: true },
    )
    async function poll() {
      if (!alive()) return
      try {
        const data = await api('status?' + params),
          s = data.status
        if (!alive()) return
        check(
          Object.hasOwn(states, s) &&
            data.quoteResponse?.quote?.depositAddress === q.depositAddress,
        )
        const pending = s === 'PENDING_DEPOSIT',
          end =
            ['SUCCESS', 'FAILED', 'REFUNDED', 'EXPIRED'].includes(s) ||
            (pending && unpaid() && Date.now() >= expiry)
        refreshPath(
          incoming
            ? s === 'SUCCESS'
              ? 2
              : pending
                ? 0
                : 1
            : chains.length - (s === 'SUCCESS' ? 1 : 2),
          !incoming && s === 'SUCCESS',
        )
        if (!incoming && end) {
          wave.sky.firstChild.textContent = states[s]
          modal.dataset.tone = s === 'SUCCESS' ? 'done' : 'stop'
        }
        if (steps) {
          const value = pending && Date.now() >= expiry - 60000 ? 'EXPIRED' : s
          if (!job.automatic)
            localStorage.setItem('veil.status.' + job.id, value)
          const next = state(value)
          steps.update(next)
          if (tracked === job.id) displayRoute(next)
        }
        const paid =
          job.automatic ||
          JSON.parse(localStorage.getItem(prefix + job.id))?.sent
        status.textContent =
          pending && paid ? 'Payment sent, waiting for it to arrive' : states[s]
        if (pending && Date.now() >= expiry - 60000)
          status.textContent = 'The payment window is closing or has passed'
        if (pending && Date.now() < expiry - 60000) offer()
        else {
          pay.replaceChildren()
          if (s !== 'SUCCESS')
            status.textContent += '. Do not send funds again.'
        }
        if (stage === 'in' && tracked === job.id)
          setFloat({
            title: units(q.amountIn, a) + ' → ' + short(job.plan.dest),
            state: end && s !== 'SUCCESS' ? 'Needs you' : 'Swap to ETH',
            hint:
              end && s !== 'SUCCESS'
                ? 'Open Shade Swap to continue'
                : 'About 25 min left',
            step: 0,
            total: 5,
            tone: end && s !== 'SUCCESS' ? 'stop' : '',
          })
        spin.hidden = end
        hint.textContent = end
          ? ''
          : stage === 'in'
            ? 'The private part follows by itself. Keep this tab open.'
            : 'The order continues even if you close this tab.'
        if (s === 'SUCCESS' && job.local) {
          if (JSON.parse(localStorage.getItem(prefix + job.id))?.returned) {
            status.textContent = 'ETH returned to your wallet'
            return
          }
          return void hand(failed)
        }
        if (stage === 'in' && end && s !== 'SUCCESS') bar('stop')
        if (s === 'SUCCESS' && stage === 'in' && fresh && !continued) {
          continued = true
          status.textContent = 'ETH arrived. Confirm the private part'
          hint.textContent =
            'Two wallet windows: a free signature and the deposit.'
          onArrive()
          // A hidden tab cannot show the wallet window well. Wait for the user.
          await new Promise((done) => {
            const seen = () => {
              if (document.hidden) return
              document.removeEventListener('visibilitychange', seen)
              done()
            }
            document.addEventListener('visibilitychange', seen)
            seen()
          })
          await resume(job).catch((e) => feedback(e.message, 'warn'))
          return
        }
        if (s === 'SUCCESS' && stage === 'in' && open())
          button(
            'Continue through Octra',
            () => resume(job).catch((e) => line(e.message, 'warning')),
            'primary',
          )
        if (end) return stop()
      } catch {
        pay.replaceChildren()
        status.textContent =
          '1Click has not confirmed the status yet. Do not send funds, checking again.'
      }
      if (
        Date.now() > expiry + 86400000 ||
        (unpaid() && Date.now() >= expiry)
      ) {
        status.textContent = 'Check your payment in History. Do not send again.'
        return stop()
      }
      if (alive()) setTimeout(poll, 6000)
    }
    // The ETH is in the one-time wallet. Go on without asking, or, after a
    // problem, let the user choose.
    async function hand(problem, anyRate) {
      pay.replaceChildren()
      if (!problem) {
        spin.hidden = false
        box.hidden = false
        status.textContent = 'Starting the private part'
        hint.textContent = 'Nothing to confirm. Keep this tab open.'
        try {
          return await startFrom(job, anyRate)
        } catch (err) {
          problem = err.message
        }
      }
      if (!open()) {
        feedback(problem, 'warn')
        return
      }
      setFloat({
        title: units(q.amountIn, a) + ' → ' + short(job.plan.dest),
        state: 'Needs you',
        hint: 'Open Shade Swap to continue',
        step: 0,
        total: 5,
        tone: 'stop',
      })
      box.hidden = true
      bar('stop')
      const act = (text, cls, work) => {
        const b = el('button', text, cls)
        b.onclick = async () => {
          for (const x of pay.querySelectorAll('button')) x.disabled = true
          try {
            await work()
          } catch (err) {
            hand(
              err.code === 4001 ? 'You rejected the signature.' : err.message,
            )
          }
        }
        return b
      }
      const locked = /Unlock this swap/.test(problem)
      pay.append(
        el('p', problem, 'warning'),
        locked
          ? act('Unlock with wallet', 'primary', async () => {
              await unlockOrder(job)
              await hand('')
            })
          : act('Continue', 'primary', () => hand('', true)),
      )
      if (!locked)
        pay.append(
          act('Send ETH back to my wallet', '', async () => {
            const value = await takeBack(job)
            saveOrder(job.id, { returned: true, continued: true })
            pay.replaceChildren(
              el('p', value + ' ETH returned to ' + job.owner, 'hint'),
            )
          }),
        )
    }
    let continued = false
    poll()
  }
  render()
  resetPlan()
  const pricesReady = load()
    .then(() => money())
    .catch(() => {})
  return {
    prepareExit,
    nonEvm: () => !evm.has(pair[1].blockchain),
    async requote(j, amount) {
      const b = (await load()).find((t) => t.assetId === j.onward.assetId)
      check(b && !native(b), 'Destination unavailable.')
      const req = {
        ...request(eth, b, amount, j.onward.recipient, j.dest),
        dry: false,
        depositMode: 'SIMPLE',
      }
      const q = await quote(req)
      address(q.depositAddress, eth)
      const expiry = Math.min(
        Date.parse(req.deadline),
        Date.parse(q.deadline),
        q.timeWhenInactive ? Date.parse(q.timeWhenInactive) : Infinity,
      )
      check(
        q.depositMemo == null &&
          q.depositAddress.toLowerCase() !== j.dest.toLowerCase() &&
          expiry > Date.now() + 900000,
        'Check payout window.',
      )
      return {
        id: crypto.randomUUID(),
        a: eth,
        b,
        req,
        q,
        created: Date.now(),
        plan: { stage: 'out', sourceId: j.id },
        automatic: true,
        sent: true,
        expiry,
      }
    },
    followExit: follow,
    discardReview,
    ingress: () => ingress,
    direct: () => pair.every(native),
    paying: () => paying,
    arrived: (o) => ({
      symbol: o.a.symbol,
      network: name(o.a.blockchain),
      chain: o.a.blockchain,
      paid: units(o.q.amountIn, o.a),
      paidUsd:
        Number(formatUnits(BigInt(o.q.amountIn), o.a.decimals)) *
        Number(o.a.price),
      created: true,
      status: 'SUCCESS',
    }),
    handed: (id, done) => saveOrder(id, { continued: done }),
    clearHistory(j) {
      // Only remove the hidden ingress once it has become a completed route.
      // Standalone and legacy manual payouts have their own recovery records.
      const ids = new Set([j.order?.id, j.retry?.order?.id, j.previousExitId])
      if (j.deposit && j.step === 'done') {
        const inbound = JSON.parse(localStorage.getItem(prefix + j.id))
        if (inbound?.local && inbound.continued && !inbound.returned) {
          ids.add(j.id)
          localStorage.removeItem(prefix + j.id)
        }
      }
      localStorage.removeItem('veil.exit.' + j.id)
      for (const id of ids) {
        if (!id) continue
        for (const field of ['status', 'out', 'delivered', 'check'])
          localStorage.removeItem('veil.' + field + '.' + id)
      }
    },
    reopen(id, problem) {
      const o = JSON.parse(localStorage.getItem(prefix + id))
      // An expired quote needs no decision: get a new one, but not forever.
      const again =
        /expired|in time|terms changed/.test(problem) && (o.tries || 0) < 2
      track(
        saveOrder(id, { tries: (o.tries || 0) + 1 }),
        true,
        again ? '' : problem,
      )
    },
    // After a reload: pick up a paid order that has not reached Octra yet.
    follow() {
      const job = incomingOrder(localStorage)
      if (job) track(job, true)
    },
    money,
    pricesReady,
    ethPrice: () => Number(eth.price) || 0,
    balances: paintBalances,
    spendable,
    guess,
    jobModel,
    resetPlan,
    pick,
    clear,
    onward,
    exit,
    history() {
      let n = 0
      for (const key of Object.keys(localStorage)
        .filter((k) => k.startsWith(prefix))
        .reverse()) {
        try {
          const j = JSON.parse(localStorage.getItem(key))
          // Shown once, as the swap it became.
          if (j.local && j.continued && !j.returned) continue
          if (!n) $('content').append(el('h3', 'Through NEAR Intents', 'day'))
          button(
            units(j.q.amountIn, j.a) +
              ' → ' +
              label(j.b) +
              ' · ' +
              new Date(j.created).toLocaleString('en-GB'),
            () => track(j),
          )
          n++
        } catch {}
      }
      return n
    },
  }
}

const watching = new Set()
export async function followPayout(
  j,
  changed,
  api,
  localStorage,
  delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
) {
  const order = j.retry?.order || j.order
  if (!j.forwarded || !order || watching.has(order.id)) return
  const key = 'veil.status.' + order.id
  const stopped = () => {
    if (Date.now() <= Date.parse(order.req.deadline) + 86400000) return false
    localStorage.setItem('veil.check.' + order.id, '1')
    changed('CHECK_STATUS')
    return true
  }
  watching.add(order.id)
  try {
    const depositAddress = order.q.depositAddress
    if (j.hashes.settle && !localStorage.getItem(key))
      api('deposit/submit', {
        txHash: j.retry?.hash || j.hashes.settle,
        depositAddress,
      }).catch(() => {})
    while (localStorage.getItem('veil.v4.' + j.id)) {
      let data
      try {
        data = await api('status?' + new URLSearchParams({ depositAddress }))
        check(
          data.quoteResponse?.quote?.depositAddress === depositAddress &&
            data.quoteResponse?.quoteRequest?.recipient ===
              order.req.recipient &&
            data.quoteResponse.quoteRequest.destinationAsset ===
              order.req.destinationAsset &&
            Object.hasOwn(states, data.status),
        )
      } catch {
        if (!localStorage.getItem('veil.v4.' + j.id) || stopped()) break
        await delay(15000)
        continue
      }
      if (!localStorage.getItem('veil.v4.' + j.id)) break
      const status = data.status
      const terminal = ['SUCCESS', 'FAILED', 'REFUNDED'].includes(status)
      const out = data.swapDetails?.amountOut
      if (status === 'SUCCESS' && /^\d+$/.test(out))
        localStorage.setItem('veil.out.' + order.id, out)
      const resumed = localStorage.getItem('veil.check.' + order.id)
      localStorage.removeItem('veil.check.' + order.id)
      const previous = localStorage.getItem(key)
      if (status === 'SUCCESS' && previous !== status)
        localStorage.setItem('veil.delivered.' + order.id, String(Date.now()))
      localStorage.setItem(key, status)
      if (previous !== status || terminal || resumed) changed(status)
      if (terminal || stopped()) break
      await delay(10000)
    }
  } finally {
    watching.delete(order.id)
  }
}
