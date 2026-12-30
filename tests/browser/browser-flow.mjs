// Entirely offline except the local static build. Wallet, proofs and both chains are test doubles.
import { launch } from './browser.mjs'
import {
  encodeEventTopics,
  encodeFunctionData,
  recoverTransactionAddress,
  parseTransaction,
  parseAbiParameters,
  encodeAbiParameters,
  keccak256,
  toHex,
  zeroAddress,
  erc20Abi,
} from 'viem'
import { Entry, Payout, entryPlan, payout, proxy } from '../../route.js'
import { bridgeAbi } from '../../ethereum.js'
import { bridge, token } from '../../engine.js'
import assert from 'node:assert/strict'
const browser = await launch()
const page = await browser.newPage()
async function checkStepAlignment() {
  const points = await page.evaluate(() =>
    Array.from(
      document.querySelectorAll('.board .stepList li > span:first-child'),
      (mark) => {
        const { x, y } = mark.getBoundingClientRect()
        return { x, y }
      },
    ),
  )
  const half = Math.ceil(points.length / 2)
  assert(points[half].x > points[0].x)
  for (let i = half; i < points.length; i++)
    assert.equal(
      points[i].y,
      points[i - half].y,
      'Aligned route step ' + (i + 1),
    )
}
const origin = process.env.URL || 'http://127.0.0.1:4173'
page.setDefaultTimeout(15000)
const source = '0x' + '11'.repeat(20),
  dest = '0x' + '22'.repeat(20),
  payee = '0x' + '33'.repeat(20)
const hash = (i) => '0x' + String(i).repeat(64)
const log = (address, abi, eventName, args, t, v) => ({
  address,
  topics: encodeEventTopics({ abi, eventName, args }),
  data: encodeAbiParameters(parseAbiParameters(t), v),
  transactionIndex: '0x0',
  blockNumber: '0x10',
  logIndex: '0x0',
})
let scans = 0,
  hold = false
const order = () =>
  page.evaluate(() =>
    JSON.parse(
      localStorage[
        Object.keys(localStorage).find((k) => k.startsWith('veil.v4.'))
      ],
    ),
  )
const encode = (params, ...values) =>
  encodeAbiParameters(parseAbiParameters(params), values)
// SHOTS=folder saves screenshots of the review, progress and result.
const shot = async (name) => {
  if (!process.env.SHOTS) return
  await page.waitForTimeout(400)
  await page.screenshot({ path: process.env.SHOTS + '/' + name + '.png' })
}
const collect = process.env.OUTAGE === 'collect'
// OUTAGE=return: the swap was left alone before the private part.
const comeBack = process.env.OUTAGE === 'return'
const outage = collect ? 'price' : comeBack ? 'start' : process.env.OUTAGE
let mined = false,
  sped = false
const refuse = ({ data }) =>
  outage === 'price' &&
  data?.includes('11da60b4') &&
  !data.includes('settleFor')
// FROM=base starts with a token on another network: one signature and one
// payment, then everything else runs from the one-time wallet.
const arb = process.env.TO === 'arb'
const toBase = process.env.FROM === 'hood'
const toBitcoin = process.env.TO === 'btc'
const fromBase = process.env.FROM === 'base' || toBase
let entryHash = hash(1),
  payer = source,
  rate = '1790000000000000',
  raws = [],
  collapse = false,
  stall = false,
  clickOrder
const seen = [],
  submitted = new Set()
// FLAKY=1: nodes and the service fail on a third of all requests, in turn with a
// node error, a server error and a dropped connection.
const flaky = !!process.env.FLAKY
let chance = Number(process.env.FLAKY) || 1,
  failures = 0
const trouble = async (r) => {
  if (!flaky || !rolling) return false
  // Repeatable, but not in step with the page's own request pattern.
  chance = Number((BigInt(chance) * 1103515245n + 12345n) % 2147483648n)
  if (chance / 2147483648 > 1 / 3) return false
  const kind = failures++ % 3
  if (kind === 2) await r.abort()
  else
    await r.fulfill({
      status: kind ? 502 : 200,
      headers: { 'Access-Control-Allow-Origin': '*' },
      json: {
        jsonrpc: '2.0',
        id: 1,
        error: {
          code: -32000,
          message: 'committed state changed during read; retry',
        },
      },
    })
  return true
}
let rolling = false
const keyed = new Set(),
  balances = new Map(),
  sentBy = new Map(),
  parts = {}
