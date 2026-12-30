import { check } from './ethereum.js'
import { cores, getLanes, threaded } from './power.js'
import { keepKeys, readKeys, dropKeys } from './journal.js'
const enc = new TextEncoder()
const base64 = (b) =>
  btoa(Array.from(new Uint8Array(b), (n) => String.fromCharCode(n)).join(''))
const open = new Map()

// One engine does everything when threads are available. Without them two
// engines, one per Octra wallet, still use two cores.
const engines = new Map()
const early = new Map()
const plans = new Map()
const memory = () => globalThis.navigator?.deviceMemory ?? 8
const roomy = () => cores() >= 6 && memory() >= 8
// Operations at once. Each needs some hundred megabytes.
const together = (lanes) =>
  !threaded() || lanes < 4 ? 1 : lanes >= 8 && memory() >= 8 ? 4 : 2
function start(lanes, jobs = 1) {
  const worker = new Worker('/prover.mjs', { type: 'module' })
  const waiting = new Map()
  const queue = []
  let last = 0,
    stopped = false
  const me = { lanes, jobs }
  const fail = (message) => {
    me.broken = true
    for (const { reject } of [...waiting.values(), ...queue.splice(0)])
      reject(Error(message))
    waiting.clear()
  }
  const next = () => {
    while (!stopped && !me.broken && waiting.size < jobs && queue.length) {
      const { data, ...job } = queue.shift()
      waiting.set(++last, job)
      worker.postMessage({ ...data, id: last, lanes, jobs })
    }
  }
  me.stop = () => {
    stopped = true
    worker.terminate()
    fail('The calculation was stopped')
  }
  worker.onmessage = ({ data: { id, fatal, ...data } }) => {
    const job = waiting.get(id)
    if (!job) return
    waiting.delete(id)
    if (data.error) {
      if (fatal || /bad_alloc|memory/i.test(data.error)) me.broken = true
      job.reject(Error(data.error))
    } else job.resolve(data)
    next()
  }
  worker.onerror = () =>
    fail('WebAssembly is unavailable. This browser needs Web Worker support.')
  // Smaller rank goes first. Equal ranks keep their order.
  me.run = (data, rank = 0) =>
    new Promise((resolve, reject) => {
      if (stopped || me.broken)
        return reject(Error('The calculation was stopped'))
      const at = queue.findIndex((q) => q.rank > rank)
      queue.splice(at < 0 ? queue.length : at, 0, {
        data,
        rank,
        resolve,
        reject,
      })
      next()
    })
  me.idle = () => !waiting.size && !queue.length
  return me
}
// Changes whenever the work is stopped, so that nothing starts it again.
let era = 0
export const workEra = () => era
export function cool() {
  era++
  for (const w of engines.values()) w.stop()
  engines.clear()
  early.clear()
  plans.clear()
}
export async function prove(data) {
  const w = start(1)
  try {
    return await w.run(data)
  } finally {
    w.stop()
  }
}
function proveOn(side, data, rank) {
  const slot = !threaded() && roomy() ? side : 'all'
  let w = engines.get(slot)
  // A new thread count applies when the engine is free.
  if (w && (w.broken || (w.idle() && w.lanes !== getLanes()))) {
    // It ran out of memory with several at once: take one at a time.
    const tight = w.broken && w.jobs > 1
    w.stop()
    w = tight ? start(getLanes(), 1) : null
    if (w) engines.set(slot, w)
  }
  if (!w) engines.set(slot, (w = start(getLanes(), together(getLanes()))))
  return w.run(data, rank)
}

// The wallet signature is the only root of both Octra keys, so signing the same
// message again restores them. The signature itself is never stored or sent.
export const keyMessage = (id, host) =>
  'Veil private swap\n\nSign to create the keys for this swap. This is free and moves no funds.\n\nOnly sign this on ' +
  host +
  '\nSwap: ' +
  id
