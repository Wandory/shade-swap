import test from 'node:test'
import assert from 'node:assert/strict'
import { amount, feeModel, capacity, token, estimate } from '../../engine.js'
test('integer wei and invalid values', () => {
  assert.equal(amount('0,000000000000000001'), 1n)
  for (const x of ['', '-1', '1e9', '0.0000000000000000001', 'abc'])
    assert.equal(amount(x), 0n)
  assert.equal(feeModel(amount('1')), 994009000000000000n)
})
const values = [1000n, 200n, 900n, 10n, 500n, 150n, 400n, 10n, false, token]
test('UTC rollover, pause, separate capacities and limits', () => {
  assert(capacity(values, 10n, 101n, 99n).reason)
  assert(capacity(values, 10n, 100n, 101n).reason)
  assert(!capacity(values, 11n, 200n, 150n).reason)
  assert(capacity(values, 11n, 200n, 151n).reason)
  assert(capacity(values.with(8, true), 11n, 20n, 20n).reason)
  assert.throws(() => capacity(values.with(9, 'bad'), 11n, 20n, 20n))
})
test('same snapshot and OCT reserve on return', async () => {
  const client = {
    getBlockNumber: async () => 123n,
    getBlock: async () => ({ timestamp: 864000n }),
    multicall: async () => values,
    readContract: async () => [
      '0x0000000000000000000000000000000000000000',
      token,
      3000,
      60,
      '0x890681cff5ad2069f020027f41f5f68f6a292000',
    ],
    simulateContract: async ({ blockNumber, args: [[key, buy, x]] }) => {
      assert.equal(blockNumber, 122n)
      // The tiny amount that measures the price impact.
      if (x === 10n ** 14n) return { result: [10n ** 13n, 1n] }
      if (x === 10n ** 13n) return { result: [994n * 10n ** 11n, 1n] }
      assert.equal(x, buy ? 1000n : 95n)
      return { result: [buy ? 100n : 930n, 1n] }
    },
  }
  const r = await estimate(client, 1000n, 5n)
  assert.equal(r.output, 930n)
  // 1000 at the tiny price would give 95 OCT and 944 back. 930 is 1.48% less.
  assert(Math.abs(r.impact - 1.48) < 0.1)
  assert(Math.abs(r.poolFee - 0.6) < 0.01)
  await assert.rejects(estimate(client, 1000n, 100n))
})
