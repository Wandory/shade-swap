import assert from 'node:assert/strict'
// --lanes=N runs the threaded build with N threads.
const lanes = Number(
  process.argv.find((a) => a.startsWith('--lanes='))?.slice(8) || 0,
)
const { default: init } = await import(
  lanes ? '../public/parallel.mjs' : '../public/kernel.mjs'
)
const kernel = await init(lanes ? { lanes } : {})
const runtime = {
  chain_id: 'octra-mainnet',
  tx_signing: { mode: 'opening', domain: 'octra-mainnet' },
}
const run = (input) => {
  const op = input.op
  console.time(op)
  const r = JSON.parse(
    kernel.ccall(
      'execute',
      'string',
      ['string'],
      [JSON.stringify({ lanes: lanes || 1, ...input })],
    ),
  )
  console.timeEnd(op)
  if (r.error) throw Error(r.error)
  return r
}
const a = Buffer.alloc(32, 1).toString('base64'),
  b = Buffer.alloc(32, 2).toString('base64')
const first = run({ seed: a, op: 'identity' }),
  second = run({ seed: b, op: 'identity' })
console.log(first.address, first.kat)
const make = (seed, address) => ({
  seed,
  runtime,
  policy: {
    address,
    proof_math: 'wide',
    proof_key: true,
    wallet_entry: { chain_id: 'octra-mainnet', domain: 'octra-mainnet' },
  },
  nonce: 1,
  op: 'key_switch',
  fee: '5000',
})
const A = make(a, first.address),
  B = make(b, second.address)
const payload = (r) => JSON.parse(r.tx.encrypted_data)
const reg = payload(run(A))
console.log(
  'Public key SHA-256',
  (await import('node:crypto'))
    .createHash('sha256')
    .update(reg.new_pubkey)
    .digest('hex'),
)
console.log('pk bytes', reg.new_pubkey.length)
A.registered = reg.new_pubkey
B.registered = payload(run(B)).new_pubkey
const enc = payload(run({ ...A, op: 'encrypt', raw: '123456', nonce: 2 }))
if (process.env.NATIVE)
  (await import('node:fs')).writeFileSync(
    process.env.NATIVE,
    JSON.stringify({
      cipher: enc.cipher,
      proof: enc.zero_proof.slice(8),
      blind: enc.blinding,
    }),
  )
const out = payload(
  run({
    ...A,
    op: 'stealth',
    raw: '123456',
    nonce: 3,
    current: enc.cipher,
    pubB: second.public_key,
    octB: second.address,
  }),
)
const claim = payload(
  run({
    ...B,
    op: 'claim',
    nonce: 2,
    raw: '123456',
    output: { ...out, id: 10, amount_hash: 'keyed_output' },
  }),
)
const dec = run({
  ...B,
  op: 'decrypt',
  nonce: 3,
  raw: '123456',
  current: claim.claim_cipher,
})
assert.equal(dec.tx.amount, '123456')
console.log('local round trip OK')
process.exit(0)
