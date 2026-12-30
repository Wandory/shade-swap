// Run only against an isolated, disposable local pilot on 4192.
import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const p = await browser.newPage({
    viewport: { width: 382, height: 830 },
    isMobile: true,
  })
  const url = 'http://127.0.0.1:4192'
  const source = '0x' + '11'.repeat(20)
  const dest = '0x' + '22'.repeat(20)
  await p.addInitScript((source) => {
    window.injectRabby = () => {
      window.ethereum = {
        isRabby: true,
        request: async ({ method }) => {
          if (['eth_requestAccounts', 'eth_accounts'].includes(method))
            return [source]
          if (method === 'eth_chainId') return '0x1'
          if (method === 'eth_getBalance') return '0xde0b6b3a7640000'
          throw Error('Wallet operation not allowed')
        },
      }
    }
  }, source)
  let first = true
  await p.route('**/*', async (route) => {
    if (route.request().url() === url + '/service/quote' && first) {
      first = false
      const response = await route.fetch()
      const q = await response.json()
      return route.fulfill({
        response,
        json: { ...q, warning: 'The Octra node is busy.' },
      })
    }
    const r = route.request()
    if (
      r.method() === 'POST' &&
      ![url + '/service/activate', url + '/service/quote'].includes(r.url())
    )
      return route.abort()
    return route.continue()
  })
  await p.goto(url)
  await p.evaluate(() => window.injectRabby())
  await p.click('#wallet')
  await p.waitForFunction(() =>
    document.querySelector('#balance').textContent.includes('Balance:'),
  )
  await p.fill('#amount', '0.002')
  await p.fill('#recipient', dest)
  await p.click('#start')
  await p.getByText('Check the bridge again').click()
  await p.getByText('Create service accounts and continue').click()
  // Fresh relay wallets are empty: the route must stop before any signature.
  await p
    .locator('#msg', { hasText: 'Top up your relay first. ETH: 0x' })
    .waitFor({ timeout: 60000 })
  assert.equal(await p.locator('#limits dl').count(), 0)
  console.log('Stopped before signing: relay wallets are empty. No payment.')
  assert.equal(
    (await p.request.get(url + '/.veil-pilot/operator.json')).status(),
    404,
  )
  assert.equal(
    (await p.request.get(url + '/.veil-pilot/orders.sqlite')).status(),
    404,
  )
} finally {
  await browser.close()
}
