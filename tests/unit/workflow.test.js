import test from 'node:test'
import assert from 'node:assert/strict'
import {
  encodeEventTopics,
  parseAbiParameters,
  encodeAbiParameters,
  encodeFunctionData,
  zeroAddress,
} from 'viem'
import { fresh, unlock, lock, hasKeys } from '../../vault.js'
import {
  feeFor,
  netInput,
  entryPlan,
  payout,
  Entry,
  Payout,
  paid,
  received,
} from '../../route.js'
import { advance, validate, sequence } from '../../workflow.js'
import { claimData, bridgeAbi } from '../../ethereum.js'
import { bridge } from '../../engine.js'
import { keccak256 } from 'viem'
const j = {
  id: 'test',
  source: '0x' + '11'.repeat(20),
  dest: '0x' + '22'.repeat(20),
  payee: '0x' + '33'.repeat(20),
  octA: 'oct' + 'A'.repeat(44),
  octB: 'oct' + 'B'.repeat(44),
  ticket: '0x' + '04'.repeat(32),
  salt: '0x' + '05'.repeat(32),
  input: '1000000000',
  fee: '1000',
  minimum: '5000',
  deadline: 1920000000,
  floor: '4500',
  reserve: '200',
  funding: '50',
  step: 'entry',
  hashes: {},
}
test('fees from zero to the last spendable wei, no percentage cap', () => {
  assert.equal(feeFor(10n), 25000000n)
  assert.equal(netInput(100n, 5n), 95n)
  assert.equal(netInput(100n, 0n), 100n)
  assert.equal(netInput(100n, 6n), 94n)
  assert.equal(netInput(100n, 99n), 1n)
  assert.throws(() => netInput(100n, -1n))
  assert.throws(() => netInput(100n, 100n))
  assert.throws(() => netInput(100n, 101n))
  assert.throws(() => entryPlan({ ...j, payee: zeroAddress }))
  assert.equal(entryPlan(j).value, BigInt(j.input))
})
test('actual amount from authenticated order and bridge logs only', () => {
  const contractAddress = '0x' + 'aa'.repeat(20)
  const log = (address, abi, eventName, args, t, v) => ({
    address,
    topics: encodeEventTopics({ abi, eventName, args }),
    data: encodeAbiParameters(parseAbiParameters(t), v),
  })
  const receipt = {
    status: 'success',
    contractAddress,
    logs: [
      log(
        contractAddress,
        Entry.abi,
        'Order',
        { ticket: keccak256(j.ticket), payee: j.payee },
        'uint256,uint256',
        [6000n, 1000n],
      ),
      log(
        bridge,
        bridgeAbi,
        'BurnInitiated',
        { burnId: j.ticket, burner: contractAddress },
        'string,uint256,uint64',
        [j.octA, 6000n, 1n],
      ),
    ],
  }
  assert.equal(received(j, receipt), 6000n)
  assert.throws(() =>
    received(j, {
      ...receipt,
      logs: [...receipt.logs, receipt.logs[1]],
    }),
  )
  assert.throws(() => received({ ...j, fee: '1' }, receipt))
  assert.throws(() => received({ ...j, octA: j.octB }, receipt))
  const job = { ...j, net: '5800' }
  const dest = payout(job).address
  assert.notEqual(payout({ ...job, dest: j.source }).address, dest)
  assert.notEqual(payout({ ...job, floor: '1' }).address, dest)
  const r = {
    logs: [
      log(dest, Payout.abi, 'Paid', { recipient: j.dest }, 'uint256', [5000n]),
    ],
  }
  assert.equal(paid(job, r), 5000n)
  assert.throws(() => paid({ ...job, dest: j.source }, r))
})
test('relayer calldata binds recipient, epoch, leaf and amount', () => {
  const data = encodeFunctionData({
    abi: bridgeAbi,
    functionName: 'verifyAndMint',
    args: [
      11n,
      [1, 1, 1n, 1n, j.ticket, j.ticket, j.salt, j.dest, 6000n, 1n],
      [],
      2,
    ],
  })
  assert.equal(data.slice(0, 10), '0x5d5158ed')
  assert.equal(claimData(data, 11, j.dest, 6000n, 2).to, bridge)
  assert.throws(() => claimData(data, 11, j.source, 6000n, 2))
  assert.throws(() => claimData(data, 11, j.dest, 5999n, 2))
  assert.throws(() => claimData(data, 12, j.dest, 6000n, 2))
  assert.throws(() => claimData(data, 11, j.dest, 6000n, 3))
})
test('one signature restores the keys of its own swap only', async () => {
  const a = { ...j },
    b = { ...j, id: 'two' }
  const fake = async ({ seed }) => ({
    address: 'oct' + seed,
    kat: '38ef214f42fc92da82c20dc20374ad63',
  })
  const signature = '0x' + '12'.repeat(65)
  await fresh(a, signature, fake)
  await fresh(b, signature, fake)
  assert.equal(new Set([a.octA, a.octB, b.octA, b.octB]).size, 4)
  lock(a.id)
  assert(!hasKeys(a))
  await assert.rejects(unlock(a, 'not a signature', fake), /unusable/)
  await assert.rejects(unlock(a, '0x' + '13'.repeat(65), fake), /do not belong/)
  await assert.rejects(unlock({ ...a, id: 'two' }, signature, fake))
  assert(!hasKeys(a))
  await unlock(a, signature, fake)
  assert(hasKeys(a))
})
test('route state preserves the exact confirmed input', () => {
  const a = structuredClone(j)
  validate(a)
  assert.throws(() => validate({ ...a, octA: a.octB }))
  advance(a, {
    raw: '6000',
    net: '5800',
    target: payout({ ...a, net: '5800' }).address,
  })
  assert.throws(() => validate({ ...a, net: '5799' }))
  for (const s of sequence.slice(1, -1)) {
    assert.equal(a.step, s)
    advance(a)
  }
  assert.equal(a.step, 'done')
  assert.throws(() => advance(a))
})
import { pollDelay } from '../../workflow.js'
import { output, mint, rpc } from '../../octra.js'
test('scan quickly only while waiting for the private transfer', async () => {
  const send = { step: 'stealth', pending: { hash: 'abc', submitted: 1000 } }
  assert.equal(pollDelay(send, 3000), 2000)
  const incoming = {
    step: 'claim',
    confirmedAt: 1000,
    hashes: { stealth: 'abc' },
    sentEpoch: 30,
  }
  assert.equal(pollDelay(incoming, 60000), 2000)
  assert.equal(pollDelay(incoming, 61000), 5000)
  assert.equal(pollDelay(incoming, 121000), 9000)
  assert.equal(pollDelay({ ...incoming, detected: 2000 }, 3000), 9000)
  const previous = global.fetch
  const match = { tx_hash: 'abc', claimed: 0, amount_hash: 'keyed_output' }
  try {
    global.fetch = async (_, options) => {
      const [epoch, before] = JSON.parse(options.body).params
      assert.equal(epoch, 30)
      if (before === null)
        return Response.json({
          result: {
            outputs: [{ ...match, claimed: 1 }],
            has_more: true,
            next_before_id: '123',
          },
        })
      assert.equal(before, 123)
      return Response.json({ result: { outputs: [match], has_more: false } })
    }
    assert.deepEqual(await output(incoming), match)
  } finally {
    global.fetch = previous
  }
})