async function derive(j, signature) {
  check(
    /^0x([0-9a-f]{2}){64,}$/i.test(signature),
    'This wallet returned an unusable signature.',
  )
  const root = await crypto.subtle.importKey(
    'raw',
    Uint8Array.from(signature.slice(2).match(/../g), (x) => parseInt(x, 16)),
    'HKDF',
    false,
    ['deriveBits'],
  )
  const bits = (label) =>
    crypto.subtle.deriveBits(
      {
        name: 'HKDF',
        hash: 'SHA-256',
        salt: enc.encode(j.id),
        info: enc.encode(label),
      },
      root,
      256,
    )
  const [a, b, deposit] = await Promise.all(
    ['Veil Octra wallet A', 'Veil Octra wallet B', 'Veil deposit wallet'].map(
      bits,
    ),
  )
  const seeds = [base64(a), base64(b)]
  seeds.deposit =
    '0x' +
    Array.from(new Uint8Array(deposit), (n) =>
      n.toString(16).padStart(2, '0'),
    ).join('')
  return seeds
}
const identities = (seeds, invoke) =>
  Promise.all(seeds.map((seed) => invoke({ op: 'identity', seed })))
// Opens the keys of a swap before its Octra wallets are needed.
export async function openKeys(id, signature) {
  const seeds = await derive({ id }, signature)
  open.set(id, seeds)
  return seeds.deposit
}
export const depositKey = (id) => open.get(id)?.deposit
export async function fresh(j, signature, invoke = prove) {
  const seeds = signature ? await derive(j, signature) : open.get(j.id)
  check(seeds, 'Unlock the swap first')
  const pair = await identities(seeds, invoke)
  check(
    pair[0].address !== pair[1].address &&
      pair.every((i) => i.kat === '38ef214f42fc92da82c20dc20374ad63'),
    'The Octra self-check failed',
  )
  j.octA = pair[0].address
  j.octB = pair[1].address
  open.set(j.id, seeds)
}
async function accept(j, seeds, invoke) {
  const pair = await identities(seeds, invoke)
  check(
    pair[0].address === j.octA && pair[1].address === j.octB,
    'These keys do not belong to this swap. Use the wallet that started it.',
  )
  open.set(j.id, seeds)
}
export async function unlock(j, signature, invoke = prove) {
  await accept(j, await derive(j, signature), invoke)
}
// A copy for this browser, so a reload continues without asking. The
// encryption key cannot be exported from the browser's key store.
export async function keep(j) {
  const seeds = open.get(j.id)
  check(seeds, 'Unlock the swap first')
  const key = await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: enc.encode(j.id) },
    key,
    enc.encode(JSON.stringify([...seeds, seeds.deposit])),
  )
  await keepKeys(j.id, { key, iv, data })
  check(await readSeeds(j.id), 'Could not save the keys on this device.')
}
async function readSeeds(id) {
  const saved = await readKeys(id)
  if (!saved) return null
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: saved.iv, additionalData: enc.encode(id) },
    saved.key,
    saved.data,
  )
  const [a, b, deposit] = JSON.parse(new TextDecoder().decode(plain))
  return Object.assign([a, b], { deposit })
}
export async function restoreKeys(id) {
  if (open.has(id)) return true
  const seeds = await readSeeds(id).catch(() => null)
  if (seeds) open.set(id, seeds)
  return !!seeds
}
export async function restore(j, invoke = prove) {
  if (open.has(j.id)) return true
  const seeds = await readSeeds(j.id).catch(() => null)
  if (!seeds) return false
  await accept(j, seeds, invoke)
  return true
}
export function lock(id) {
  open.delete(id)
}
export async function erase(id, strict = false) {
  lock(id)
  if (strict) return dropKeys(id)
  await dropKeys(id).catch(() => {})
}
export function hasKeys(j) {
  return open.has(j.id)
}
export function sign(j, side, fields, rank) {
  const pair = open.get(j.id)
  check(pair, 'Unlock the swap first')
  return proveOn(side, { ...fields, seed: pair[side === 'A' ? 0 : 1] }, rank)
}

// Proofs built before their turn from inputs that are known in advance. They are
// used only if the network later asks for exactly the same inputs.
const inputs = (f) =>
  JSON.stringify([
    f.op,
    f.nonce,
    f.raw || '0',
    f.registered || '',
    f.policy.address,
    f.policy.proof_math,
    f.policy.proof_key,
    f.op === 'key_switch' ? f.policy.wallet_entry?.chain_id : '',
    f.op === 'key_switch' ? f.policy.wallet_entry?.domain : '',
    f.runtime.chain_id,
    f.runtime.tx_signing,
  ])
