import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  p.setDefaultTimeout(5000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const addr = (n) => '0x' + String(n).repeat(40)
  let order,
    state = 'PENDING_DEPOSIT',
    memo,
    lower = true,
    relay = true,
    requests = []
  await p.addInitScript((from) => {
    window.txs = []
    window.ethereum = {
      request: async ({ method, params }) => {
        if (method === 'personal_sign') return '0x' + 'cd'.repeat(65)
        if (method === 'wallet_switchEthereumChain') {
          window.chain = params[0].chainId
          return null
        }
        if (method === 'eth_call')
          return '0x' + (5000000).toString(16).padStart(64, '0')
        if (method === 'eth_sendTransaction') {
          if (window.reject) throw { code: 4001, message: 'no' }
          window.txs.push(params[0])
          return '0x' + 'a'.repeat(64)
        }
        if (method === 'eth_getBalance') return '0x1000000000000000'
        return method === 'eth_chainId' ? window.chain || '0x1' : [from]
      },
    }
  }, addr(1))
  await p.route('https://1click.chaindefuser.com/**', (r) => {
    const path = new URL(r.request().url()).pathname
    if (path === '/v0/tokens')
      return r.fulfill({
        json: [
          ...['eth', 'base', 'btc'].map((blockchain) => ({
            blockchain,
            symbol: blockchain === 'btc' ? 'BTC' : 'ETH',
            decimals: 18,
            price: 1500,
            assetId: 'nep141:' + blockchain + '.omft.near',
          })),
          {
            blockchain: 'base',
            symbol: 'USDC',
            decimals: 6,
            price: 1,
            contractAddress: addr(5),
            assetId: 'nep141:base-usdc.omft.near',
          },
        ],
      })
    if (path === '/v0/quote') {
      const req = r.request().postDataJSON()
      requests.push(req)
      order = {
        quoteRequest: req,
        quote: {
          amountIn: req.amount,
          minAmountIn: String((BigInt(req.amount) * 99n) / 100n),
          amountOut:
            !req.dry && lower ? '1800000000000000' : '1900000000000000',
          minAmountOut: '1790000000000000',
          deadline: req.deadline,
          timeEstimate: 60,
          ...(!req.dry ? { depositAddress: addr(3), depositMemo: memo } : {}),
        },
      }
      return r.fulfill({ json: order })
    }
    return r.fulfill({ json: { status: state, quoteResponse: order } })
  })
  await p.route('**/service/quote', (r) =>
    r.fulfill({
      json: {
        enabled: relay,
        intentPayout: true,
        fee: '100000000000000',
        result: { output: '1700000000000000', bridgeState: { reason: '' } },
      },
    }),
  )
  await p.route('https://ethereum-rpc.publicnode.com/**', (r) => {
    const req = r.request().postDataJSON()
    const answer = (x) => ({
      id: x.id,
      jsonrpc: '2.0',
      result: x.method === 'eth_getBalance' ? '0x1000000000000000' : '0x10000',
    })
    return r.fulfill({
      json: Array.isArray(req) ? req.map(answer) : answer(req),
    })
  })
  const url = process.env.URL || 'http://127.0.0.1:3000'
  await p.goto(url)
  const orders = () =>
    p.evaluate(
      () =>
        Object.keys(localStorage).filter((k) => k.startsWith('veil.near.'))
          .length,
    )
  const said = (re) =>
    p.waitForFunction(
      (s) => new RegExp(s).test(document.querySelector('#msg').textContent),
      re.source,
    )
  const idle = () =>
    p.waitForFunction(() => !document.querySelector('#start').disabled)
  await p.click('#from')
  await p.click('#chooseChain')
  await p.fill('#networkSearch', 'Base')
  await p.click('[data-chain=base]')
  await p.click('#tokens button >> text=USDC')
  assert.equal(await p.locator('#routeSteps li').count(), 19)
  await p.click('#to')
  await p.fill('#find', 'Bitcoin')
  await p.click('#tokens button')
  assert.equal(await p.textContent('#map'), 'BaseEthereumOctraEthereumBitcoin')
  assert.equal(await p.locator('#map img[src="/assets/octra.svg"]').count(), 1)
  assert.equal(await p.locator('#routeSteps li').count(), 22)
  await p.fill('#recipient', addr(2))
  assert.equal(await p.locator('#refund,#finalAddr,#apart').count(), 0)
  await p.fill('#recipient', 'bitcoin-test-recipient')
  await p.fill('#amount', '2')
  await p.waitForTimeout(700)
  // A worse quote still proceeds to the deposit. Rejecting that payment cancels it.
  requests.length = 0
  await p.evaluate(() => (window.reject = true))
  await p.click('#start')
  await said(/You rejected the payment/)
  assert.equal(await orders(), 0)
  assert.deepEqual(await p.evaluate(() => window.txs), [])
  await p.evaluate(() => (window.reject = false))
  await idle()
  // One press: the network switches and the wallet gets an exact transfer.
  await p.click('#start')
  await p.locator('dialog').getByText('Keep this tab open').first().waitFor()
  assert.deepEqual(
    await p.locator('dialog.wide .nodes small').allTextContents(),
    ['Base', 'Ethereum', 'Octra', 'Ethereum', 'Bitcoin'],
  )
  assert(await p.locator('dialog .board .stepList').isVisible())
  assert.equal(await p.locator('dialog .board .stepList li').count(), 22)
  const [tx, ...others] = await p.evaluate(() => window.txs)
  assert.equal(others.length, 0)
  assert.equal(tx.chainId, '0x2105')
  assert.equal(tx.to, addr(5))
  assert.equal(tx.value, '0x0')
  assert.equal(
    tx.data,
    '0xa9059cbb' +
      addr(3).slice(2).padStart(64, '0') +
      (2000000).toString(16).padStart(64, '0'),
  )
  assert.equal(await p.locator('dialog .primary').count(), 0)
  // ETH goes to the swap's own one-time wallet, a refund to the user.
  const oneTime = order.quoteRequest.recipient
  assert.match(oneTime, /^0x[0-9a-fA-F]{40}$/)
  assert.notEqual(oneTime, addr(1))
  assert.equal(order.quoteRequest.refundTo, addr(1))
  // The reload finds the paid order. Arrival continues without a click.
  await p.reload()
  await p.locator('dialog').getByText('Keep this tab open').first().waitFor()
  relay = false
  state = 'SUCCESS'
  // The service is off here, so the ETH waits and the user can take it back.
  await p.getByText('Send ETH back to my wallet').waitFor({ timeout: 9500 })
  assert.equal((await p.evaluate(() => window.txs)).length, 0)
  // A network without a connected wallet still gets an address and a memo.
  await p.evaluate(() => localStorage.clear())
  await p.reload()
  state = 'PENDING_DEPOSIT'
  relay = true
  memo = '789'
  await p.click('#wallet')
  await p.click('#from')
  await p.fill('#find', 'Bitcoin')
  await p.click('#tokens button')
  await p.fill('#recipient', addr(2))
  await p.fill('#amount', '0.002')
  await p.click('#start')
  await p.getByText('Copy required memo').waitFor()
  assert.equal(order.quoteRequest.refundType, 'INTENTS')
  assert.equal(order.quoteRequest.refundTo, addr(1))
  assert.deepEqual(await p.evaluate(() => window.txs), [])
  memo = undefined
  await p.evaluate(() => localStorage.clear())
  await p.reload()
  await p.click('#wallet')
  await p.fill('#amount', '0.0018')
  // One field for a token on an EVM network, with no additional refund field.
  relay = false // stop at the exact estimate
  state = 'PENDING_DEPOSIT'
  await p.click('#to')
  await p.fill('#find', 'Base USDC')
  await p.click('#tokens button')
  assert(await p.isHidden('#finalAddr'))
  await p.fill('#recipient', addr(2))
  requests.length = 0
  await p.click('#start')
  await p.waitForFunction(() =>
    document.querySelector('#out').classList.contains('ready'),
  )
  await p.waitForTimeout(300)
  // The form keeps the output token, never the ETH amount in between.
  await p.waitForFunction(
    () => document.querySelector('#out').textContent === '1900000000',
  )
  const last = requests.filter((r) => r.destinationAsset.includes('base'))
  assert(last.length && last.every((r) => r.recipient === addr(2)))
  await p.evaluate(() => document.querySelector('dialog').close())
  assert.deepEqual(errors, [])
  console.log(
    'Route fixture passed · Base → ETH · Octra required before Bitcoin',
  )
} finally {
  await browser.close()
}