const oct = async ({ method, params }) => {
  const address = params[0]
  if (method === 'contract_call') return { result: '0' }
  if (method === 'octra_balance')
    return {
      nonce: sentBy.get(address) || 0,
      pending_nonce: sentBy.get(address) || 0,
      balance_raw: '2000000000',
    }
  if (method === 'octra_pvacMigrationStatus')
    return {
      key_class: 'missing',
      address,
      proof_math: 'wide',
      proof_key: true,
      wallet_entry: { domain: 'octra-mainnet', chain_id: 'octra-mainnet' },
    }
  if (method === 'octra_runtimeVersion') return {}
  if (method === 'octra_recommendedFee')
    return { minimum: '1000', recommended: '5000' }
  if (method === 'octra_publicKey') return { public_key: 'pk' }
  if (method === 'octra_pvacPubkey')
    return { pvac_pubkey: keyed.has(address) ? 'key:' + address : null }
  if (method === 'octra_encryptedBalance')
    return { cipher: balances.get(address) || '0' }
  if (method === 'octra_submit') {
    if (!submitted.has(address.testHash)) {
      seen.push(address.op_type)
      if (address.op_type === 'key_switch') keyed.add(address.from)
      sentBy.set(address.from, (sentBy.get(address.from) || 0) + 1)
      // As on the node: a new wallet's balance is the first cipher it gets.
      if (['encrypt', 'claim'].includes(address.op_type))
        balances.set(address.from, address.cipher)
      parts[address.op_type] = address
    }
    submitted.add(address.testHash)
    return { tx_hash: address.testHash }
  }
  // Only what really reached the node can be confirmed.
  if (
    method === 'octra_transaction' &&
    (!submitted.has(params[0]) || (hold && seen.length > 2))
  )
    return null
  if (method === 'octra_transaction')
    return { status: 'confirmed', epoch: '123' }
  if (method === 'octra_stealthOutputsPage' && ++scans < 3)
    return { outputs: [], has_more: false }
  if (method === 'octra_stealthOutputsPage')
    return {
      outputs: [
        {
          tx_hash: (await order()).hashes.stealth,
          claimed: 0,
          amount_hash: 'keyed_output',
        },
      ],
    }
  if (method === 'contract_receipt') return { success: true, epoch: 123 }
  throw Error(method)
}
const recipientB = '0x' + '22'.repeat(20)
const ethereum = async ({ method, params }) => {
  // OUTAGE=collect: the recipient takes wOCT. The wallet speeds the transaction
  // up, so it is mined under another hash.
  if (collect) {
    const j = await order().catch(() => null)
    const exit = j?.net && payout(j).address
    if (
      method === 'eth_call' &&
      exit &&
      params[0].to?.toLowerCase() === exit.toLowerCase()
    )
      return '0x'
    const moved = () => ({
      ...log(
        token,
        erc20Abi,
        'Transfer',
        { from: exit, to: recipientB },
        'uint256',
        [BigInt(j.net)],
      ),
      address: token,
      transactionHash: hash(8),
    })
    if (exit && method === 'eth_getLogs')
      return mined ? ((sped = true), [moved()]) : []
    if (method === 'eth_getTransactionByHash' && params[0] === hash(7))
      return null
    if (method === 'eth_getTransactionReceipt' && params[0] === hash(7))
      return null
    if (method === 'eth_getTransactionByHash' && params[0] === hash(8))
      return {
        from: recipientB,
        to: exit,
        input: '0x',
        value: '0x0',
        blockNumber: '0x10',
        type: '0x0',
      }
    if (method === 'eth_getTransactionReceipt' && params[0] === hash(8))
      return {
        status: '0x1',
        blockNumber: '0x10',
        transactionHash: hash(8),
        logs: [moved()],
      }
  }
  if (method === 'eth_chainId') return '0x1'
  if (method === 'eth_getCode' && params[0] === '0x' + '77'.repeat(20))
    return '0x'
  if (
    method === 'eth_getTransactionReceipt' &&
    (await order())?.retry?.hash === params[0]
  )
    return entryHash === params[0] && raws.length > 1
      ? {
          transactionHash: entryHash,
          status: '0x1',
          blockNumber: '0x10',
          logs: [],
          from: payer,
          to: raws.at(-1).to,
        }
      : null
  if (method === 'eth_blockNumber') return '0x20'
  if (method === 'eth_getBlockByNumber')
    return { timestamp: '0x66', number: '0x20', transactions: [] }
  if (outage && method === 'eth_getCode' && params[0].toLowerCase() !== proxy)
    return outage === 'price' ? '0x60' : '0x'
  if (method === 'eth_getCode')
    return '0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3'
  if (method === 'eth_estimateGas') return '0x50000'
  // OUTAGE=payout, start or price: Veil's server cannot do its part.
  if (outage && method === 'eth_estimateGas' && refuse(params[0]))
    throw Object.assign(Error('execution reverted'), { revert: true })
  if (outage && method === 'eth_call' && params[0].to === token)
    return encode(
      'uint256',
      outage === 'price' ? BigInt((await order()).net) : 0n,
    )
  if (method === 'eth_getBalance')
    return toHex(fromBase ? 2000000000000000n : 10n ** 18n)
  if (method === 'eth_getTransactionCount')
    return toHex(process.env.FALLBACK ? 0 : raws.length)
  if (method === 'eth_sendRawTransaction') {
    const tx = parseTransaction(params[0])
    raws.push(tx)
    payer = await recoverTransactionAddress({
      serializedTransaction: params[0],
    })
    entryHash = keccak256(params[0])
    return entryHash
  }
  if (method === 'eth_gasPrice') return '0x10000'
  if (method === 'eth_call') {
    const { to, data } = params[0]
    if (!to) return '0x'
    if (to.startsWith('0xbd21'))
      return encode(
        'address,address,uint24,int24,address',
        zeroAddress,
        token,
        3000,
        60,
        '0x890681CfF5AD2069F020027f41f5f68F6a292000',
      )
    if (to.startsWith('0x99bd'))
      return encode(
        'uint256,uint256',
        // Linear for the tiny amounts, fixed for the swap itself.
        ((x) =>
          x === 10n ** 14n
            ? 55555555n
            : x === 55555555n
              ? 99400000000000n
              : x > 100000000000n
                ? 1000000000n
                : 1790000000000000n)(BigInt('0x' + data.slice(458, 522))),
        10000n,
      )
    if (to.startsWith('0xca11')) {
      const replies = [1e12, 1e12, 0, 0, 1e12, 1e12, 0, 0].map((v) =>
        encode('uint256', BigInt(v)),
      )
      return encode(
        '(bool,bytes)[]',
        [...replies, encode('bool', false), encode('address', token)].map(
          (x) => [true, x],
        ),
      )
    }
  }
  const j = await order().catch(() => null)
  if (!j && method === 'eth_getTransactionReceipt')
    return {
      status: '0x1',
      blockNumber: '0x10',
      transactionHash: params[0],
      logs: [],
    }
  if (method === 'eth_getTransactionByHash')
    return {
      from: payer,
      to: null,
      input: entryPlan(j).data,
      value: toHex(BigInt(j.input)),
      blockNumber: '0x10',
      type: '0x0',
    }
  if (method === 'eth_getTransactionReceipt') {
    const contractAddress = '0x' + 'aa'.repeat(20)
    const logs =
      params[0] === hash(7)
        ? [
            log(
              payout(j).address,
              Payout.abi,
              'Paid',
              { recipient: j.intent?.address || j.dest },
              'uint256',
              [outage === 'price' ? 1740000000000000n : 1790000000000000n],
            ),
          ]
        : params[0] === entryHash
          ? [
              log(
                contractAddress,
                Entry.abi,
                'Order',
                { ticket: keccak256(j.ticket), payee },
                'uint256,uint256',
                [1000000000n, 200000000000000n],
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
          : params[0] === hash(4)
            ? [
                log(
                  payout(j).address,
                  Payout.abi,
                  'Paid',
                  {
                    recipient: process.env.FALLBACK
                      ? j.dest
                      : j.intent?.address || dest,
                  },
                  'uint256',
                  [1790000000000000n],
                ),
              ]
            : []
    return { status: '0x1', blockNumber: '0x10', contractAddress, logs }
  }
  throw Error(method)
}
async function collectRoute(recipient) {
  page.on('dialog', (d) => d.accept().catch(() => {}))
  await page.evaluate((a) => (window.as = a), recipient)
  const pause = page.getByRole('button', { name: 'Pause' })
  if (await pause.count()) await pause.click()
  await page.getByRole('button', { name: 'Collect wOCT yourself' }).click()
  const waiting = page.getByText('Collecting your OCT')
  await waiting.waitFor({ timeout: 10000 })
  assert.equal(await page.getByText('Check recovery').count(), 0)
  await shot('collect-waiting')
  // It goes on by itself after a reload.
  await page.reload()
  await waiting.waitFor({ timeout: 10000 })
  mined = true
  await page
    .getByRole('heading', { name: 'OCT collected' })
    .waitFor({ timeout: 20000 })
  await page.getByText(/wOCT arrived at/).waitFor({ timeout: 5000 })
  await shot('collect-done')
  const j = await order()
  assert.equal(j.step, 'done')
  assert.equal(j.recovered, j.net)
  assert(sped, 'found under its new hash')
  console.log('Outage survived · Collect wOCT yourself')
}
async function outageRoute() {
  // The recipient wallet is needed only to accept a lower price.
  const recipient = '0x' + '22'.repeat(20)
  await page.click('#wallet')
  await page.fill('#amount', '0.002')
  await page.fill('#recipient', recipient)
  await page.waitForFunction(() => document.querySelector('#limits dl'))
  await page.click('#start')
  const title = {
    payout: 'Finish with my own wallet',
    start: 'Return the money to my wallet',
    price: 'Sell at the current price',
  }[outage]
  const exit = page.getByRole('button', { name: title })
  if (comeBack) {
    // Both keys are registered and the encryption is being prepared.
    for (
      let i = 0;
      i < 200 && (await order().catch(() => null))?.step !== 'encrypt';
      i++
    )
      await page.waitForTimeout(100)
    await page.evaluate(() => {
      const k = Object.keys(localStorage).find((k) => k.startsWith('veil.v4.')),
        j = JSON.parse(localStorage[k])
      j.created -= 3600000
      for (const s in j.times) j.times[s] -= 3600000
      localStorage[k] = JSON.stringify(j)
    })
    await page.reload()
    // An hour later the page asks first. It sends nothing by itself.
    await exit.waitFor({ timeout: 10000 })
    await page.getByText('Paused', { exact: true }).waitFor()
    await shot('outage-return')
    await page.waitForTimeout(1500)
    assert.deepEqual(seen, ['key_switch', 'key_switch'])
    // The user goes on, changes their mind and stops the proof half way.
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Pause' }).waitFor()
  }
  const recovery = page.getByRole('button', {
    name: outage === 'start' ? 'Take it back' : 'Manual recovery',
    exact: true,
  })
  await recovery.waitFor({ timeout: 30000 })
  if (!(await page.locator('.waysOut').evaluate((box) => box.open)))
    await recovery.click()
  if (collect) return collectRoute(recipient)
  await exit.waitFor({ timeout: 30000 })
  await shot('outage-' + outage)
  if (outage === 'price') await page.evaluate((a) => (window.as = a), recipient)
  await exit.click()
  await page.waitForFunction(
    () =>
      document.querySelector('#dialogTitle').textContent === 'Swap complete',
    null,
    { timeout: 30000 },
  )
  const j = await order()
  const own = await page.evaluate(() => window.own)
  assert.equal(own.length, 1, 'one transaction from the user')
  assert.equal(j.step, 'done')
  if (outage === 'price') {
    assert.equal(own[0].to.toLowerCase(), j.target.toLowerCase())
    assert.equal(own[0].from, recipient)
    assert.equal(j.paid, '1740000000000000')
  } else assert.equal(own[0].to, '0xca11bde05977b3631167028862be2a173976ca11')
  if (outage === 'start') {
    assert.equal(j.dest.toLowerCase(), source)
    assert.deepEqual(
      seen,
      comeBack ? ['key_switch', 'key_switch', 'call'] : ['call'],
      'nothing private happened',
    )
  }
  console.log('Outage survived ·', title)
}
async function tokenRoute() {
  const content = (text) => page.locator('#content').getByText(text).first()
  await page.click('#wallet')
  await page.click('#from')
  await page.fill('#find', 'USDC')
  await page.click('#tokens button')
  await page.fill('#amount', '3')
  await page.fill('#recipient', dest)
  await page.waitForTimeout(800)
  // A rate collapse after payment must not trigger another prompt.
  collapse = true
  if (toBase) {
    await page.click('#to')
    await page.fill('#find', arb ? 'Arbitrum ETH' : 'Base ETH')
    await page.click('#tokens button')
  }
  await page.fill('#amount', '3')
  await page.fill('#recipient', dest)
  if (process.env.RISK) {
    rate = '1000000000000000'
    await page.click('#start')
    await page.waitForFunction(() =>
      document.querySelector('#start').textContent.includes('anyway'),
    )
    assert.equal(await page.evaluate(() => window.signs || 0), 0)
    assert.match(await page.textContent('#limits'), /Gas & relay/)
    assert.match(await page.textContent('#limits'), /Deposit gas is separate/)
    rate = '999000000000000'
    await page.evaluate(() => (window.rejectSign = true))
    await page.click('#start')
    await page.waitForFunction(() => window.signs === 1, null, { timeout: 5000 })
    await page.waitForFunction(() => !document.querySelector('#start').disabled)
    await page.click('#start')
    await page.waitForFunction(() =>
      document.querySelector('#start').textContent.includes('anyway'),
    )
    assert.equal(await page.evaluate(() => window.signs), 1)
    await page.fill('#recipient', '0x' + '9'.repeat(40))
    assert.equal(await page.textContent('#start'), 'Swap')
    await page.click('#start')
    await page.waitForFunction(() =>
      document.querySelector('#start').textContent.includes('anyway'),
    )
    assert.equal(await page.evaluate(() => window.signs), 1)
    console.log('One confirmation despite rate drift, fresh warning after rejection')
    return
  }
  if (!process.env.IMMEDIATE) await page.waitForTimeout(800)
  stall = true
  await page.click('#start')
  let closed = false
  await page.waitForFunction(() => document.querySelector('.phases'))
  await page.waitForSelector('dialog .board .stepList', { state: 'attached' })
  await shot('token-progress')
  assert(await page.locator('dialog.wide .board .stepList').isVisible())
  if (arb)
    assert.equal(
      await page.locator('dialog .nodes small').last().textContent(),
      'Arbitrum',
    )
  for (const [width, height, name] of [
    [775, 1031, 'narrow'],
    [1440, 900, 'wide'],
    [1280, 720, 'short'],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(400)
    await page.locator('dialog .board .stepList').waitFor()
    await shot('board-' + name)
    await checkStepAlignment()
    const room = await page.evaluate(() => {
      const c = document.querySelector('#content')
      return [c.scrollHeight - c.clientHeight, c.scrollWidth - c.clientWidth]
    })
    assert(room[0] <= 2 && room[1] <= 2, name + ' fits: ' + room)
  }
  await page.waitForFunction(
    () => document.querySelectorAll('.board .stepList .opens').length > 3,
  )
  await page.setViewportSize({ width: 375, height: 760 })
  await page.waitForTimeout(300)
  await page.waitForSelector('dialog > .row #pauseSwap')
  assert.equal(await page.locator('.deep #pauseSwap').count(), 0)
  await shot('board-phone')
  await page.setViewportSize({ width: 1280, height: 720 })
  // A reload on the last steps, where the one-time wallet's key is not needed.
  await page.waitForFunction(
    () =>
      document.querySelector('.phases .now span')?.textContent ===
      'Back to Ethereum',
    null,
    { timeout: 30000 },
  )
  // The bridge must use the full dashboard even before any interaction.
  await page.waitForSelector('dialog.wide .board .stepList')
  assert.equal(await page.locator('dialog .routeToggle').count(), 0)
  assert.equal(
    await page.getByRole('button', { name: 'Details', exact: true }).count(),
    0,
  )
  assert.equal(
    await page.evaluate(
      () =>
        getComputedStyle(document.querySelector('dialog .deep'), '::before')
          .display,
    ),
    'none',
  )
  assert.equal(await page.locator('dialog .waysOut').count(), 0)
  assert.equal(
    await page.getByText('Manual recovery', { exact: true }).count(),
    0,
  )
  assert.match(
    await page.evaluate(() => window.beforeSign),
    /Deposit gas is separate/,
  )
  await shot('bridge-dashboard')
  assert.equal(await page.evaluate(() => window.signs), 1)
  assert.equal(await page.evaluate(() => window.count), 1)
  assert.equal(
    await page.evaluate(() => window.lastTx.chainId),
    toBase ? '0x1237' : '0x2105',
  )
  await page.waitForTimeout(400)
  await page.reload()
  await page.waitForFunction(() => document.querySelector('.phases .now'))
  stall = false
  const watch = setInterval(async () => {
    closed ||= !(await page
      .evaluate(() => document.querySelector('dialog').open)
      .catch(() => true))
  }, 60)
  await page.waitForFunction(
    (title) => document.querySelector('#dialogTitle').textContent === title,
    'Swap complete',
    { timeout: 40000 },
  )
  clearInterval(watch)
  assert.equal(closed, false, 'the window stays open to the payout')
  // Every private step used the proofs prepared in advance, made for each other.
  const { encrypt, stealth, claim, decrypt } = parts
  for (const tx of [encrypt, stealth, claim, decrypt]) {
    assert(tx.sealed, tx.op_type + ' was prepared in advance')
    assert.equal(tx.pieces.amount, `amount:${tx.cipher}:`)
  }
  assert.equal(stealth.pieces.left, `range:${encrypt.cipher}:${stealth.cipher}`)
  assert.equal(stealth.pieces.sent, `range:${stealth.cipher}:`)
  assert.equal(decrypt.pieces.left, `range:${claim.cipher}:${decrypt.cipher}`)
  assert.equal(claim.pieces.blind, stealth.pieces.blind)
  assert.equal(
    new Set([encrypt, stealth, decrypt].map((tx) => tx.pieces.blind)).size,
    3,
  )
  // Every finished phase carries its time.
  assert.deepEqual(
    (await page.locator('.phases .past time').allTextContents()).map((x) =>
      /^\d\d:\d\d$/.test(x),
    ),
    [true, true, true, true, true],
  )
  assert.equal(await page.evaluate(() => window.signs || 0), 0)
  await page.getByRole('button', { name: 'Check leftover ETH' }).waitFor()
  assert.equal(raws.length, process.env.FALLBACK ? 2 : 1)
  assert.equal(raws[0].to, undefined)
  const j = await order()
  assert.equal(process.env.FALLBACK ? j.dest : j.source, payer)
  if (!toBase) assert.equal(payer, clickOrder.quoteRequest.recipient)
  assert.equal(raws[0].value, BigInt(j.input))
  assert(
    raws[0].value + raws[0].gas * raws[0].maxFeePerGas <= 2000000000000000n,
  )
  assert.equal(j.atMarket, true)
  assert.equal(j.octQuoteEth, '1000000000000000')
  assert.equal(j.paid, '1790000000000000')
  await shot('token-done')
  if (toBase) {
    assert.equal(j.v, 3)
    if (process.env.FALLBACK) {
      assert.equal(j.retry.order.req.recipient, dest)
      assert.equal(j.retry.order.req.swapType, 'EXACT_INPUT')
      assert.equal(raws[1].to, j.retry.order.q.depositAddress)
      assert.equal(
        raws[1].value + raws[1].gas * raws[1].gasPrice,
        BigInt(j.paid),
      )
    }
    assert.equal(j.forwarded, true)
    assert.equal(j.order.req.swapType, 'FLEX_INPUT')
    assert.equal(j.order.req.recipient, dest)
    assert.equal(j.order.req.refundTo, j.dest)
    assert.notEqual(j.dest, dest)
    assert.equal(
      j.order.req.destinationAsset,
      arb ? 'nep141:arb.omft.near' : 'nep141:base.omft.near',
    )
    assert.equal(await page.evaluate(() => (window.own || []).length), 0)
    await page.click('#close')
    await page.click('#historyBtn')
    await page
      .locator('dialog .job')
      .filter({ hasText: 'Done at' })
      .first()
      .click()
    const end = Number(
      await page.evaluate(
        (key) => localStorage.getItem(key),
        'veil.delivered.' + (j.retry?.order || j.order).id,
      ),
    )
    const elapsed = Math.round((end - j.created) / 1000)
    assert.equal(
      await page.textContent('.sky > p.resultCaption .totalTime'),
      (elapsed >= 60 ? Math.floor(elapsed / 60) + 'm ' : '') +
        (elapsed % 60) +
        's',
    )
    assert.equal(await content('Transfer found in').count(), 0)
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 900 })
      const rects = await page
        .locator('.resultActions button')
        .evaluateAll((nodes) =>
          nodes.map((node) => node.getBoundingClientRect().toJSON()),
        )
      assert.equal(rects.length, 3)
      assert(
        rects.every(
          (r) =>
            r.y === rects[0].y &&
            Math.abs(r.width - rects[0].width) < 1 &&
            r.height === rects[0].height,
        ),
      )
      const edges = await page
        .locator('.card .facts dd button')
        .evaluateAll((nodes) =>
          nodes.map((n) => n.getBoundingClientRect().right),
        )
      assert(Math.max(...edges) - Math.min(...edges) < 1)
      await shot('result-' + width)
    }
    await content('Hide details').click()
    assert(!(await page.locator('.card.full').isVisible()))
    await content('Show details').click()
    assert(await page.locator('.card.full').isVisible())
    if (process.env.CHECK_DELETE) {
      await page.evaluate(() => localStorage.setItem('veil.out.other', '123'))
      await content('Delete record').click()
      await content('Delete this route and its keys for good?').click()
      await page.locator('#content').waitFor({ state: 'hidden', timeout: 5000 })
      const remaining = await page.evaluate(() => Object.keys(localStorage))
      assert(remaining.includes('veil.out.other'))
      for (const id of [j.id, j.order.id, j.retry?.order.id].filter(Boolean))
        assert(!remaining.some(k => k.endsWith('.' + id)), 'Route metadata remained')
      console.log('Deleted route and payout metadata, kept unrelated record')
      return
    }
    await content('View NEAR Intents').click()
    await content('Swap complete').waitFor()
    assert.equal(await page.evaluate(() => (window.own || []).length), 0)
    if (arb)
      assert.equal(
        await page.locator('dialog .nodes small').last().textContent(),
        'Arbitrum',
      )
    console.log(
      arb ? 'Robinhood to Arbitrum passed' : 'Robinhood to Base passed',
    )
    return
  }
  await page.click('#close')
  await page.click('#historyBtn')
  assert.equal(await page.textContent('dialog .day'), 'Today')
  assert.match(
    await page.textContent('dialog .job'),
    /3 USDC.*0\.00179 ETH.*Done at \d\d:\d\d/,
  )
  await shot('token-history')
  console.log('Token route passed · two wallet windows · one page window')
}
try {
  await page.addInitScript(
    ({ source, h, flaky }) => {
      const timer = window.setTimeout
      window.pace = flaky ? 300 : 20
      window.setTimeout = (fn, t, ...args) =>
        timer(fn, t === 9000 ? window.pace || 20 : t, ...args)
      window.ethereum = {
        request: async ({ method, params }) => {
          if (method === 'eth_accounts' || method === 'eth_requestAccounts')
            return [window.as || source]
          if (method === 'eth_chainId') return window.chain || '0x1'
          if (method === 'wallet_switchEthereumChain') {
            window.chain = params[0].chainId
            return null
          }
          if (method === 'eth_call')
            return '0x' + (5000000).toString(16).padStart(64, '0')
          if (method === 'personal_sign') {
            window.beforeSign = document.querySelector('#limits').textContent
            window.signs = (window.signs || 0) + 1
            if (window.rejectSign) throw { code: 4001, message: 'no' }
            return '0x' + 'ab'.repeat(65)
          }
          if (method === 'eth_getBalance')
            return window.testWei || '0xde0b6b3a7640000'
          if (method === 'eth_sendTransaction') {
            if (window.rejectSend) throw { code: 4001, message: 'no' }
            if (params[0].to && !window.chain) {
              window.own = [...(window.own || []), params[0]]
              return '0x' + '7'.repeat(64)
            }
            window.count = (window.count || 0) + 1
            window.lastTx = params[0]
            return h
          }
          throw Error(method)
        },
      }
    },
    { source, h: hash(1), flaky: !!process.env.FLAKY },
  )
  await page.route('**/*', async (r) => {
    try {
      const req = r.request(),
        url = new URL(req.url())
      if (url.origin === origin) {
        if (url.pathname === '/service/prepare') {
          const { payee, fee, reserve, funding, deadline } = await order()
          return r.fulfill({
            json: {
              enabled: true,
              payee,
              relay: '0x' + '44'.repeat(20),
              fee,
              reserve,
              funding,
              deadline,
            },
          })
        }
        if (url.pathname === '/service/ready')
          return r.fulfill({ json: { enabled: true } })
        if (url.pathname === '/service/quote')
          return r.fulfill({
            json: {
              enabled: true,
              intentPayout: true,
              ...(fromBase && {
                result: {
                  output: rate,
                  oct: '1000000000',
                  bridgeState: { reason: '', mint: '990000000000' },
                },
              }),
              ticket: hash(9),
              payee,
              relay: '0x' + '44'.repeat(20),
              deadline: Math.floor(Date.now() / 1000) + 240,
              fee: '200000000000000',
              reserve: '110000',
              funding: '50000',
            },
          })
        if (url.pathname === '/service/relay' && (await trouble(r))) return
        if (outage && url.pathname === '/service/relay') {
          const { step } = req.postDataJSON()
          const error =
            outage === 'start' && !comeBack
              ? 'Waiting for the operator balance'
              : outage === 'payout' && step !== 'fund'
                ? 'The service is temporarily unavailable'
                : outage === 'price' && step === 'settle'
                  ? 'The OCT price is below your minimum right now. Waiting for it to recover.'
                  : ''
          if (error)
            return r.fulfill({ status: 503, json: { error, retry: true } })
        }
        if (url.pathname === '/service/relay')
          return r.fulfill({
            json: {
              confirmed: !(stall && req.postDataJSON().step === 'mint'),
              hash: hash(
                { fund: 5, mint: 2, deploy: 3, settle: 4 }[
                  req.postDataJSON().step
                ],
              ),
            },
          })
        if (url.pathname === '/prover.mjs')
          return r.fulfill({
            contentType: 'text/javascript',
            headers: { 'Cross-Origin-Embedder-Policy': 'require-corp' },
            body: `self.onmessage=({data:d})=>{const h=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');const address=()=>'oct'+d.seed.replace(/[^A-HJ-NP-Za-km-z1-9]/g,'A');
const out={identity:()=>({address:address(),kat:'38ef214f42fc92da82c20dc20374ad63',public_key:'pk'}),cipher:()=>({cipher:'hfhe_v1|'+h,commitment:h}),piece:()=>({proof:d.kind+':'+d.cipher+':'+(d.minus||''),point:h}),seal:()=>({hash:h,tx:{op_type:d.kind,from:address(),testHash:h,sealed:true,cipher:d.pieces.cipher,pieces:d.pieces}})}[d.op]||(()=>({hash:h,tx:{op_type:d.op,from:address(),testHash:h,cipher:'old|'+h,...(d.op==='key_switch'&&{encrypted_data:JSON.stringify({new_pubkey:'key:'+address()})})}}));
${comeBack ? "if(d.op!=='piece')" : ''}postMessage({id:d.id,...out()})}`,
          })
        return r.continue()
      }
      if (
        (fromBase || toBitcoin || url.pathname === '/v0/tokens') &&
        url.hostname === '1click.chaindefuser.com'
      ) {
        const usdc = toBase
          ? 'nep141:hood-usdc.omft.near'
          : 'nep141:base-usdc.omft.near'
        const reply = (json) =>
          r.fulfill({ json, headers: { 'Access-Control-Allow-Origin': '*' } })
        if (req.method() === 'OPTIONS')
          return r.fulfill({
            status: 204,
            headers: {
              'Access-Control-Allow-Origin': '*',
              'Access-Control-Allow-Headers': '*',
            },
          })
        if (url.pathname === '/v0/tokens')
          return reply([
            {
              blockchain: 'eth',
              symbol: 'ETH',
              decimals: 18,
              price: 1500,
              assetId: 'nep141:eth.omft.near',
            },
            {
              blockchain: toBase ? 'hood' : 'base',
              symbol: 'USDC',
              decimals: 6,
              price: 1,
              contractAddress: '0x' + '55'.repeat(20),
              assetId: usdc,
            },
            ...(toBase
              ? [
                  {
                    blockchain: arb ? 'arb' : 'base',
                    symbol: 'ETH',
                    decimals: 18,
                    price: 1500,
                    assetId: arb
                      ? 'nep141:arb.omft.near'
                      : 'nep141:base.omft.near',
                  },
                ]
              : []),
            ...(toBitcoin
              ? [
                  {
                    blockchain: 'btc',
                    symbol: 'BTC',
                    decimals: 8,
                    price: 90000,
                    assetId: 'nep141:btc.omft.near',
                  },
                ]
              : []),
          ])
        if (url.pathname === '/v0/quote') {
          const q = req.postDataJSON()
          clickOrder = {
            quoteRequest: q,
            quote: {
              amountIn: q.amount,
              minAmountIn: String((BigInt(q.amount) * 99n) / 100n),
              amountOut: toBitcoin ? '3000' : '2000000000000000',
              minAmountOut: toBitcoin ? '2970' : '1980000000000000',
              deadline: q.deadline,
              ...(!q.dry && {
                depositAddress:
                  '0x' +
                  (q.depositMode && q.swapType === 'EXACT_INPUT'
                    ? '77'
                    : '66'
                  ).repeat(20),
              }),
            },
          }
          return reply(clickOrder)
        }
        if (collapse) rate = '1000000000000000'
        return reply({
          status: 'SUCCESS',
          quoteResponse: clickOrder,
          swapDetails: { amountOut: toBitcoin ? '2999' : '1980000000000000' },
        })
      }
      if (outage && url.hostname.startsWith('relayer-')) {
        const { id, method, params } = req.postDataJSON()
        const j = await order()
        const result =
          method === 'bridgeHeader'
            ? { message_count: 1 }
            : {
                calldata: encodeFunctionData({
                  abi: bridgeAbi,
                  functionName: 'verifyAndMint',
                  args: [
                    BigInt(params[0]),
                    [
                      1,
                      1,
                      1n,
                      1n,
                      hash(3),
                      hash(4),
                      hash(5),
                      j.target,
                      BigInt(j.net),
                      1n,
                    ],
                    [],
                    0,
                  ],
                }),
              }
        return r.fulfill({
          json: { jsonrpc: '2.0', id, result },
          headers: { 'Access-Control-Allow-Origin': '*' },
        })
      }
      if (
        !['ethereum-rpc.publicnode.com', 'octra.network'].includes(url.hostname)
      )
        return r.abort()
      if (await trouble(r)) return
      const body = req.postDataJSON()
      let result
      try {
        result = await (url.hostname === 'octra.network' ? oct : ethereum)(body)
      } catch (e) {
        if (!e.revert) throw e
        return r.fulfill({
          json: {
            jsonrpc: '2.0',
            id: body.id,
            error: { code: 3, message: 'execution reverted', data: '0x' },
          },
          headers: { 'Access-Control-Allow-Origin': '*' },
        })
      }
      return r.fulfill({
        json: { jsonrpc: '2.0', id: body.id, result },
        headers: { 'Access-Control-Allow-Origin': '*' },
      })
    } catch (e) {
      console.error(e.message)
      await r.abort()
    }
  })
  await page.goto(origin)
  if (fromBase) {
    await tokenRoute()
    process.exit(0)
  }
  if (outage) {
    await outageRoute()
    process.exit(0)
  }
  await page.click('#wallet')
  await page.waitForFunction(() =>
    document.querySelector('#balance').textContent.includes('Balance:'),
  )
  if (toBitcoin) {
    await page.click('#to')
    await page.fill('#find', 'Bitcoin')
    await page.click('#tokens button')
    await page.fill('#amount', '0.002')
    await page.fill('#recipient', 'bitcoin-test-recipient')
    await page.waitForTimeout(800)
    await page.click('#start')
    if ((await page.textContent('#start')).includes('anyway'))
      await page.click('#start')
    await page.waitForFunction(
      () =>
        document.querySelector('#dialogTitle').textContent === 'Swap complete',
      null,
      { timeout: 30000 },
    )
    const j = await order()
    assert.equal(j.forwarded, true)
    assert.equal(j.order.req.recipient, 'bitcoin-test-recipient')
    assert.equal(j.order.req.refundTo, j.dest)
    assert.notEqual(j.dest, dest)
    assert.equal(j.order.req.destinationAsset, 'nep141:btc.omft.near')
    assert.equal(await page.evaluate(() => window.count), 1)
    assert.equal(await page.evaluate(() => window.signs), 1)
    assert.match(await page.textContent('.sky'), /BTC/)
    console.log('Ethereum to Bitcoin passed')
    process.exit(0)
  }
  await page.setViewportSize({ width: 320, height: 780 })
  await page.evaluate(() => {
    window.testWei = '0x' + 25106908836814n.toString(16)
  })
  const heights = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('#octraForm section')].map(
        (x) => x.offsetHeight,
      ),
    )
  await page.fill('#amount', '0.5')
  const before = await heights()
  await page.click('#parts button:nth-child(2)')
  await page.waitForFunction(
    () => document.querySelector('#amount').value === '0.0000125534',
  )
  assert.deepEqual(await heights(), before, 'the form does not move')
  assert.equal(await page.textContent('#balance'), 'Balance: 0.0000251 ETH')
  assert.equal(
    await page.getAttribute('#balance', 'title'),
    '0.000025106908836814 ETH',
  )
  assert(
    await page.evaluate(() => {
      const a = document.querySelector('#amount')
      return (
        a.scrollWidth <= a.clientWidth &&
        document.body.scrollWidth <= innerWidth
      )
    }),
  )
  // Even a full number typed by hand only gets smaller letters.
  await page.fill('#amount', '0.000012553454418407')
  assert.deepEqual(await heights(), before, 'the form does not move')
  await page.evaluate(() => {
    window.testWei = '0x' + 3200000000000000n.toString(16)
    window.dispatchEvent(new Event('focus'))
  })
  await page.waitForFunction(
    () =>
      document.querySelector('#balance').textContent === 'Balance: 0.0032 ETH',
  )
  await page.click('#parts button:nth-child(2)')
  await page.waitForFunction(
    () => document.querySelector('#amount').value === '0.0016',
  )
  await page.click('#wallet')
  await page.locator('dialog .rows').getByText('0.0032 ETH').waitFor()
  await page.click('#close')
  await page.evaluate(() => {
    delete window.testWei
  })
  await page.click('#balance')
  await page.waitForFunction(
    () => document.querySelector('#balance').textContent === 'Balance: 1 ETH',
  )
  await page.fill('#amount', '')
  await page.click('#route')
  assert.equal(await page.locator('#routeSteps li').count(), 16)
  assert.equal(await page.locator('#routeSteps .complete').count(), 0)
  assert.equal(await page.locator('dialog[open]').count(), 0)
  await page.click('#route')
  await page.fill('#amount', '0.002')
  await page.fill('#recipient', dest)
  await page.click('#quote')
  await page.waitForFunction(() => !document.querySelector('#quote').disabled)
  assert.ok((await page.textContent('#limits')).length)
  assert.match(await page.textContent('#limits'), /10%/)
  // Never an error text here; the notice about costly small amounts is fine.
  assert.match(await page.textContent('#msg'), /^$|^Fees take about \d+%/)
  assert.equal(await page.textContent('#start'), 'Swap')
  await shot('flow-form')
  // Invalidating a route must fold the card even with an amount still present.
  await page.setViewportSize({ width: 1440, height: 950 })
  const card = page.locator('#swapPanel')
  assert((await card.boundingBox()).width > 900)
  await page.locator('#amount').dispatchEvent('input')
  await page.evaluate(() => Promise.all(
    document.querySelector('#swapPanel').getAnimations().map(a => a.finished),
  ))
  assert.equal(await page.inputValue('#amount'), '0.002')
  assert.equal(await page.textContent('#limits'), '')
  const compact = await card.boundingBox()
  assert(compact.width <= 510)
  assert(Math.abs(compact.x + compact.width / 2 - 720) < 2)
  await page.waitForSelector('#limits .plan')
  assert((await card.boundingBox()).width > 900)
  const saved = () =>
    page.evaluate(
      () =>
        Object.keys(localStorage).filter((k) => k.startsWith('veil.v4.'))
          .length,
    )
  // Rejecting either wallet window leaves nothing behind.
  for (const flag of ['rejectSign', 'rejectSend']) {
    await page.evaluate((f) => (window[f] = true), flag)
    await page.click('#start')
    await page.waitForFunction(() =>
      /You rejected/.test(document.querySelector('#msg').textContent),
    )
    assert.equal(await saved(), 0)
    assert.equal(await page.locator('dialog[open]').count(), 0)
    await page.evaluate((f) => (window[f] = false), flag)
    await page.waitForFunction(() => !document.querySelector('#start').disabled)
  }
  await page.evaluate(() => (window.signs = 0))
  hold = true
  await page.click('#start')
  await page.waitForFunction(() =>
    document
      .querySelector('.phases .now span')
      ?.textContent.includes('Private'),
  )
  await shot('flow-progress')
  assert.equal(await page.evaluate(() => window.signs), 1)
  assert.equal(await page.evaluate(() => window.count), 1)
  rolling = true
  // A reload in the middle continues without any wallet window.
  await page.reload()
  hold = false
  await page.waitForFunction(
    () =>
      document.querySelector('#dialogTitle').textContent === 'Swap complete',
    null,
    { timeout: flaky ? 60000 : 15000 },
  )
  if (flaky) {
    assert(failures > 8, 'the nodes really failed')
    console.log('Survived', failures, 'failures without a click')
  }
  assert.equal(await page.evaluate(() => window.signs || 0), 0)
  await shot('flow-done')
  assert.match(
    await page.locator('.board .facts').first().innerText(),
    /0\.002 ETH \(\$3\.00\)/,
  )
  assert.match(
    await page.locator('.payoutValue').innerText(),
    /Expected 0\.00179 ETH \(\$2\.69\)/,
  )
  assert.equal(await page.locator('dialog .stepDetails .complete').count(), 16)
  assert.equal(await page.locator('#routeSteps .complete').count(), 16)
  if (!flaky) assert.equal(scans, 3)
  await page.locator('.toast', { hasText: 'Swap complete' }).waitFor()
  await page.setViewportSize({ width: 1440, height: 900 })
  await checkStepAlignment()
  assert.doesNotMatch(await page.textContent('body'), /[а-яё]/i)
  assert.ok((await order()).detected >= (await order()).sentAt)
  assert.deepEqual(seen, [
    'key_switch',
    'key_switch',
    'encrypt',
    'stealth',
    'claim',
    'decrypt',
    'call',
  ])
  assert.equal(await page.evaluate(() => window.count || 0), 0)
  assert.equal((await order()).paid, '1790000000000000')
  console.log(
    'Full simulated route passed · two wallet windows · reload in the middle',
  )
} catch (e) {
  console.error(
    await page.textContent('#msg'),
    (await page.textContent('dialog')).slice(-450),
  )
  throw e
} finally {
  await browser.close()
}
