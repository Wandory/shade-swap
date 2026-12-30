import test from 'node:test'
import assert from 'node:assert/strict'
import { planTopup, planOct } from '../../topup.js'
import { feeFor } from '../../route.js'
const gasPrice = 50000000n,
  fee = feeFor(gasPrice)
const plan = (collected, relay, extra) =>
  planTopup({
    collected: fee * collected,
    relay: fee * relay,
    fee,
    gasPrice,
    batch: 100,
    target: 200,
    ...extra,
  })
test('fees move in batches, not one by one', () => {
  for (const n of [0n, 1n, 50n, 99n]) assert.equal(plan(n, 60n).send, 0n)
  const full = plan(100n, 60n)
  assert(full.send > fee * 99n && full.send < fee * 100n)
})
test('a low relay is refilled earlier, but never for a few users', () => {
  assert.equal(plan(9n, 5n).send, 0n)
  assert(plan(10n, 5n).send > 0n)
})
test('an almost empty relay gets whatever was collected', () => {
  assert(plan(1n, 2n).send > (fee * 9n) / 10n)
  assert.equal(plan(1n, 3n).send, 0n)
  assert.equal(plan(0n, 0n).send, 0n)
  // But never a transfer that mostly pays for its own gas.
  const dust = planTopup({
    collected: 21000n * gasPrice * 8n,
    relay: 0n,
    fee,
    gasPrice,
    batch: 100,
    target: 200,
  })
  assert.equal(dust.send, 0n)
})
test('the relay never holds more than the target', () => {
  assert.equal(plan(1000n, 150n).send, fee * 50n)
  assert.equal(plan(1000n, 200n).send, 0n)
  assert.equal(plan(1000n, 500n).send, 0n)
})

const buy = (extra) =>
  planOct({
    oct: 2000000n,
    low: 5000000n,
    want: 50000000n,
    collected: 10n ** 16n,
    gasPrice: 100000000n,
    lastBuy: 0,
    now: 10 ** 12,
    rate: 90000n * 10n ** 6n,
    largest: 5n * 10n ** 15n,
    ...extra,
  }).spend
test('OCT is bought in one batch, only when it runs low', () => {
  assert.equal(buy({ oct: 5000000n }), 0n)
  // 48 OCT at 90000 OCT per ETH.
  assert.equal(buy({}), (48n * 10n ** 18n) / 90000n)
})
test('a purchase respects its limits', () => {
  const now = 10 ** 12
  assert.equal(buy({ lastBuy: now - 5 * 3600000 }), 0n)
  assert(buy({ lastBuy: now - 7 * 3600000 }) > 0n)
  assert.equal(buy({ rate: 1000n * 10n ** 6n }), 5n * 10n ** 15n)
  assert.equal(buy({ collected: 10n ** 14n }), 0n)
  // It never touches the ETH set aside for its own gas.
  const collected = 6n * 10n ** 14n
  assert(buy({ collected }) <= collected - 450000n * 300000000n)
  assert.equal(buy({ rate: 0n }), 0n)
})
