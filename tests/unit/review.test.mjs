import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keccak256, parseTransaction } from 'viem'
import { depositReserve, spendable, sendBack } from '../../deposit.js'
import { lpBatch } from '../../lp-config.js'
import { lpSnapshot } from '../../lp-snapshot.mjs'
import { orderExpiry, followPayout, incomingOrder } from '../../intents.js'
import { recover } from '../../recovery.js'
import { payout } from '../../route.js'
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
test('LP signer and snapshot use the same decimal threshold', () => {
  assert.deepEqual(lpBatch('0.0300'), { wei: 30000000000000000n, eth: '0.03' })
  for (const batch of [
    '1e-2',
    '0.0000000000000000001',
    '0.100000000000000001',
    '0.0',
    '',
  ]) {
    assert.throws(() => lpBatch(batch))
    assert.throws(() => lpSnapshot({}, { batch }))
  }
  assert.throws(() => lpSnapshot({}, { address: 'bad' }))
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

function storage() {
  return {
    getItem(k) {
      return this[k] ?? null
    },
    setItem(k, v) {
      this[k] = v
    },
    removeItem(k) {
      delete this[k]
    },
  }
}
test('status outage after payment deadline cannot manufacture expiry', async () => {
  for (const status of ['SUCCESS', 'REFUNDED']) {
    const store = storage()
    const req = {
      recipient: 'dest',
      destinationAsset: 'asset',
      deadline: new Date(Date.now() - 120000).toISOString(),
    }
    const q = { depositAddress: 'address', deadline: req.deadline }
    const j = {
      id: 'mock',
      forwarded: true,
      hashes: {},
      order: { id: 'out', req, q },
    }
    store['veil.v4.mock'] = '{}'
    let calls = 0
    const states = []
    await followPayout(
      j,
      (s) => states.push(s),
      async () => {
        if (!calls++) throw Error('offline')
        return {
          status: calls === 2 ? 'PENDING_DEPOSIT' : status,
          quoteResponse: { quote: q, quoteRequest: req },
        }
      },
      store,
      async () => assert(calls < 4),
    )
    assert.deepEqual(states, ['PENDING_DEPOSIT', status])
    assert.equal(store['veil.status.out'], status)
  }
})
test('resume prioritizes a paid order before newer manual deposits', () => {
  const store = storage()
  for (const [id, created, sent] of [
    ['old', 1, false],
    ['paid', 2, true],
    ['new', 3, false],
  ])
    store['veil.near.' + id] = JSON.stringify({
      id,
      created,
      sent,
      a: { blockchain: 'btc' },
      q: {},
      req: {},
      plan: { stage: 'in' },
    })
  assert.equal(incomingOrder(store, 100).id, 'paid')
  delete store['veil.near.paid']
  assert.equal(incomingOrder(store, 100).id, 'new')
})
test('existing code cannot finish a pending token recovery, even at deploy step', async () => {
  const j = {
    v: 2,
    dest: '0x' + '11'.repeat(20),
    salt: '0x' + '22'.repeat(32),
    net: '100',
    floor: '1',
    step: 'deploy',
    hashes: {},
    recoverHash: '0x' + '33'.repeat(32),
    recoveryKind: 'recover',
  }
  j.target = payout(j).address
  const c = {
    getTransactionReceipt: async () => null,
    getTransaction: async () => null,
    getCode: async () => '0x6001',
    getLogs: async () => [],
    getBlockNumber: async () => 200n,
  }
  await recover(j, c, null, () => {})
  assert.equal(j.step, 'deploy')
  assert.ok(j.recoverHash)
  j.recoverLost = 30
  await assert.rejects(
    recover(j, c, null, () => {}),
    /Confirmation unavailable/,
  )
  assert.ok(j.recoverHash)
  await recover(j, c, null, () => {}, true)
  assert.equal(j.recoverHash, null)
  assert.equal(j.recoverLost, 0)
})
import { nativeReserve } from '../../holdings.js'
test('Max on Base and Optimism includes L1 fees in the reserve', async () => {
  for (const [network, chain] of [
    ['base', '0x2105'],
    ['op', '0xa'],
  ]) {
    const provider = {
      request: async ({ method }) => {
        if (method === 'eth_chainId') return chain
        if (method === 'eth_gasPrice') return '0x2'
        if (method === 'eth_estimateGas') return '0x5208'
        if (method === 'eth_call') return '0x' + '64'.padStart(64, '0')
        throw Error(method)
      },
    }
    assert.equal(
      await nativeReserve(provider, network, '0x' + '12'.repeat(20), 1000000n),
      84200n,
    )
  }
})
test('unpaid manual orders expire but a detected payment remains trackable', () => {
  const store = storage()
  const deadline = new Date(5000).toISOString()
  store['veil.near.old'] = JSON.stringify({
    id: 'old',
    a: { blockchain: 'btc' },
    req: { deadline },
    q: { deadline },
    created: 1,
    plan: { stage: 'in' },
  })
  assert.equal(incomingOrder(store, 6000), undefined)
  store['veil.status.old'] = 'PROCESSING'
  assert.equal(incomingOrder(store, 6000).id, 'old')
})
test('delegated and contract addresses require a successful return simulation', async () => {
  let simulated, tx
  const client = {
    getBalance: async () => 1000000000n,
    getGasPrice: async () => 100n,
    getCode: async () => '0xef0100' + '21'.repeat(20),
    estimateGas: async () => 40000n,
    call: async (args) => {
      simulated = args
    },
    getTransactionCount: async () => 0,
    sendRawTransaction: async ({ serializedTransaction: w }) => {
      tx = parseTransaction(w)
      return keccak256(w)
    },
    waitForTransactionReceipt: async () => ({ status: 'success' }),
  }
  const key = '0x' + '33'.repeat(32),
    to = '0x' + '12'.repeat(20)
  await sendBack(key, client, to)
  assert.equal(simulated.to, tx.to)
  assert.equal(simulated.value, tx.value)
  assert.equal(tx.gas, 48000n)
  client.call = async () => {
    throw Error('Recipient rejected transfer')
  }
  await assert.rejects(sendBack(key, client, to), /rejected/)
})
