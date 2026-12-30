import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import {
  encodeEventTopics,
  parseAbiParameters,
  encodeAbiParameters,
  keccak256,
  toHex,
  zeroAddress,
  encodeFunctionData,
  parseTransaction,
} from 'viem'
import {
  Entry,
  Payout,
  entryPlan,
  payout,
  proxy,
  settleFor,
} from '../../route.js'
import { bridgeAbi } from '../../ethereum.js'
import { bridge, token } from '../../engine.js'
const encode = (params, ...values) =>
  encodeAbiParameters(parseAbiParameters(params), values)
const log = (address, abi, eventName, args, t, v) => ({
  address,
  topics: encodeEventTopics({ abi, eventName, args }),
  data: encode(t, ...v),
  transactionIndex: '0x0',
  blockNumber: '0x10',
  logIndex: '0x0',
})
const addr = (i) => '0x' + String(i).repeat(40)
const hash = (i) => '0x' + String(i).repeat(64)
const chain = 'octra-mainnet'
test('operator only funds the verified route, uses one nonce per stage and never signs caller calldata', async () => {
  const actual = global.fetch
  const clock = Date.now
  let credited = false,
    lost,
    expectedHash,
    j,
    priceCalls = 0
  const broadcasts = [],
    topups = []
  const answers = (method, params) => {
    switch (method) {
      case 'octra_recommendedFee':
        return { minimum: '1000', recommended: '5000' }
      case 'octra_balance':
        return {
          nonce: '0',
          pending_nonce: '0',
          balance_raw: credited ? '1000000' : '0',
        }
      case 'octra_runtimeVersion':
        return {
          chain_id: chain,
          tx_signing: { mode: 'opening', domain: chain },
        }
      case 'octra_submit':
        if (!lost) {
          lost = params[0]
          throw Error('simulated outage')
        }
        assert.deepEqual(params[0], lost)
        topups.push(params[0])
        return { tx_hash: expectedHash }
      case 'octra_transaction':
        if (topups.length < 2) return null
        return { status: 'confirmed', epoch: '10' }
      case 'contract_call':
        return { result: '0' }
      case 'eth_getCode':
        return params[0].toLowerCase() === proxy
          ? '0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3'
          : '0x'
      case 'eth_getBalance':
        if (
          gas === 0x40000n &&
          params[1] === 'pending' &&
          broadcasts.length === 1
        )
          return '0x0'
        return toHex(credited ? 10n ** 18n : 0n)
      case 'eth_blockNumber':
        return '0x20'
      case 'eth_gasPrice':
        priceCalls++
        return toHex(gas)
      case 'eth_chainId':
        return '0x1'
      case 'eth_estimateGas':
        return '0x50000'
      case 'eth_getTransactionCount':
        return toHex(
          params[1] === 'latest'
            ? 0
            : new Set(broadcasts.map((b) => b.nonce ?? 0)).size,
        )
      case 'eth_sendRawTransaction':
        broadcasts.push(parseTransaction(params[0]))
        return keccak256(params[0])
      case 'eth_call':
        return params[0].to.startsWith('0xbd21')
          ? encode(
              'address,address,uint24,int24,address',
              zeroAddress,
              token,
              3000,
              60,
              '0x890681CfF5AD2069F020027f41f5f68F6a292000',
            )
          : encode(
              'uint256,uint256',
              // The price now, and 25 blocks earlier.
              params[1] === '0x1f' ? sale : 10000000n,
              100000n,
            )
      case 'eth_getTransactionByHash':
        return {
          from: j.source,
          to: null,
          input: entryPlan(j).data,
          value: toHex(BigInt(j.input)),
          blockNumber: '0x10',
          type: '0x0',
        }
      case 'eth_getTransactionReceipt': {
        if (params[0] === dropped) return null
        const contractAddress = addr(9)
        const logs =
          params[0] === j.entry
            ? [
                log(
                  contractAddress,
                  Entry.abi,
                  'Order',
                  { ticket: keccak256(j.ticket), payee: j.payee },
                  'uint256,uint256',
                  [1000000000n, BigInt(j.fee)],
                ),
                log(
                  bridge,
                  bridgeAbi,
                  'BurnInitiated',
                  { burnId: hash(5), burner: contractAddress },
                  'string,uint256,uint64',
                  [j.octA, 1000000000n, 1n],
                ),
              ]
            : [
                log(
                  j.target,
                  Payout.abi,
                  'Paid',
                  { recipient: j.intent?.address || j.dest },
                  'uint256',
                  [490000000000000000n],
                ),
              ]
        return {
          status: '0x1',
          gasUsed: '0x40000',
          effectiveGasPrice: '0x10000',
          blockNumber: '0x10',
          contractAddress,
          logs,
        }
      }
      case 'bridgeHeader':
        return { message_count: 2 }
      case 'bridgeClaimCalldata':
        return {
          calldata: encodeFunctionData({
            abi: bridgeAbi,
            functionName: 'verifyAndMint',
            args: [
              11n,
              [
                1,
                1,
                1n,
                1n,
                hash(3),
                hash(4),
                hash(5),
                params[1] ? j.target : addr(8),
                BigInt(j.net),
                1n,
              ],
              [],
              params[1],
            ],
          }),
        }
      default:
        throw Error(method)
    }
  }
  let holdEstimate
  let sale = 8000000n
  let unknownHeader = true,
    dropped = null,
    gas = 0x10000n
  global.fetch = async (url, options) => {
    const { id, method, params } = JSON.parse(options.body)
    if (method === 'eth_estimateGas' && holdEstimate) await holdEstimate()
    if (method === 'eth_estimateGas' && unknownHeader)
      return Response.json({
        jsonrpc: '2.0',
        id,
        error: { code: 3, message: 'execution reverted', data: '0xa2ad39b9' },
      })
    return Response.json({
      jsonrpc: '2.0',
      id,
      result: answers(method, params),
    })
  }
  const saved = { ...process.env }
  try {
    Object.assign(process.env, {
      VEIL_DB: ':memory:',
      SPONSOR_ETH_KEY: toHex(randomBytes(32)),
      SPONSOR_OCT_SEED: randomBytes(32).toString('base64'),
      ENABLE_MAINNET: 'yes',
      FEE_ADDRESS: addr(4),
      ETH_RPC: 'https://fixture.invalid',
    })
    const {
      enqueue,
      quote,
      allowed,
      feesFor,
      replacementFees,
      purgeSettled,
      activeReserves,
    } = await import('../../service.mjs')
    const legacy = {
      nonce: 1,
      gas: 120000n,
      maxFeePerGas: 900n,
      maxPriorityFeePerGas: 31n,
    }
    assert.throws(
      () => replacementFees(300n, legacy, 40000000n, 2),
      (err) => err.retry === true,
    )
    const capped = replacementFees(300n, legacy, 40000000n, 1)
    assert(capped.maxFeePerGas * legacy.gas <= 40000000n)
    const cap = 5000000n
    const limit = 600000n
    assert(feesFor(7n, limit, cap).maxFeePerGas * limit <= cap)
    assert.throws(
      () =>
        feesFor(7n, limit, cap, { maxFeePerGas: 8n, maxPriorityFeePerGas: 1n }),
      /gas went up/,
    )
    const { DatabaseSync } = await import('node:sqlite')
    const tmp = new DatabaseSync(':memory:')
    for (const table of [
      'attempts',
      'jobs',
      'quotes',
      'settled_at',
      'promised',
    ])
      tmp.exec('CREATE TABLE ' + table + '(ticket TEXT, at INTEGER)')
    tmp.exec(
      "INSERT INTO settled_at VALUES('settled',0),('open',0),('recent',1000000000); INSERT INTO promised VALUES('open',0); INSERT INTO quotes VALUES('settled',0),('open',0),('recent',0),('unknown',0)",
    )
    for (const table of ['jobs', 'attempts'])
      tmp.exec('INSERT INTO ' + table + " VALUES('settled',0)")
    purgeSettled(tmp, 31 * 86400000)
    assert.deepEqual(
      tmp
        .prepare('SELECT ticket FROM quotes ORDER BY ticket')
        .all()
        .map((row) => row.ticket),
      ['open', 'recent', 'unknown'],
    )
    for (const table of ['attempts', 'jobs', 'settled_at']) {
      assert.equal(
        tmp
          .prepare(
            'SELECT count(*) n FROM ' + table + " WHERE ticket='settled'",
          )
          .get().n,
        0,
      )
    }
    assert.equal(tmp.prepare('SELECT count(*) n FROM promised').get().n, 1)
    tmp.exec(
      "ALTER TABLE promised ADD COLUMN eth TEXT; ALTER TABLE promised ADD COLUMN oct TEXT; ALTER TABLE quotes ADD COLUMN bound TEXT; UPDATE quotes SET bound='bound' WHERE ticket='open'",
    )
    assert.equal(activeReserves(tmp, 3600000).length, 1)
    assert.equal(activeReserves(tmp, 86400001).length, 0)
    tmp.exec('UPDATE promised SET at=86400002')
    assert.equal(activeReserves(tmp, 86400003).length, 1)
    tmp.close()
    // One address cannot flood the service, and does not affect another.
    const asks = (ip, n, at) =>
      Array.from({ length: n }, () => allowed(ip, '/service/prepare', at))
    assert.equal(asks('1.1.1.1', 9, 1000).filter(Boolean).length, 6)
    assert.equal(asks('2.2.2.2', 1, 1000)[0], true)
    assert.equal(asks('1.1.1.1', 1, 901001)[0], true)
    assert.equal(allowed(undefined, '/service/prepare'), true)
    assert.equal(allowed('1.1.1.1', '/service/ready'), true)
    await assert.rejects(quote(), /balance is too low/)
    credited = true
    priceCalls = 0
    const quotes = await Promise.all(
      Array.from({ length: 1000 }, () => quote()),
    )
    assert.equal(new Set(quotes.map((q) => q.ticket)).size, 1000)
    assert.equal(priceCalls, 1)
    assert.equal(topups.length + broadcasts.length, 0)
    j = {
      ...quotes[0],
      v: process.env.TEST_INTENT ? 3 : 2,
      ...(process.env.TEST_INTENT && {
        intent: { address: addr(8), min: '9000000', until: 2000000000 },
      }),
      atMarket: true,
      entry: hash(1),
      source: addr(2),
      dest: addr(3),
      salt: hash(7),
      octA: 'oct' + 'A'.repeat(44),
      octB: 'oct' + 'B'.repeat(44),
      input: '500000000000000000',
      minimum: '995000000',
      floor: '485000000000000000',
      epoch: 11,
    }
    j.net = String(1000000000n - BigInt(j.reserve))
    j.target = payout(j).address
    assert(j.enabled)
    assert.equal(j.fee, String(2500000n * 65536n))
    assert.equal(j.payee, addr(4))
    assert.equal(BigInt(j.funding) % 50000n, 0n)
    assert.equal(j.topupFee, '10000')
    credited = false
    await assert.rejects(
      enqueue({ ...j, funding: '1', step: 'fund' }),
      /terms were changed/,
    )
    await assert.rejects(enqueue({ ...j, step: 'fund' }), /operator balance/)
    assert.equal(topups.length, 0)
    credited = true
    await assert.rejects(enqueue({ ...j, fee: '1', step: 'fund' }))
    for (const step of ['fund', 'mint', 'deploy', 'settle']) {
      const command = { ...j, step, data: '0xdeadbeef' }
      if (step === 'fund') {
        await assert.rejects(enqueue({ ...command }), /simulated outage/)
        const pending = await enqueue({ ...command })
        expectedHash = pending.hash
        assert.equal(pending.confirmed, false)
        assert.equal(topups.length, 0)
        Date.now = () => clock() + 31000
      }
      if (step === 'mint') {
        await assert.rejects(enqueue({ ...command }), (e) => e.retry === true)
        assert.equal(broadcasts.length, 0)
        unknownHeader = false
      }
      if (step === 'settle') {
        if (j.v === 3)
          await assert.rejects(
            enqueue({ ...command, intent: { ...j.intent, address: addr(9) } }),
            /already used/,
          )
        await assert.rejects(enqueue({ ...command }), /moving fast/)
        await assert.rejects(
          enqueue({ ...command, atMarket: false }),
          /already used|terms/,
        )
        sale = 10000000n
      }
      if (step === 'deploy') {
        const entered = Promise.withResolvers(),
          release = Promise.withResolvers()
        holdEstimate = () => {
          entered.resolve()
          return release.promise
        }
        const slow = enqueue({ ...command })
        await Promise.race([
          entered.promise,
          slow.then(() => assert.fail('expected gas estimation')),
        ])
        let timeout
        try {
          const checked = await Promise.race([
            enqueue({ ...j, step: 'mint' }),
            new Promise((_, reject) => {
              timeout = setTimeout(
                () => reject(Error('status blocked behind deploy')),
                3000,
              )
            }),
          ])
          assert(checked.confirmed)
        } finally {
          clearTimeout(timeout)
          holdEstimate = null
          release.resolve()
        }
        assert.equal((await slow).confirmed, false)
        assert((await enqueue({ ...command })).confirmed)
        continue
      }
      const [a, b] = await Promise.all([
        enqueue({ ...command }),
        enqueue({ ...command }),
      ])
      assert.equal(a.hash, b.hash)
      assert.equal(a.confirmed, false)
      if (step === 'mint') {
        // The network dropped it and gas went up four times.
        dropped = a.hash
        const soon = await enqueue({ ...command })
        assert.equal(soon.hash, a.hash)
        assert.equal(broadcasts.length, 1)
        gas *= 4n
        const before = Date.now
        Date.now = () => before() + 60000
        const again = await enqueue({ ...command })
        assert.notEqual(again.hash, a.hash)
        assert.equal(broadcasts.length, 2)
        const [x, y] = broadcasts
        assert.equal(x.nonce ?? 0, y.nonce ?? 0)
        assert.equal(x.data, y.data)
        assert.equal(x.to, y.to)
        assert(y.maxFeePerGas > x.maxFeePerGas)
        assert(y.maxFeePerGas * y.gas <= 2n * BigInt(j.fee))
        gas /= 4n
        // A late receipt of either version finishes the step.
        const late = await enqueue({ ...command })
        assert.deepEqual(late, { hash: again.hash, confirmed: true })
        broadcasts.shift()
      }
      if (step === 'fund') {
        Date.now = () => clock() + 63000
        const resubmitted = await enqueue({ ...command })
        assert.equal(resubmitted.confirmed, false)
        assert.deepEqual(topups[0], topups[1])
      }
      const done = await enqueue({ ...command })
      assert(done.confirmed)
      if (step === 'fund')
        await assert.rejects(
          enqueue({ ...command, octB: 'oct' + 'C'.repeat(44) }),
        )
    }
    assert.equal(topups.length, 2)
    assert.equal(topups[0].to_, j.octB)
    assert.equal(topups[0].amount, j.funding)
    assert.equal(broadcasts.length, 3)
    assert.deepEqual(
      broadcasts.map((tx) => tx.to.toLowerCase()),
      [bridge, proxy, j.target.toLowerCase()],
    )
    assert.deepEqual(
      broadcasts.map((tx) => tx.nonce ?? 0),
      [0, 1, 2],
    )
    // The price is far below the minimum. The relay still pays out, 2% under a
    // fresh quote, and refuses while the price is collapsing.
    assert.equal(broadcasts[2].data, settleFor(j, 9800000n).data)
  } finally {
    Date.now = clock
    global.fetch = actual
    for (const k of [
      'VEIL_DB',
      'SPONSOR_ETH_KEY',
      'SPONSOR_OCT_SEED',
      'ENABLE_MAINNET',
      'FEE_ADDRESS',
      'ETH_RPC',
    ])
      if (k in saved) process.env[k] = saved[k]
      else delete process.env[k]
  }
})