test('bridge trouble is a wait, unknown errors are not', async () => {
  const previous = global.fetch
  try {
    let message = 'Failure("epoch 5 is younger than 300 seconds")'
    global.fetch = async () =>
      Response.json({ error: { code: -32000, message } })
    await assert.rejects(mint({ epoch: 5 }), (e) => e.retry === true)
    message = 'Failure("epoch_get [5]: no result")'
    await assert.rejects(mint({ epoch: 5 }), (e) => e.retry === true)
    message = 'internal'
    await assert.rejects(mint({ epoch: 5 }), (e) => !e.retry)
  } finally {
    global.fetch = previous
  }
})

test('429 and 502 defer submission to the route without a blind retry', async () => {
  const previous = global.fetch
  try {
    for (const status of [429, 502]) {
      let calls = 0
      global.fetch = async () => {
        calls++
        return new Response(null, { status })
      }
      await assert.rejects(rpc('octra_submit', [{}]), (e) => e.retry === true)
      assert.equal(calls, 1)
    }
  } finally {
    global.fetch = previous
  }
})

test('a node that asks to retry is asked again, a submission is not', async () => {
  const previous = global.fetch
  const message = 'committed state changed during read; retry'
  let calls = 0
  try {
    global.fetch = async () =>
      Response.json(
        ++calls === 1 ? { error: { code: 1, message } } : { result: 7 },
      )
    assert.equal(await rpc('octra_transaction', ['x']), 7)
    assert.equal(calls, 2)
    calls = 0
    await assert.rejects(rpc('octra_submit', [{}]), (e) => e.retry === true)
    assert.equal(calls, 1)
    global.fetch = async () =>
      Response.json({ error: { code: 1, message: 'invalid nonce' } })
    await assert.rejects(rpc('octra_submit', [{}]), (e) => !e.retry)
  } finally {
    global.fetch = previous
  }
})
