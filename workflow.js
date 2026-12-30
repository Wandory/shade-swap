import { keccak256, toHex, isAddress, zeroAddress } from 'viem'
import { check, Notice, identity, simulate, checkCaps, eq } from './ethereum.js'
import { entryPlan, received, payout, netInput, proxy, paid } from './route.js'
import {
  rpc,
  balance,
  validOct,
  unpaused,
  fee,
  output,
  octConfirmation,
} from './octra.js'
import { stage, forget, retrieve } from './journal.js'
import { finishAlone } from './rescue.js'
import {
  sign,
  hasKeys,
  buildEarly,
  earlyResult,
  takeEarly,
  dropEarly,
  planAhead,
  planned,
  takePlanned,
  dropPlan,
  workEra,
} from './vault.js'
export const labels = {
  entry: 'Buy wOCT and bridge to wallet A',
  release: 'OCT arrives on Octra',
  fund: 'Fund fees for wallet B',
  registerB: 'Register key B',
  registerA: 'Register key A',
  encrypt: 'Encrypt balance on A',
  stealth: 'Private transfer A → B',
  claim: 'Claim on B',
  decrypt: 'Decrypt on B',
  lock: 'Bridge back to Ethereum',
  mint: 'Mint wOCT',
  deploy: 'Deploy payout contract',
  settle: 'Swap and pay out ETH',
  done: 'Swap complete',
}
export const sequence = Object.keys(labels)
const ops = {
  registerA: 'key_switch',
  registerB: 'key_switch',
  encrypt: 'encrypt',
  stealth: 'stealth',
  claim: 'claim',
  decrypt: 'decrypt',
  lock: 'call',
}
const operator = ['fund', 'mint', 'deploy', 'settle']
export function validate(j) {
  if (j.v === 3)
    check(
      j.intent &&
        isAddress(j.intent.address) &&
        !eq(j.intent.address, zeroAddress) &&
        !eq(j.intent.address, j.dest) &&
        BigInt(j.intent.min) > 0n &&
        Number.isSafeInteger(j.intent.until) &&
        j.onward &&
        j.order?.q?.depositAddress === j.intent.address &&
        j.order.req.recipient === j.onward.recipient &&
        j.order.req.destinationAsset === j.onward.assetId &&
        j.order.req.refundTo === j.dest &&
        j.order.automatic === true &&
        j.order.req.swapType === 'FLEX_INPUT' &&
        String(j.order.q.minAmountIn) === j.intent.min &&
        j.intent.until > 0 &&
        j.intent.until <= Date.parse(j.order.req.deadline) / 1000 - 600 &&
        j.order.b.assetId === j.onward.assetId &&
        j.order.plan.sourceId === j.id,
      'Check the NEAR Intents payout order',
    )
  check(
    sequence.includes(j.step) &&
      isAddress(j.source) &&
      isAddress(j.dest) &&
      (j.back || !eq(j.source, j.dest)) &&
      !eq(j.dest, zeroAddress) &&
      validOct(j.octA) &&
      validOct(j.octB) &&
      j.octA !== j.octB &&
      BigInt(j.funding) > 0n &&
      BigInt(j.reserve) > 0n,
    'The route data is damaged',
  )
  check(
    /^0x[0-9a-f]{64}$/.test(j.salt) &&
      /^0x[0-9a-f]{64}$/.test(j.ticket) &&
      BigInt(j.floor) > 0n &&
      BigInt(j.reserve) > 0n,
    'The route parameters are damaged',
  )
  netInput(BigInt(j.input), BigInt(j.fee))
  if (j.step !== 'entry')
    check(
      BigInt(j.net) > 0n &&
        BigInt(j.net) + BigInt(j.reserve) === BigInt(j.raw) &&
        eq(j.target, payout(j).address),
      'The amount or recipient does not match',
    )
}
export function advance(j, patch = {}) {
  const index = sequence.indexOf(j.step)
  check(index >= 0 && index < sequence.length - 1, 'Invalid step')
  if (j.pending) {
    check(j.pending.hash, 'Waiting for a transaction hash')
    j.hashes[j.step] = j.pending.hash
  }
  Object.assign(j, patch, { pending: null, step: sequence[index + 1] })
  validate(j)
}
export async function service(method, data) {
  const response = await fetch('/service/' + method, {
    method: data ? 'POST' : 'GET',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    cache: 'no-store',
    signal: AbortSignal.timeout(95000),
  })
  check(
    response.headers.get('content-type')?.includes('application/json'),
    'The relay service is not connected',
    // Usually a restart of a few seconds.
    { retry: true },
  )
  const r = await response.json()
  // Only the service's own words can stop a route. Anything else in its place,
  // such as a proxy error, is an outage.
  const reason = typeof r?.error === 'string' && r.error
  check(
    response.ok && r && !r.error,
    reason || 'The service is temporarily unavailable',
    { retry: reason ? r.retry === true : true },
  )
  return r
}
export function pollDelay(j, now = Date.now()) {
  const waiting =
    (j.step === 'stealth' && j.pending?.hash) ||
    (j.step === 'claim' && !j.pending && !j.detected)
  const since = j.step === 'stealth' ? j.pending?.submitted : j.confirmedAt
  if (!waiting || !since) return 9000
  const age = now - since
  return age < 60000 ? 2000 : age < 120000 ? 5000 : 9000
}
// Start the proofs that need nothing from the network, while the wallet and the
// bridge are busy. octPlan checks every input again before using one.
const entryDomain = 'octra-mainnet'
const expected = (address) => ({
  address,
  proof_math: 'wide',
  proof_key: true,
  wallet_entry: { domain: entryDomain, chain_id: entryDomain },
})
const pubkey = async (address) =>
  (await rpc('octra_pvacPubkey', [address])).pvac_pubkey
