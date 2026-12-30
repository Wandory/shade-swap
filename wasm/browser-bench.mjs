import { launch } from '../tests/browser/browser.mjs'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const p = await browser.newPage()
  p.on('pageerror', (e) => console.error(e.message.slice(0, 200)))
  p.on('console', (e) => {
    if (e.type() === 'error') console.error(e.text().slice(0, 200))
  })
  await p.goto(process.env.URL || 'http://127.0.0.1:4173/')
  const result = await p.evaluate(async (full) => {
    const w = new Worker('/prover.mjs', { type: 'module' })
    const call = async (fields) =>
      new Promise((resolve, reject) => {
        w.onmessage = ({ data }) =>
          data.error ? reject(Error(data.error)) : resolve(data)
        w.onerror = (e) => reject(Error(e.message))
        w.postMessage({
          seed: btoa(String.fromCharCode(...new Uint8Array(32).fill(1))),
          id: 1,
          lanes: 4,
          ...fields,
        })
      })
    const { address, kat, lanes } = await call({ op: 'identity' })
    const start = performance.now()
    if (full) {
      const chain_id = 'octra-mainnet'
      const r = await call({
        op: 'key_switch',
        nonce: 1,
        fee: '5000',
        runtime: {
          chain_id,
          tx_signing: { mode: 'opening', domain: chain_id },
        },
        policy: {
          address,
          proof_math: 'wide',
          proof_key: true,
          wallet_entry: { domain: chain_id, chain_id },
        },
      })
      if (r.tx.op_type !== 'key_switch') throw Error('Operation mismatch')
    }
    w.terminate()
    return {
      address,
      kat,
      lanes,
      isolated: crossOriginIsolated,
      hardware: navigator.hardwareConcurrency,
      ms: performance.now() - start,
    }
  }, process.argv.includes('--full'))
  console.log(result)
  assert.equal(
    result.address,
    'oct4XmjKEd9A96KhoMX94zWJmd28dcPisbWGYWtad1dQ9v5',
  )
  assert.equal(result.lanes, result.isolated ? Math.min(4, result.hardware) : 1)
} finally {
  await browser.close()
}
