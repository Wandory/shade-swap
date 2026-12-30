import { marketSnapshot } from './market-snapshot.mjs'
import { lpSnapshot } from './lp-snapshot.mjs'
import { activity } from './activity.mjs'
import { rpcOrigins } from './holdings.js'
import { pilotAccounts } from './pilot.mjs'
import httpServer from 'node:http'
import { readFile } from 'node:fs/promises'
import { randomBytes, createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import {
  createPublicClient,
  http,
  keccak256,
  isAddress,
  zeroAddress,
  parseTransaction,
} from 'viem'
import { mainnet } from 'viem/chains'
import { privateKeyToAccount } from 'viem/accounts'
import initialize from './public/kernel.mjs'
import { estimate, market } from './engine.js'
import { check, eq, Notice } from './ethereum.js'
import {
  rpc,
  balance,
  validOct,
  octConfirmation,
  mint,
  budgets,
  fee,
  unpaused,
} from './octra.js'
import {
  entryPlan,
  received,
  payout,
  settleFor,
  feeFor,
  feeTerms,
  gasFee,
  liquidityFee,
  splitReserve,
  paid,
  proxy,
} from './route.js'

process.umask(0o077)
const env = process.env
const eth = createPublicClient({
  chain: mainnet,
  transport: http(env.ETH_RPC || 'https://ethereum-rpc.publicnode.com', {
    retryCount: 0,
  }),
  cacheTime: 0,
})
const pilot = env.VEIL_PRIVATE_PILOT === 'manual'
const root = '.veil-pilot'
const local = pilot ? pilotAccounts(root) : null
let ethKey = pilot ? local?.ethereum : env.SPONSOR_ETH_KEY
let octKey = pilot ? local?.octra : env.SPONSOR_OCT_SEED
let sponsor = ethKey ? privateKeyToAccount(ethKey) : null
// Fees are collected apart from the wallet that pays for payouts. The owner
// tops that wallet up in one sum, so no user payment leads to a payout.
const feeWallet = env.FEE_ADDRESS
const separate = () =>
  isAddress(feeWallet || '') &&
  !eq(feeWallet, zeroAddress) &&
  !eq(feeWallet, sponsor?.address)
if (!pilot && env.ENABLE_MAINNET === 'yes')
  check(separate(), 'Set FEE_ADDRESS to a wallet other than the relay')
const payee = () => (separate() ? feeWallet : sponsor?.address || null)
let enabled = Boolean(
  (pilot || env.ENABLE_MAINNET === 'yes') && sponsor && octKey,
)
const fingerprint = (x) => createHash('sha256').update(x).digest('hex')
const db = new DatabaseSync(
  pilot ? root + '/orders.sqlite' : env.VEIL_DB || 'veil.sqlite',
)
db.exec(
  'PRAGMA journal_mode=WAL;CREATE TABLE IF NOT EXISTS quotes(ticket TEXT PRIMARY KEY, body TEXT, bound TEXT UNIQUE);CREATE TABLE IF NOT EXISTS jobs(ticket TEXT,step TEXT,hash TEXT,wire TEXT, PRIMARY KEY(ticket,step))',
)
const get = (ticket, s) =>
  db
    .prepare('SELECT * FROM jobs WHERE ticket=? AND step=?')
    .get(fingerprint(ticket), s)
// A lost RPC response must not free a nonce or cause a new signature.
db.exec(
  'CREATE TABLE IF NOT EXISTS outbox(lane TEXT PRIMARY KEY, hash TEXT UNIQUE, attempted INTEGER)',
)
// Funds promised to orders that are not paid out yet.
db.exec(
  'CREATE TABLE IF NOT EXISTS promised(ticket TEXT PRIMARY KEY, eth TEXT, oct TEXT, at INTEGER)',
)
// Gas moves while a route is under way. The relay may add from its own balance,
// up to this many collected fees per order.
const GAS_CAP = 2n
export function purgeSettled(db, now) {
  db.exec('BEGIN IMMEDIATE')
  try {
    for (const table of ['attempts', 'jobs', 'quotes', 'settled_at']) {
      db.prepare(
        'DELETE FROM ' +
          table +
          ' WHERE ticket IN (SELECT ticket FROM settled_at WHERE at<? AND ticket NOT IN (SELECT ticket FROM promised))',
      ).run(now - 30 * 86400000)
    }
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
db.exec(
  'CREATE TABLE IF NOT EXISTS settled_at(ticket TEXT PRIMARY KEY, at INTEGER)',
)
const stats = activity(db)
// A reservation is a renewable capacity estimate, not the lifetime of a job.
export function activeReserves(store, now) {
  return store
    .prepare(
      `SELECT p.ticket,p.eth,p.oct FROM promised p
    JOIN quotes q ON q.ticket=p.ticket
    WHERE p.at > CASE WHEN q.bound IS NULL THEN ? ELSE ? END`,
    )
    .all(now - 900000, now - 86400000)
}
// Reserve the same ceiling enforced by the signer.
async function covered(extra) {
  const open = activeReserves(db, Date.now())
  let needEth = BigInt(extra?.eth || 0),
    needOct = BigInt(extra?.oct || 0)
  for (const o of open) {
    needEth += BigInt(o.eth)
    if (
      !db
        .prepare("SELECT 1 FROM jobs WHERE ticket=? AND step='fund'")
        .get(o.ticket)
    )
      needOct += BigInt(o.oct)
  }
  const [wei, oct] = await Promise.all([
    eth.getBalance({ address: sponsor.address }),
    balance(operator),
  ])
  check(
    wei >= needEth && oct.value >= needOct,
    pilot
      ? 'Top up your relay first. ETH: ' +
          sponsor.address +
          ' · OCT on Octra: ' +
          operator
      : 'The service balance is too low for a new swap. No funds were sent.',
  )
}
// Every signed version of an Ethereum step. All share one nonce, so at most one
// of them can ever be mined.
db.exec(
  'CREATE TABLE IF NOT EXISTS attempts(hash TEXT PRIMARY KEY, ticket TEXT, step TEXT, wire TEXT, at INTEGER)',
)
const note = (ticket, step, hash, wire) =>
  db
    .prepare('INSERT OR REPLACE INTO attempts VALUES(?,?,?,?,?)')
    .run(hash, fingerprint(ticket), step, wire, Date.now())
function versions(ticket, step, job) {
  const rows = db
    .prepare('SELECT * FROM attempts WHERE ticket=? AND step=? ORDER BY at')
    .all(fingerprint(ticket), step)
  if (!rows.some((r) => r.hash === job.hash))
    rows.unshift({ hash: job.hash, wire: job.wire, at: 0 })
  return rows
}
// Room for the base fee to triple. Only the current price is actually paid.
export function feesFor(price, gas, budget, old) {
  const cap = budget / gas
  const maxFeePerGas = cap < price * 3n ? cap : price * 3n
  const bump = (x) => (x * 5n) / 4n + 1n
  const minimum = old ? bump(old.maxFeePerGas ?? old.gasPrice) : 0n
  const tip = old ? bump(old.maxPriorityFeePerGas ?? old.gasPrice) : 0n
  const maxPriorityFeePerGas = tip > price / 10n ? tip : price / 10n + 1n
  const ceiling = minimum > maxFeePerGas ? minimum : maxFeePerGas
  check(
    ceiling <= cap && ceiling >= price + maxPriorityFeePerGas,
    'Ethereum gas went up. Wait for the gas price to drop.',
    { retry: true },
  )
  return { maxFeePerGas: ceiling, maxPriorityFeePerGas }
}
const receiptOf = (hash) =>
  eth.getTransactionReceipt({ hash }).catch((e) => {
    if (e.name === 'TransactionReceiptNotFoundError') return null
    throw e
  })
async function settled(ticket, step, job) {
  for (const v of versions(ticket, step, job)) {
    const receipt = await receiptOf(v.hash)
    if (receipt) return { hash: v.hash, receipt }
  }
  return null
}
export function replacementFees(price, old, budget, pendingNonce) {
  const over = (old.maxFeePerGas ?? old.gasPrice) * old.gas > budget
  if (over)
    check(
      pendingNonce <= (old.nonce ?? 0),
      'Waiting for the previous transaction to clear before applying the gas limit.',
      { retry: true },
    )
  return feesFor(price, old.gas, budget, over ? undefined : old)
}
// Nodes drop transactions that were priced too low. Send the last one again, or
// sign it again with the same nonce and a higher price.
async function revive(ticket, step, job, budget) {
  const last = versions(ticket, step, job).at(-1)
  const waiting = { hash: last.hash, confirmed: false }
  if (Date.now() - last.at < 45000) return waiting
  const old = parseTransaction(last.wire)
  const [used, price] = await Promise.all([
    eth.getTransactionCount({ address: sponsor.address, blockTag: 'latest' }),
    eth.getGasPrice(),
  ])
  // Already mined under one of the versions: the receipt is about to appear.
  if (used > (old.nonce ?? 0)) return waiting
  const oldMax = old.maxFeePerGas ?? old.gasPrice
  const send = async (wire) =>
    eth.sendRawTransaction({ serializedTransaction: wire }).catch((e) => {
      if (!/already known|known transaction/i.test(e.details || e.message))
        console.warn('resend', step, String(e.shortMessage).slice(0, 120))
    })
  // With only this nonce outstanding, pending may already include its debit.
  // Never credit it twice or count a pending incoming payment as available.
  const pendingNonce = await eth.getTransactionCount({
    address: sponsor.address,
    blockTag: 'pending',
  })
  const balance = await eth.getBalance({
    address: sponsor.address,
    blockTag:
      used === (old.nonce ?? 0) && pendingNonce <= used + 1
        ? 'latest'
        : 'pending',
  })
  if (
    oldMax * old.gas <= budget &&
    oldMax * old.gas <= balance &&
    oldMax >= (price * 12n) / 10n
  ) {
    note(ticket, step, last.hash, last.wire)
    await send(last.wire)
    return waiting
  }
  check(
    (price * 11n * old.gas) / 10n <= budget,
    'Ethereum gas went up. Wait for the gas price to drop.',
    { retry: true },
  )
  const fresh = replacementFees(price, old, budget, pendingNonce)
  check(
    fresh.maxFeePerGas * old.gas <= balance,
    'Waiting for the operator balance',
    { retry: true },
  )
  const wire = await sponsor.signTransaction({
    to: old.to,
    data: old.data,
    value: old.value ?? 0n,
    gas: old.gas,
    nonce: old.nonce ?? 0,
    chainId: 1,
    type: 'eip1559',
    ...fresh,
  })
  const hash = keccak256(wire)
  note(ticket, step, hash, wire)
  console.warn('repriced', step, hash)
  await send(wire)
  return { hash, confirmed: false }
}
const laneFor = (step) => (step === 'fund' ? 'fund' : 'eth')
function remember(ticket, step, hash, wire) {
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('INSERT INTO jobs VALUES(?,?,?,?)').run(
      fingerprint(ticket),
      step,
      hash,
      wire,
    )
    db.prepare('INSERT INTO outbox VALUES(?,?,?)').run(
      laneFor(step),
      hash,
      Date.now(),
    )
    note(ticket, step, hash, wire)
    db.exec('COMMIT')
  } catch (e) {
    db.exec('ROLLBACK')
    throw e
  }
}
function acknowledged(hash) {
  db.prepare('DELETE FROM outbox WHERE hash=?').run(hash)
}
async function broadcast({ step, hash, wire }) {
  if (step === 'fund') {
    db.prepare('UPDATE attempts SET at=? WHERE hash=?').run(Date.now(), hash)
    const sent = await rpc('octra_submit', [JSON.parse(wire)])
    check(sent?.tx_hash === hash, 'The Octra hash does not match')
  } else {
    check(keccak256(wire) === hash, 'The Ethereum transaction is damaged')
    const sent = await eth.sendRawTransaction({ serializedTransaction: wire })
    check(eq(sent, hash), 'The Ethereum hash does not match')
  }
  acknowledged(hash)
  return { hash, confirmed: false }
}
async function retryLost(job) {
  const now = Date.now()
  const retry = db
    .prepare('UPDATE outbox SET attempted=? WHERE hash=? AND attempted <= ?')
    .run(now, job.hash, now - 30000)
  if (retry.changes) return broadcast(job)
  if (job.step === 'fund') {
    const last = db
      .prepare('UPDATE attempts SET at=? WHERE hash=? AND at<=?')
      .run(now, job.hash, now - 30000)
    if (last.changes) return broadcast(job)
  }
  return { hash: job.hash, confirmed: false }
}
const kernel = enabled || pilot ? await initialize() : null
function sign(fields) {
  const r = JSON.parse(
    kernel.ccall(
      'execute',
      'string',
      ['string'],
      [JSON.stringify({ ...fields, seed: octKey })],
    ),
  )
  check(!r.error, 'Check the Octra operator key')
  return r
}
let operator = enabled ? sign({ op: 'identity' }).address : null
function activate() {
  check(pilot, 'This mode is unavailable')
  if (enabled) return
  const keys = pilotAccounts(root, true)
  octKey = keys.octra
  sponsor = privateKeyToAccount(keys.ethereum)
  operator = sign({ op: 'identity' }).address
  check(validOct(operator), 'Check the operator address')
  cached = null
  enabled = true
}
let cached, refreshing
async function getRate() {
  if (!refreshing)
    refreshing = refreshRate().finally(() => {
      refreshing = null
    })
  return refreshing
}
async function checked(name, task) {
  try {
    return await task
  } catch (e) {
    if (e instanceof Notice) throw e
    let cause = e
    while (cause.cause) cause = cause.cause
    const code = String(cause.code || '')
    throw new Notice(
      name +
        ' is unavailable. ' +
        (/^[A-Z_0-9-]{2,45}$/.test(code) ? code : 'Try again later.'),
    )
  }
}
async function refreshRate() {
  if (cached?.expires > Date.now()) return cached
  const [[a, standard], [gasPrice, n]] = await Promise.all([
    checked('Octra fee estimate', Promise.all([budgets(), fee('standard')])),
    checked(
      'Ethereum node',
      Promise.all([eth.getGasPrice(), eth.getChainId()]),
    ),
  ])
  const warning = await checked('Octra bridge status', unpaused())
    .then(() => '')
    .catch((e) => {
      if (enabled) throw e
      return e.message
    })
  check(n === 1, 'The service is on the wrong network')
  // Only purge confirmed, settled routes. Never expire a pending deposit by age alone.
  purgeSettled(db, Date.now())
  // Quotes renew every minute. A prepared one may already hold a deposit, so it
  // stays however late the user comes back.
  db.prepare(
    "DELETE FROM quotes WHERE bound IS NULL AND json_extract(body,'$.deadline') < ? AND ticket NOT IN (SELECT ticket FROM promised)",
  ).run(Math.floor(Date.now() / 1000) - 86400)
  const serviceFee = feeFor(gasPrice)
  if (enabled) {
    const code = await eth.getCode({ address: proxy })
    check(
      code &&
        keccak256(code) ===
          '0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989',
      'The CREATE2 proxy is unavailable',
    )
    check(validOct(operator), 'The Octra fee account is unavailable')
    const { funding, topupFee } = splitReserve(a, standard)
    await covered({
      eth: serviceFee * GAS_CAP,
      oct: BigInt(funding) + BigInt(topupFee),
    })
  }
  cached = {
    warning,
    fee: String(serviceFee),
    ...splitReserve(a, standard),
    expires: Date.now() + (warning ? 3000 : 15000),
  }
  return cached
}
const vault =
  env.ENABLE_LIQUIDITY_FEE === 'yes' ? env.LIQUIDITY_VAULT : undefined
if (env.ENABLE_LIQUIDITY_FEE === 'yes') {
  check(
    !pilot && enabled && separate() && isAddress(vault || ''),
    'Missing liquidity configuration',
  )
  const { verifyVault } = await import('./liquidity.mjs')
  await verifyVault(eth, vault, feeWallet)
}
async function quote(input) {
  check(!vault || input, 'Refresh the app to review the liquidity fee.')
  const { fee, reserve, funding, topupFee, warning } = await getRate().catch(
    async () => {
      await new Promise((r) => setTimeout(r, 500))
      return getRate()
    },
  )
  const ticket = '0x' + randomBytes(32).toString('hex')
  const q = {
    warning,
    ...feeTerms(input, fee, vault),
    reserve,
    funding,
    topupFee,
    deadline: Math.floor(Date.now() / 1000) + 240,
    payee: payee(),
    relay: sponsor?.address || null,
    enabled: Boolean(enabled),
    intentPayout: true,
    pilot,
  }
  if (enabled)
    db.prepare('INSERT INTO quotes(ticket,body) VALUES(?,?)').run(
      fingerprint(ticket),
      JSON.stringify(q),
    )
  return { ...q, ticket }
}
async function verifyOrder(j) {
  check(
    enabled && ['fund', 'mint', 'deploy', 'settle'].includes(j.step),
    'Execution is switched off',
  )
  check(/^0x[a-f0-9]{64}$/.test(j.ticket), 'The order ID is missing')
  const row = db
    .prepare('SELECT * FROM quotes WHERE ticket=?')
    .get(fingerprint(j.ticket))
  check(
    row && /^0x[0-9a-f]{64}$/i.test(j.entry) && /^0x[0-9a-f]{64}$/.test(j.salt),
    'Unknown route',
  )
  const q = JSON.parse(row.body)
  check(
    !q.vault || liquidityFee(j.input) === BigInt(q.liquidityFee),
    'Invalid liquidity amount',
  )
  for (const k of ['vault', 'fee', 'reserve', 'funding', 'payee', 'deadline'])
    check(j[k] === q[k], 'The order terms were changed')
  check(
    validOct(j.octA) &&
      validOct(j.octB) &&
      j.octA !== j.octB &&
      isAddress(j.source) &&
      isAddress(j.dest) &&
      !eq(j.dest, zeroAddress) &&
      ![j.octA, j.octB].includes(operator) &&
      BigInt(j.floor) > 0n,
    'Invalid route',
  )
  check(
    j.v === undefined || j.v === 2 || (j.v === 3 && q.intentPayout),
    'Unknown route',
  )
  const terms = [j.entry, j.octB, j.dest, j.salt, j.floor, j.reserve]
  if (j.v === 3) {
    const { address, min, until } = j.intent || {}
    check(
      isAddress(address) &&
        !eq(address, zeroAddress) &&
        !eq(address, j.dest) &&
        typeof min === 'string' &&
        /^[1-9][0-9]{0,29}$/.test(min) &&
        Number.isSafeInteger(until) &&
        until > 0,
      'Invalid payout order',
    )
    terms.push(address, min, until)
  }
  const bind = fingerprint(
    JSON.stringify(j.v ? [...terms, j.v, !!j.atMarket] : terms),
  )
  check(!j.v || eq(j.relay, sponsor.address), 'The order terms were changed')
  check(!row.bound || row.bound === bind, 'This order was already used')
  const [t, r, height] = await Promise.all([
    eth.getTransaction({ hash: j.entry }),
    eth.getTransactionReceipt({ hash: j.entry }),
    eth.getBlockNumber(),
  ])
  check(
    r.blockNumber + 1n <= height &&
      !t.to &&
      eq(t.from, j.source) &&
      t.value === BigInt(j.input) &&
      eq(t.input, entryPlan(j).data),
    'The deposit is not confirmed',
  )
  const raw = received(j, r)
  check(raw > BigInt(j.reserve), 'Not enough funds')
  j.net = String(raw - BigInt(j.reserve))
  j.target = payout(j).address
  if (!row.bound)
    check(
      db
        .prepare(
          'UPDATE quotes SET bound=? WHERE ticket=? AND (bound IS NULL OR bound=?)',
        )
        .run(bind, fingerprint(j.ticket), bind).changes === 1,
      'This order was already used',
    )
  db.prepare('UPDATE promised SET at=? WHERE ticket=?').run(
    Date.now(),
    fingerprint(j.ticket),
  )
  return q
}
// What this order may still spend on gas after its earlier steps.
async function budgetFor(j, step) {
  let left = gasFee(j) * GAS_CAP
  const steps = ['mint', 'deploy', 'settle']
  for (const past of steps.slice(0, steps.indexOf(step))) {
    const job = get(j.ticket, past)
    if (!job) continue
    const receipt = (await settled(j.ticket, past, job))?.receipt
    check(
      receipt?.status === 'success' &&
        receipt.gasUsed &&
        receipt.effectiveGasPrice,
      'Waiting for gas data',
      { retry: true },
    )
    left -= receipt.gasUsed * receipt.effectiveGasPrice
  }
  return left
}
// Below the agreed minimum the relay pays out at the price of the moment. The
// floor stays 2% under a fresh quote, so nobody can profit from moving the pool,
// and a price that has just collapsed is given a few minutes to prove itself.
async function payoutPlan(j, exit) {
  if (![2, 3].includes(j.v) || !j.atMarket) return exit.settle
  const amount = BigInt(j.net)
  const head = await eth.getBlockNumber({ cacheTime: 0 })
  const at = async (block) => (await market(eth, block)).quote(false, amount)
  const now = await at(head - 1n)
  if (now >= BigInt(j.floor)) return exit.settle
  const before = await at(head - 25n)
  check(
    now * 100n >= before * 90n,
    'The OCT price is moving fast. Waiting a few minutes.',
    { retry: true },
  )
  return settleFor(j, (now * 98n) / 100n)
}
async function relay(j, statusOnly = false) {
  const { topupFee } = await verifyOrder(j)
  const { ticket, step } = j
  const exit = payout(j)
  const old = get(ticket, step)
  if (statusOnly && !old) return null
  if (!old) {
    check(
      !db.prepare('SELECT hash FROM outbox WHERE lane=?').get(laneFor(step)),
      'The service is temporarily unavailable. A previous transaction is being checked.',
      { retry: true },
    )
    if (step === 'fund') {
      const [b, amount, runtime] = await Promise.all([
        balance(operator),
        fee('standard'),
        rpc('octra_runtimeVersion'),
      ])
      check(
        amount <= BigInt(topupFee),
        'The Octra fee went up. Wait for it to drop.',
      )
      check(
        b.value >= BigInt(j.funding) + amount && b.pending === b.nonce,
        'Waiting for the operator balance',
        { retry: true },
      )
      const { tx, hash } = sign({
        op: 'standard',
        raw: j.funding,
        to: j.octB,
        fee: String(amount),
        runtime,
        nonce: b.nonce + 1,
      })
      const wire = JSON.stringify(tx)
      remember(ticket, step, hash, wire)
      return broadcast({ step, hash, wire })
    }
    check(get(ticket, 'fund'), 'The fee top-up is not complete')
    const prev =
      step === 'settle' && get(ticket, 'deploy')
        ? 'deploy'
        : ['deploy', 'settle'].includes(step)
          ? 'mint'
          : null
    if (prev) {
      const before = get(ticket, prev)
      check(
        before &&
          (await settled(ticket, prev, before))?.receipt.status === 'success',
        'Waiting for the previous operation',
        { retry: true },
      )
    }
    let plan
    if (step === 'mint') {
      check(Number.isSafeInteger(j.epoch) && j.epoch > 0, 'Invalid epoch')
      plan = await mint(j)
    } else if (step === 'deploy') {
      const code = await eth.getCode({ address: exit.address })
      if (code) return { confirmed: true, exists: true }
      plan = exit.deploy
    } else plan = await payoutPlan(j, exit)
    const gas = await eth
      .estimateGas({ ...plan, account: sponsor.address })
      .catch((e) => {
        // UnknownHeader(): Octra has not posted this epoch to Ethereum yet.
        if (
          step === 'mint' &&
          e.walk?.((x) => JSON.stringify(x.data || '').includes('0xa2ad39b9'))
        )
          throw new Notice(
            'Waiting for Octra to confirm the transfer on Ethereum. This can take 15 minutes.',
            { retry: true },
          )
        // The only condition a payout can fail on is its own minimum.
        if (step === 'settle' && /revert/i.test(e.message))
          throw new Notice(
            'The OCT price is below your minimum right now. Waiting for it to recover.',
            { retry: true },
          )
        throw e
      })
    const price = await eth.getGasPrice()
    check(
      gas < 1100000n && price * gas <= gasFee(j) * GAS_CAP,
      'Ethereum gas went up. Try again later.',
      { retry: true },
    )
    const remaining = await budgetFor(j, step)
    const gasLimit = (gas * 12n) / 10n
    const fees = feesFor(price, gasLimit, remaining)
    check(
      gasLimit * fees.maxFeePerGas <=
        (await eth.getBalance({
          address: sponsor.address,
          blockTag: 'pending',
        })),
      'Ethereum gas went up. Wait for the gas price to drop.',
      { retry: true },
    )
    const nonce = await eth.getTransactionCount({
      address: sponsor.address,
      blockTag: 'pending',
    })
    const wire = await sponsor.signTransaction({
      ...plan,
      chainId: 1,
      type: 'eip1559',
      ...fees,
      gas: gasLimit,
      nonce,
    })
    const hash = keccak256(wire)
    remember(ticket, step, hash, wire)
    return broadcast({ step, hash, wire })
  }
  if (step === 'fund') {
    if (!(await octConfirmation(old.hash)))
      return statusOnly ? null : retryLost(old)
    acknowledged(old.hash)
    return { hash: old.hash, confirmed: true }
  }
  const done = await settled(ticket, step, old)
  if (!done) {
    if (statusOnly) return null
    const lost = db.prepare('SELECT 1 FROM outbox WHERE hash=?').get(old.hash)
    const budget = await budgetFor(j, step)
    if (lost) {
      const tx = parseTransaction(old.wire)
      if ((tx.maxFeePerGas ?? tx.gasPrice) * tx.gas <= budget)
        return retryLost(old)
    }
    return revive(ticket, step, old, budget)
  }
  const { hash, receipt: r } = done
  acknowledged(old.hash)
  check(
    r.status === 'success',
    'The operator transaction failed and needs a check.',
  )
  const payment = step === 'settle' ? paid(j, r) : null
  const confirmed = (await eth.getBlockNumber()) >= r.blockNumber + 1n
  if (confirmed && step === 'settle') {
    const id = fingerprint(ticket)
    try {
      stats.settle(
        id,
        payment,
        (j.deadline - 240) * 1000,
        Date.now(),
        gasFee(j),
      )
    } catch {
      console.warn('Activity update skipped')
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('INSERT OR IGNORE INTO settled_at VALUES(?,?)').run(
          id,
          Date.now(),
        )
        db.prepare('DELETE FROM promised WHERE ticket=?').run(id)
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    }
  }
  return { hash, confirmed }
}
const queues = { fund: Promise.resolve(), eth: Promise.resolve() }
const active = new Map()
function enqueue(request) {
  const id = fingerprint(JSON.stringify(request))
  if (active.has(id)) return active.get(id)
  check(
    active.size < 64,
    'The service is temporarily unavailable. Try again later.',
    { retry: true },
  )
  const lane = laneFor(request.step)
  async function dispatch() {
    if (
      typeof request.ticket === 'string' &&
      typeof request.step === 'string' &&
      get(request.ticket, request.step)
    ) {
      const status = await relay(request, true)
      if (status) return status
    }
    // A prior request may have progressed while queued. Recheck before writing.
    const action = queues[lane].then(() => relay(request))
    queues[lane] = action.catch(() => {})
    return action
  }
  const next = dispatch().finally(() => active.delete(id))
  active.set(id, next)
  return next
}
const types = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript',
  mjs: 'text/javascript',
  css: 'text/css',
  woff2: 'font/woff2',
  svg: 'image/svg+xml',
  png: 'image/png',
  wasm: 'application/wasm',
}
// How often one address may ask. A swap needs far less than this, and a script
// cannot use up the nodes' limits or hold the relay's funds. Only Caddy sets the
// header, and only it can reach this port.
const analyticsClient = createPublicClient({
  chain: mainnet,
  transport: http('https://ethereum-rpc.publicnode.com', {
    retryCount: 0,
    timeout: 4000,
  }),
})
const readMarket = marketSnapshot(analyticsClient)
const readLP = lpSnapshot(analyticsClient, {
  address: env.LIQUIDITY_VAULT || undefined,
  batch: env.LP_BATCH_ETH,
  start: env.LP_START_BLOCK,
})
const limits = {
  '/service/liquidity': [30, 60000],
  '/service/market': [30, 60000],
  '/service/activity': [60, 60000],
  '/service/quote': [30, 60000],
  '/service/prepare': [6, 900000],
  '/service/relay': [120, 60000],
}
const visits = new Map()
// Expire rate-limit entries even when traffic is low.
setInterval(() => {
  for (const [key, times] of visits) {
    const span = limits[key.slice(key.indexOf('/'))]?.[1] || 900000
    if (Date.now() - times.at(-1) >= span) visits.delete(key)
  }
}, 60000).unref()
export function allowed(address, path, now = Date.now()) {
  const [most, span] = limits[path] || []
  if (!address || !most) return true
  const id = address + path
  const recent = (visits.get(id) || []).filter((t) => now - t < span)
  const ok = recent.length < most
  if (ok) recent.push(now)
  visits.set(id, recent)
  if (visits.size > 5000)
    for (const [k, times] of visits)
      if (now - times.at(-1) > 900000) visits.delete(k)
  return ok
}
const server = httpServer.createServer(async (req, res) => {
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin')
  res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp')
  res.setHeader('Referrer-Policy', 'no-referrer')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; connect-src 'self' https://relayer-002838819188.octra.network " +
      rpcOrigins.join(' ') +
      " https://octra.network https://1click.chaindefuser.com; img-src 'self' data:; font-src 'self' data:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
  )
  const path = req.url.split('?')[0]
  if (path === '/favicon.ico') {
    res.writeHead(204)
    return res.end()
  }
  try {
    if (path.startsWith('/service/')) {
      res.setHeader('Content-Type', 'application/json')
      check(
        !req.headers['sec-fetch-site'] ||
          req.headers['sec-fetch-site'] === 'same-origin',
        'Request origin not allowed',
      )
      check(
        allowed(req.headers['x-forwarded-for']?.split(',').at(-1).trim(), path),
        'Too many requests from your network. Try again in a minute.',
        { retry: true },
      )
      if (
        ['/service/market', '/service/liquidity'].includes(path) &&
        req.method === 'GET'
      ) {
        try {
          return res.end(
            await (path === '/service/market' ? readMarket() : readLP()),
          )
        } catch {
          res.writeHead(503)
          return res.end('{}')
        }
      }
      if (path === '/service/activity' && req.method === 'GET') {
        const totals = stats.snapshot()
        if (!pilot && env.VEIL_DB === '/var/lib/veil/veil.sqlite') {
          try {
            const { transfers, eth, oct, purchase } = JSON.parse(
              await readFile('/var/lib/veil/relay-report.json', 'utf8'),
            )
            if (
              transfers >= 3 &&
              [transfers, eth, oct, purchase].every(Number.isFinite)
            )
              totals.funding = {
                transfers,
                totalEth: Number((eth + purchase).toPrecision(2)),
              }
          } catch {
            /* No published funding group yet. */
          }
        }
        return res.end(JSON.stringify(totals))
      }
      if (path === '/service/ready' && req.method === 'GET')
        return res.end(JSON.stringify({ enabled }))
      if (path === '/service/quote' && req.method === 'GET')
        return res.end(JSON.stringify(await quote()))
      check(
        (path === '/service/relay' ||
          path === '/service/quote' ||
          path === '/service/prepare' ||
          path === '/service/activate') &&
          req.method === 'POST' &&
          req.headers['content-type'] === 'application/json',
        'Request not allowed',
      )
      let text = ''
      for await (const chunk of req) {
        text += chunk
        check(text.length <= 5000, 'The request is too large')
      }
      const request = JSON.parse(text)
      if (path === '/service/prepare') {
        check(
          enabled && typeof request.ticket === 'string',
          'The service is unavailable. Do not send funds.',
        )
        const row = db
          .prepare('SELECT body,bound FROM quotes WHERE ticket=?')
          .get(fingerprint(request.ticket))
        check(row && !row.bound, 'Refresh the quote before sending.')
        const q = JSON.parse(row.body)
        check(
          q.deadline > Date.now() / 1000 + 10 && eq(q.payee, payee()),
          'Refresh the quote.',
        )
        check(
          !db.prepare('SELECT hash FROM outbox LIMIT 1').get(),
          'The service is temporarily unavailable. A previous transaction is being checked.',
          { retry: true },
        )
        check(
          (await fee('standard')) <= BigInt(q.topupFee),
          'The Octra fee changed. Refresh the quote.',
        )
        // Promise first, then compare: two orders must not count the same funds.
        const id = fingerprint(request.ticket)
        db.prepare('INSERT OR REPLACE INTO promised VALUES(?,?,?,?)').run(
          id,
          String((BigInt(q.fee) - BigInt(q.liquidityFee || 0)) * GAS_CAP),
          String(BigInt(q.funding) + BigInt(q.topupFee)),
          Date.now(),
        )
        try {
          await covered()
        } catch (e) {
          db.prepare('DELETE FROM promised WHERE ticket=?').run(id)
          throw e
        }
        return res.end(JSON.stringify(q))
      }
      if (path === '/service/activate') {
        check(
          request.consent === 'manual-mainnet-v1' && pilot && !refreshing,
          'Get a quote first, then prepare again.',
        )
        activate()
        return res.end(JSON.stringify({ enabled }))
      }
      if (path === '/service/quote') {
        check(
          typeof request.input === 'string' &&
            /^[1-9][0-9]{0,29}$/.test(request.input),
          'Check the ETH amount',
        )
        check(
          !vault || request.liquidity === true,
          'Refresh the app to review the liquidity fee.',
        )
        const q = await quote(request.input)
        const net = BigInt(request.input) - BigInt(q.fee)
        check(
          net > 0n,
          'The service fee is larger than this amount. Enter more ETH.',
        )
        const result = await checked(
          'Ethereum swap quote',
          estimate(eth, net, BigInt(q.reserve)),
        )
        return res.end(
          JSON.stringify({ ...q, result }, (_, v) =>
            typeof v === 'bigint' ? String(v) : v,
          ),
        )
      }
      const next = enqueue(request)
      return res.end(JSON.stringify(await next))
    }
    const file = path === '/' ? '/index.html' : path
    if (
      !/^\/(assets\/)?[a-zA-Z0-9_-]+(\.(html|mjs|js|css|woff2|svg|png|wasm))?$/.test(
        file,
      )
    ) {
      res.writeHead(404)
      return res.end()
    }
    const bytes = await readFile('dist' + file)
    res.setHeader('Content-Type', types[file.split('.').pop()] || 'text/plain')
    res.end(bytes)
  } catch (e) {
    res.statusCode = path.startsWith('/service/') ? 503 : 404
    // Reasons only: requests hold addresses and order tickets.
    if (path.startsWith('/service/') && !e.retry)
      console.error(path, e.name, String(e.message).slice(0, 200))
    const message =
      e instanceof Notice
        ? e.message.slice(0, 220)
        : 'Check the network connection and the service status'
    res.end(
      JSON.stringify({
        error: message,
        // Anything but a failed check is trouble with a node, so it passes.
        retry: e.retry === true || !(e instanceof Notice),
      }),
    )
  }
})
if (import.meta.main)
  server.listen(Number(env.PORT || 4173), env.HOST || '127.0.0.1')
export { quote, enqueue }