async function encryptedBalance(j, side) {
  const info = await sign(j, side, { op: 'identity' })
  return (
    await rpc('octra_encryptedBalance', [
      j['oct' + side],
      info.balanceSig,
      info.public_key,
    ])
  ).cipher
}
export async function getAhead(j) {
  if (!hasKeys(j) || j.back || planned(j)) return
  const at = sequence.indexOf(j.step)
  if (at > sequence.indexOf('stealth')) return
  const keys = {}
  if (at <= sequence.indexOf('registerA')) {
    const [runtime, keyFee] = await Promise.all([
      rpc('octra_runtimeVersion'),
      fee('key_switch'),
    ])
    if (!hasKeys(j)) return
    const register = (side) =>
      buildEarly(j, side, 'register' + side, {
        op: 'key_switch',
        policy: expected(j['oct' + side]),
        runtime,
        fee: String(keyFee),
        nonce: 1,
        raw: '0',
      }).then((r) => r && JSON.parse(r.tx.encrypted_data).new_pubkey)
    if (at < sequence.indexOf('registerB')) keys.B = register('B')
    keys.A = register('A')
  }
  // The amount is known only after the deposit is confirmed.
  if (!j.net) return
  // Its own encryption is already on the way: wait for the balance it leaves.
  if (j.step === 'encrypt' && j.pending) return
  const [A, B, held] = await Promise.all([
    keys.A || pubkey(j.octA),
    keys.B || pubkey(j.octB),
    j.step === 'stealth' && !j.pending ? encryptedBalance(j, 'A') : null,
  ])
  if (!A || !B || !hasKeys(j) || (j.step === 'stealth' && !held)) return
  planAhead(j, { A: expected(j.octA), B: expected(j.octB) }, { A, B }, held)
}
async function octPlan(j, save) {
  const started = workEra()
  const s = j.step,
    op = ops[s],
    side =
      ['registerA', 'encrypt', 'stealth'].includes(s) || j.back ? 'A' : 'B',
    address = j['oct' + side]
  check(hasKeys(j), 'Unlock the route first')
  let incoming
  if (s === 'claim') {
    incoming = await output(j)
    if (!j.detected) {
      j.detected = Date.now()
      save()
    }
  }
  const [account, policy, runtime, ou] = await Promise.all([
    balance(address),
    rpc('octra_pvacMigrationStatus', [address]),
    rpc('octra_runtimeVersion'),
    s === 'lock' ? 1000n : fee(op),
  ])
  check(
    account.pending === account.nonce,
    'Waiting for the previous Octra operation',
    { retry: true },
  )
  check(
    account.value >=
      ou + (['lock', 'encrypt'].includes(s) ? BigInt(j.net) : 0n) &&
      ou <= BigInt(side === 'A' ? j.reserve : j.funding),
    'Not enough OCT for the current fee',
    { retry: true },
  )
  const fields = {
    op,
    policy,
    runtime,
    fee: String(ou),
    nonce: account.nonce + 1,
    raw: op === 'key_switch' ? '0' : j.net,
  }
  if (s === 'lock') {
    await unpaused()
    fields.dest = j.target
  } else if (op === 'key_switch') {
    check(
      account.nonce === 0 && policy.key_class === 'missing',
      'This address was already used. Check your history.',
    )
  } else {
    fields.registered = await pubkey(address)
    if (s === 'stealth') {
      fields.pubB = (await rpc('octra_publicKey', [j.octB])).public_key
      fields.octB = j.octB
    }
    if (s === 'claim') fields.output = incoming
    if (s === 'stealth' || s === 'decrypt') {
      fields.current = await encryptedBalance(j, side)
    }
  }
  const limit = BigInt(side === 'A' ? j.reserve : j.funding)
  const ready =
    (earlyResult(j, s) && (await takeEarly(j, s, fields, limit))) ||
    (await takePlanned(j, s, side, fields))
  check(started === workEra(), 'The calculation was stopped', { retry: true })
  const result = ready || (await sign(j, side, fields))
  check(
    result.tx.from === address &&
      result.tx.op_type === op &&
      /^[a-f0-9]{64}$/.test(result.hash),
    'WebAssembly returned an invalid result',
  )
  if (op !== 'call') {
    const latest = await rpc('octra_pvacMigrationStatus', [address])
    check(
      policy.proof_math === latest.proof_math &&
        policy.proof_key === latest.proof_key,
      'The network profile changed. Build the proof again.',
      { retry: true },
    )
  }
  return { ...result, early: !!ready }
}
async function requestSponsor(j) {
  const {
    v,
    relay,
    atMarket,
    step,
    ticket,
    salt,
    octA,
    octB,
    source,
    dest,
    input,
    minimum,
    deadline,
    floor,
    fee,
    payee,
    reserve,
    funding,
    epoch,
  } = j
  return service('relay', {
    vault: j.vault,
    v,
    intent: j.v === 3 ? j.intent : undefined,
    relay,
    atMarket,
    step,
    ticket,
    salt,
    octA,
    octB,
    source,
    dest,
    input,
    minimum,
    deadline,
    floor,
    fee,
    payee,
    reserve,
    funding,
    epoch,
    entry: j.hashes.entry,
  })
}
export async function tick(j, c, provider, save) {
  validate(j)
  const s = j.step
  if (s === 'done') return
  if (s === 'release') {
    const b = await balance(j.octA)
    if (b.value < BigInt(j.raw)) return
    check(b.nonce === 0, 'Wallet A was already used')
    advance(j)
    save()
    return
  }
  if (operator.includes(s) && s !== 'fund' && j.self)
    return finishAlone(j, c, provider, save)
  if (operator.includes(s)) {
    const status = await requestSponsor(j)
    if (status.hash) {
      j.pending = { hash: status.hash }
      save()
    }
    if (!status.confirmed) return
    if (s === 'deploy' && status.exists) {
      check(
        await c.getCode({ address: j.target }),
        'Check the contract address',
      )
      j.pending = null
      advance(j)
      save()
      return
    }
    check(j.pending?.hash, 'The service returned no hash')
    if (s === 'fund') {
      if ((await balance(j.octB)).value < BigInt(j.funding)) return
    } else {
      const r = await c.getTransactionReceipt({ hash: j.pending.hash })
      check(r.status === 'success', 'The Ethereum payout failed')
      if (s === 'settle') {
        j.paid = String(paid(j, r))
      }
    }
    advance(j)
    save()
    return
  }
  if (s === 'entry') {
    if (!j.pending) {
      const agreed = await service('prepare', { ticket: j.ticket })
      check(
        agreed.enabled &&
          [
            'vault',
            'payee',
            'relay',
            'fee',
            'reserve',
            'funding',
            'deadline',
          ].every((k) => agreed[k] === j[k]),
        'The terms changed. No funds were sent.',
      )
      await identity(provider, j.source)
      check(
        Math.floor(Date.now() / 1000) < j.deadline - 10,
        'The quote expired. Create a new route.',
      )
      const { data, value } = entryPlan(j)
      const probe = 'probe:' + j.id
      await stage(probe, { id: j.id })
      check(
        (await retrieve(probe))?.id === j.id,
        'Could not save data on this device.',
      )
      await forget(probe)
      await unpaused()
      await checkCaps(
        c,
        BigInt(j.minimum),
        BigInt(j.minimum) - BigInt(j.reserve),
      )
      check(
        keccak256(await c.getCode({ address: proxy })) ===
          '0x2fa86add0aed31f33a762c9d88e807c475bd51d0f52bd0955754b2608f7e4989',
        'The CREATE2 proxy is unavailable',
      )
      await simulate(c, j.source, { data, value })
      j.pending = {}
      save()
      try {
        j.pending.hash = await provider.request({
          method: 'eth_sendTransaction',
          params: [
            { chainId: '0x1', from: j.source, value: toHex(value), data },
          ],
        })
      } catch (e) {
        if (e.code === 4001) {
          j.pending = null
          save()
        }
        throw e
      }
      save()
      return
    }
    check(
      j.pending.hash,
      'Check the hash in your Ethereum wallet. Do not send again.',
    )
    const hash = j.pending.hash
    let t
    try {
      t = await c.getTransaction({ hash })
    } catch (e) {
      if (e.name === 'TransactionNotFoundError') return
      throw e
    }
    check(
      eq(t.from, j.source) &&
        !t.to &&
        t.value === BigInt(j.input) &&
        eq(t.input, entryPlan(j).data),
      'The transaction does not match this order',
    )
    if (!t.blockNumber || (await c.getBlockNumber()) < t.blockNumber + 1n)
      return
    const r = await c.getTransactionReceipt({ hash })
    const raw = received(j, r),
      net = raw - BigInt(j.reserve)
    advance(j, {
      raw: String(raw),
      net: String(net),
      target: payout({ ...j, net }).address,
    })
    save()
    return
  }
  if (!j.pending) {
    if (s === 'lock') await checkCaps(c, 0n, BigInt(j.net))
    const { tx, hash, early } = await octPlan(j, save)
    await stage(hash, tx)
    j.pending = { hash, submitted: Date.now() }
    save()
    let result
    try {
      result = await rpc('octra_submit', [tx])
    } catch (e) {
      // The node refused a proof built in advance. Build it again: the nonce is
      // the same, so only one of the two can ever be accepted.
      if (!early || e.code === undefined) {
        // It may not have arrived: look for it, then deliver it again at once.
        j.pending.resent = 0
        save()
        throw e
      }
      dropEarly(j, s)
      dropPlan(j)
      j.pending = null
      save()
      await forget(hash).catch(() => {})
      return
    }
    check(result.tx_hash === hash, 'Check the status of the saved Octra hash')
    return
  }
  const info = await octConfirmation(j.pending.hash)
  if (!info) {
    const { submitted, resent = submitted } = j.pending
    // The page may have closed before the node received it. Sending the same
    // signed transaction again is safe: its hash and nonce do not change.
    if (Date.now() - resent > 40000) {
      // Remember only a delivery that worked. A failed one repeats next time.
      await replay(j)
        .then(() => (j.pending.resent = Date.now()))
        .catch((e) => {
          if (e instanceof Notice && !e.retry) throw e
          j.pending.resent = Date.now()
        })
      save()
    }
    if (Date.now() - submitted > 600000)
      throw new Notice(
        'No confirmation yet. Check the hash in the explorer. You can resend the same signed transaction.',
      )
    return
  }
  const hash = j.pending.hash
  let patch = {}
  if (s === 'stealth')
    patch = {
      sentEpoch: Number(info.epoch || info.epoch_id || 0),
      sentAt: j.pending.submitted,
      confirmedAt: Date.now(),
    }
  if (s === 'lock') {
    const r = await rpc('contract_receipt', [j.pending.hash])
    check(r?.success, 'Check the lock status on Octra')
    const epoch = Number(r.epoch || info.epoch || info.epoch_id)
    check(
      Number.isSafeInteger(epoch) && epoch > 0,
      'Waiting for the epoch number',
      {
        retry: true,
      },
    )
    patch = { epoch }
  }
  advance(j, patch)
  save()
  await forget(hash).catch(() => {})
}

export async function replay(j) {
  validate(j)
  const hash = j.pending?.hash
  check(
    ops[j.step] && /^[a-f0-9]{64}$/.test(hash),
    'There is no transaction to resend',
  )
  if (await octConfirmation(hash)) return
  const tx = await retrieve(hash)
  check(
    tx && tx.op_type === ops[j.step] && [j.octA, j.octB].includes(tx.from),
    'The signed transaction is not on this device',
  )
  const result = await rpc('octra_submit', [tx])
  check(result.tx_hash === hash, 'Check the status of the saved Octra hash')
}
