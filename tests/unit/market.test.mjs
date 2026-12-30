import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keccak256, parseTransaction, recoverTransactionAddress } from 'viem'
import { bindExit, payoutKey, resendExit } from '../../market.js'

const seed = '0x' + '31'.repeat(32)
const addr = (digit) => '0x' + digit.repeat(40)
function setup() {
  const j = {
    id: 'sample',
    step: 'done',
    paid: '1700000000000000',
    intent: { address: addr('1') },
    onward: { market: true, assetId: 'base-eth', recipient: addr('2') },
  }
  bindExit(j, seed)
  const wires = []
  let saved,
    quotes = 0
  const client = {
    getChainId: async () => 1,
    getBalance: async () => BigInt(j.paid),
    getGasPrice: async () => 1000000000n,
    getTransactionCount: async () => 0,
    getCode: async () => undefined,
    getTransactionReceipt: async () => undefined,
    waitForTransactionReceipt: async ({ hash }) => ({
      status: 'success',
      transactionHash: hash,
      from: j.dest,
      to: saved.retry.order.q.depositAddress,
    }),
    sendRawTransaction: async ({ serializedTransaction: wire }) => {
      assert.equal(saved.retry.wire, wire)
      wires.push(wire)
      if (wires.length === 1) throw Error('lost response')
      return keccak256(wire)
    },
  }
  async function quote(job, value) {
    quotes++
    return {
      req: {
        destinationAsset: 'base-eth',
        recipient: addr('2'),
        amount: String(value),
        refundTo: job.dest,
      },
      q: { depositAddress: addr(String(2 + quotes)) },
      expiry: Date.now() + 3600000,
    }
  }
  const run = (job, refunded = false) =>
    resendExit(
      job,
      seed,
      client,
      quote,
      (row) => (saved = structuredClone(row)),
      refunded,
    )
  return {
    j,
    client,
    run,
    wires,
    saved: () => structuredClone(saved),
    quotes: () => quotes,
  }
}
test('lost RPC response and reload reuse one signed payment', async () => {
  const { run, j, wires, saved, quotes } = setup()
  await assert.rejects(run(j), /lost response/)
  await run(saved())
  assert.equal(wires[0], wires[1])
  assert.equal(quotes(), 1)
  assert.equal(
    await recoverTransactionAddress({ serializedTransaction: wires[0] }),
    j.dest,
  )
  const tx = parseTransaction(wires[0])
  assert.equal(tx.to, addr('3'))
  assert.equal(tx.value + tx.gas * tx.gasPrice, BigInt(j.paid))
  assert.equal(tx.chainId, 1)
  await assert.rejects(run(saved()), /confirmed refund/)
})
test('an accepted retry without a receipt stays unconfirmed', async () => {
  const { run, j, saved, client } = setup()
  await assert.rejects(run(j), /lost response/)
  client.waitForTransactionReceipt = async () => {
    throw Error('still pending')
  }
  await assert.rejects(run(saved()), /still pending/)
  assert.equal(saved().forwarded, false)
})
test('confirmed transfer after lost response is never broadcast again', async () => {
  const { j, run, client, wires, saved } = setup()
  await assert.rejects(run(j), /lost response/)
  client.getTransactionReceipt = async () => ({
    from: j.dest,
    to: addr('3'),
    status: 'success',
  })
  await run(saved())
  assert.equal(saved().forwarded, true)
  assert.equal(wires.length, 1)
})
test('retry requires matching recipient, chain, liquidity and unused nonce', async () => {
  const { j, run, client, wires } = setup()
  assert.throws(() =>
    payoutKey({ ...j, onward: { ...j.onward, recipient: addr('7') } }, seed),
  )
  client.getChainId = async () => 8453
  await assert.rejects(run(j), /network/)
  client.getChainId = async () => 1
  client.getTransactionCount = async () => 1
  await assert.rejects(run(j), /previous transaction/)
  client.getTransactionCount = async () => 0
  client.getBalance = async () => 0n
  await assert.rejects(run(j), /gas/)
  assert.equal(wires.length, 0)
})
test('a provider refund creates a new order only up to the retry limit', async () => {
  const { j, client, run, saved, wires } = setup()
  j.forwarded = true
  await assert.rejects(run(j, true), /lost response/)
  await run(saved())
  client.getTransactionCount = async () => 1
  await run(saved(), true)
  assert.equal(parseTransaction(wires.at(-1)).nonce, 1)
  await assert.rejects(run(saved(), true), /Automatic retries stopped/)
})
