import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keccak256, parseTransaction } from 'viem'
import { depositReserve, spendable, sendBack } from '../../deposit.js'
import { lpSnapshot } from '../../lp-snapshot.mjs'
import { orderExpiry } from '../../intents.js'
import { localMetrics } from '../../analytics.js'
import { routeSteps } from '../../steps.js'

test('gas preview agrees with execution and a return spends exactly the balance', async () => {
  const balance = 10n ** 17n,
    price = 10n ** 9n
  assert.equal(spendable(balance, price) + depositReserve(price), balance)
  const dest = '0x' + '11'.repeat(20),
    key = '0x' + '32'.repeat(32)
  let sent
  const c = {
    getBalance: async () => balance,
    getGasPrice: async () => price,
    getCode: async () => undefined,
    getTransactionCount: async () => 1,
    sendRawTransaction: async ({ serializedTransaction: w }) => {
      sent = parseTransaction(w)
      return keccak256(w)
    },
    waitForTransactionReceipt: async () => ({ status: 'success' }),
  }
  await assert.rejects(sendBack(key, c, dest, 1n), /Gas changed/)
  assert.equal(sent, undefined)
  await sendBack(key, c, dest)
  assert.equal(sent.to, dest)
  assert.equal(sent.value + sent.gas * sent.gasPrice, balance)
  c.getTransactionCount = async ({ blockTag }) => (blockTag ? 2 : 1)
  await assert.rejects(sendBack(key, c, dest), /pending/)
})
test('payment closes at the earliest provider limit', () => {
  const req = { deadline: '2026-01-03T00:00:00Z' },
    q = {
      deadline: '2026-01-02T00:00:00Z',
      timeWhenInactive: '2026-01-01T00:00:00Z',
    }
  assert.equal(orderExpiry(req, q), Date.parse(q.timeWhenInactive))
  delete q.timeWhenInactive
  assert.equal(orderExpiry(req, q), Date.parse(q.deadline))
})
test('LP requests share one slow read and ignore duplicate position logs', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1000 })
  const log = {
    args: { id: 1n, ethUsed: 10n ** 16n, tokensUsed: 20n, liquidity: 10n },
    blockNumber: 1n,
  }
  let reads = 0
  const read = lpSnapshot(
    {
      getBlockNumber: async () => 13n,
      getBalance: async () => 10n ** 15n,
      getLogs: async () => {
        reads++
        return [log, log]
      },
      readContract: async ({ functionName: n }) =>
        n === 'getSlot0' ? [1n << 96n] : 0n,
    },
    { start: 1n, batch: '0.03' },
  )
  const a = read()
  t.mock.timers.tick(130000)
  assert.equal(a, read())
  const result = JSON.parse(await a)
  assert.equal(reads, 1)
  assert.equal(result.total, '0.011')
  assert.equal(result.batch, '0.03')
  assert.equal(result.positions.length, 1)
})
test('local service fees exclude LP funding', () => {
  const store = {
    'veil.v4.sample': JSON.stringify({
      paid: '1',
      step: 'done',
      fee: '7500000000000000',
      input: '1000000000000000000',
      vault: 'test',
    }),
    getItem(k) {
      return this[k]
    },
  }
  assert.equal(localMetrics(store, () => 1).fees, 0.0025)
})
test('return path skips unused private steps and flags expired orders', () => {
  const rows = routeSteps({ job: { back: true, step: 'lock', hashes: {} } })
  assert(!rows.some((r) => r.text.includes('Private transfer')))
  assert.equal(
    routeSteps({ entry: { status: 'EXPIRED', created: true } }).find((r) =>
      r.text.includes('expired'),
    ).state,
    'blocked',
  )
})