const slotOf = (j, step) => j.id + ':' + step
export function buildEarly(j, side, step, fields) {
  const slot = slotOf(j, step)
  if (!early.has(slot))
    early.set(slot, {
      side,
      fields,
      work: sign(j, side, fields).catch(() => null),
    })
  return early.get(slot).work
}
export const earlyResult = (j, step) => early.get(slotOf(j, step))?.work
export function dropEarly(j, step) {
  early.delete(slotOf(j, step))
}
export async function takeEarly(j, step, fields, limit) {
  const e = early.get(slotOf(j, step))
  if (!e) return null
  const paid = BigInt(e.fields.fee)
  if (
    inputs(e.fields) === inputs(fields) &&
    paid >= BigInt(fields.fee) &&
    paid <= limit
  )
    return e.work
  dropEarly(j, step)
  return null
}

// The private part, prepared as a whole. Both Octra wallets are in this page, and
// a new wallet's encrypted balance is exactly the cipher this page made for it.
// So every proof can be built as soon as the amount is known, all of them at the
// same time. A transaction is put together and signed only when its turn comes,
// after its inputs were compared with the network.
const noise = () => base64(crypto.getRandomValues(new Uint8Array(32)))
export const planned = (j) => plans.has(j.id)
export function planAhead(j, policies, registered, held) {
  if (plans.has(j.id)) return
  const raw = j.net
  const ask = (side, rank, fields) =>
    sign(
      j,
      side,
      { raw, policy: policies[side], registered: registered[side], ...fields },
      rank,
    )
  const cipher = (side, rank) => ask(side, rank, { op: 'cipher' })
  const piece = (side, rank, kind, blind, from, less, value = raw) =>
    Promise.all([from, less]).then(([a, b]) =>
      ask(side, rank, {
        op: 'piece',
        kind,
        blind,
        raw: value,
        cipher: a.cipher,
        ...(b && { minus: b.cipher }),
      }),
    )
  // What each wallet encrypts, in the order the network will need it.
  const stored = held ? Promise.resolve({ cipher: held }) : cipher('A', 1)
  const sent = cipher('A', 2),
    got = cipher('B', 3),
    out = cipher('B', 4)
  const [first, second, last] = [noise(), noise(), noise()]
  const join = (from, blind, amount, more = {}) =>
    Promise.all([from, amount, ...Object.values(more)]).then(
      ([{ cipher, commitment }, { proof, point }, ...rest]) => ({
        cipher,
        commitment,
        blind,
        point,
        amount: proof,
        ...Object.fromEntries(
          Object.keys(more).map((name, i) => [name, rest[i].proof]),
        ),
      }),
    )
  const plan = {
    raw,
    registered,
    ...(!held && {
      encrypt: {
        pieces: join(stored, first, piece('A', 5, 'amount', first, stored)),
      },
    }),
    stealth: {
      current: stored,
      pieces: join(sent, second, piece('A', 6, 'amount', second, sent), {
        left: piece('A', 6, 'range', noise(), stored, sent, '0'),
        sent: piece('A', 7, 'range', noise(), sent),
      }),
    },
    claim: {
      pieces: join(got, second, piece('B', 8, 'amount', second, got)),
    },
    decrypt: {
      current: got,
      pieces: join(out, last, piece('B', 9, 'amount', last, out), {
        left: piece('B', 9, 'range', noise(), got, out, '0'),
      }),
    },
  }
  // A failed piece is noticed when its step comes.
  for (const step of [plan.encrypt, plan.stealth, plan.claim, plan.decrypt])
    if (step) {
      step.pieces.catch(() => {})
      step.current?.catch(() => {})
    }
  plans.set(j.id, plan)
}
// Leaves a mark, so that this swap is not planned again.
export const dropPlan = (j) => plans.set(j.id, {})
export async function takePlanned(j, step, side, fields) {
  const plan = plans.get(j.id),
    part = plan?.[step]
  if (!part) return null
  const started = era
  try {
    const { nonce, fee, runtime, output, pubB, octB, policy } = fields
    const same =
      plan.raw === fields.raw &&
      plan.registered[side] === fields.registered &&
      policy.proof_math === 'wide' &&
      policy.proof_key === true &&
      (!part.current || (await part.current).cipher === fields.current)
    if (!same) throw Error('the network has other inputs')
    return await sign(
      j,
      side,
      {
        op: 'seal',
        kind: step,
        raw: plan.raw,
        nonce,
        fee,
        runtime,
        output,
        pubB,
        octB,
        pieces: await part.pieces,
      },
      0,
    )
  } catch (e) {
    if (started !== era) throw e
    // The step is then built from scratch, the slow way.
    console.warn('Veil plan', step)
    dropPlan(j)
    return null
  }
}
