import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const parallel = process.argv.includes('--parallel')
const { default: init } = await import(
  parallel ? '../public/parallel.mjs' : '../public/kernel.mjs'
)
const lanes = Number(
  process.argv.find((a) => a.startsWith('--lanes='))?.slice(8) || 4,
)
const kernel = await init(parallel ? { lanes } : {})
const seed = Buffer.alloc(32, 1).toString('base64')
const call = (op, fields = {}) => {
  const r = JSON.parse(
    kernel.ccall(
      'execute',
      'string',
      ['string'],
      [JSON.stringify({ seed, op, lanes: parallel ? lanes : 1, ...fields })],
    ),
  )
  if (r.error) throw Error(r.error)
  return r
}
const { address, kat } = call('identity')
assert.equal(kat, '38ef214f42fc92da82c20dc20374ad63')
const chain_id = 'octra-mainnet'
const params = {
  nonce: 1,
  fee: '5000',
  runtime: { chain_id, tx_signing: { mode: 'opening', domain: chain_id } },
  policy: {
    address,
    proof_math: 'wide',
    proof_key: true,
    wallet_entry: { domain: chain_id, chain_id },
  },
}
console.time('registration')
const r = call('key_switch', params)
console.timeEnd('registration')
assert.equal(
  createHash('sha256')
    .update(JSON.parse(r.tx.encrypted_data).new_pubkey)
    .digest('hex'),
  '81ad7333c4098e2ce3d6adfff1d47ea8fb76ee7d1d8c10a453310e9d6516bd5c',
)
console.log('Native public key matches')
process.exit(0)
