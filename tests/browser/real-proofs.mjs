// The private part with the real engine in a real browser: the same modules the
// page uses, without a network. node tests/browser/real-proofs.mjs [threads] [--wallet-app]
import { createServer } from 'vite'
import { writeFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { launch } from './browser.mjs'
const lanes = Number(process.argv[2]) || 0
const plain = process.argv.includes('--wallet-app')
const isolation = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}
const site = await createServer({
  logLevel: 'error',
  server: {
    host: '127.0.0.1',
    port: 5199,
    headers: plain ? {} : isolation,
    hmr: false,
  },
})
await site.listen()
const browser = await launch()
try {
  const page = await browser.newPage()
  page.on('console', (m) => console.log(' page:', m.text().slice(0, 200)))
  await page.route('**/blank', (r) =>
    r.fulfill({
      contentType: 'text/html',
      headers: plain ? {} : isolation,
      body: '<!doctype html>',
    }),
  )
  await page.goto('http://127.0.0.1:5199/blank')
  const result = await page.evaluate(async (lanes) => {
    if (lanes) localStorage.setItem('veil.threads', lanes)
    const v = await import('/vault.js')
    const domain = 'octra-mainnet'
    const runtime = {
      chain_id: domain,
      tx_signing: { mode: 'opening', domain },
    }
    const j = { id: crypto.randomUUID(), net: '123456789' }
    await v.fresh(j, '0x' + '5a'.repeat(65))
    const policy = (address) => ({
      address,
      proof_math: 'wide',
      proof_key: true,
      wallet_entry: { domain, chain_id: domain },
    })
    const start = performance.now()
    const at = () => Math.round((performance.now() - start) / 1000)
    const log = {}
    const register = (side) =>
      v
        .buildEarly(j, side, 'register' + side, {
          op: 'key_switch',
          policy: policy(j['oct' + side]),
          runtime,
          fee: '5000',
          nonce: 1,
          raw: '0',
        })
        .then((r) => {
          log['register' + side] = at()
          return JSON.parse(r.tx.encrypted_data).new_pubkey
        })
    const [A, B] = await Promise.all([register('A'), register('B')])
    const registered = { A, B }
    v.planAhead(
      j,
      { A: policy(j.octA), B: policy(j.octB) },
      registered,
      undefined,
    )
    const step = async (kind, side, nonce, more = {}) => {
      const r = await v.takePlanned(j, kind, side, {
        raw: j.net,
        nonce,
        fee: '5000',
        runtime,
        policy: policy(j['oct' + side]),
        registered: registered[side],
        ...more,
      })
      if (!r) throw Error(kind + ' was not planned')
      log[kind] = at()
      return { ...r, data: JSON.parse(r.tx.encrypted_data) }
    }
    const who = await v.sign(j, 'B', { op: 'identity' })
    const encrypt = await step('encrypt', 'A', 2)
    const stealth = await step('stealth', 'A', 3, {
      current: encrypt.data.cipher,
      pubB: who.public_key,
      octB: j.octB,
    })
    const output = { ...stealth.data, id: 7, amount_hash: 'keyed_output' }
    const claim = await step('claim', 'B', 2, { output })
    const decrypt = await step('decrypt', 'B', 3, {
      current: claim.data.claim_cipher,
    })
    // Another balance on the network must never be signed for.
    const refused = await v.takePlanned(j, 'decrypt', 'B', {
      raw: j.net,
      nonce: 3,
      fee: '5000',
      runtime,
      policy: policy(j.octB),
      registered: B,
      current: encrypt.data.cipher,
    })
    v.cool()
    return {
      isolated: crossOriginIsolated,
      threads: localStorage.getItem('veil.threads') || 'default',
      seconds: log,
      refused: refused === null,
      amount: decrypt.tx.amount,
      proofs: [
        A,
        B,
        ...[
          [
            'A',
            'amount',
            encrypt.data.cipher,
            '-',
            encrypt.data.zero_proof,
            encrypt.data.amount_commitment,
          ],
          [
            'A',
            'amount',
            stealth.data.delta_cipher,
            '-',
            stealth.data.send_zero_proof,
            stealth.data.amount_commitment,
          ],
          [
            'A',
            'range',
            encrypt.data.cipher,
            stealth.data.delta_cipher,
            stealth.data.range_proof_balance,
            '-',
          ],
          [
            'A',
            'range',
            stealth.data.delta_cipher,
            '-',
            stealth.data.range_proof_delta,
            '-',
          ],
          [
            'B',
            'amount',
            claim.data.claim_cipher,
            '-',
            claim.data.zero_proof,
            stealth.data.amount_commitment,
          ],
          [
            'B',
            'range',
            claim.data.claim_cipher,
            decrypt.data.cipher,
            decrypt.data.range_proof_balance,
            '-',
          ],
          [
            'B',
            'amount',
            decrypt.data.cipher,
            '-',
            decrypt.data.zero_proof,
            decrypt.data.amount_commitment,
          ],
        ].flat(),
      ].map((x) => x.replace(/^[^|]*\|/, '')),
    }
  }, lanes)
  assert(result.refused)
  assert.equal(result.amount, '123456789')
  assert.equal(result.isolated, !plain)
  // wasm/nodecheck.cpp reads this file and judges the proofs like a node.
  if (process.env.PROOFS)
    await writeFile(process.env.PROOFS, result.proofs.join('\n') + '\n')
  console.log(
    'Real proofs passed · threads',
    result.threads,
    '· seconds',
    JSON.stringify(result.seconds),
  )
} finally {
  await browser.close()
  await site.close()
}
