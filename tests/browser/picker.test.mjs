import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
import { encodeAbiParameters } from 'viem'
const browser = await launch()
try {
  const p = await browser.newPage({ viewport: { width: 1250, height: 720 } })
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(4500)
  const addr = (n) => '0x' + String(n).repeat(40)
  const result = encodeAbiParameters(
    [
      {
        type: 'tuple[]',
        components: [
          { name: 'success', type: 'bool' },
          { name: 'returnData', type: 'bytes' },
        ],
      },
    ],
    [
      [0n, 12500000n].map((n) => ({
        success: true,
        returnData: '0x' + n.toString(16).padStart(64, '0'),
      })),
    ],
  )
  await p.addInitScript(
    ({ result }) => {
      window.current = '0x' + '1'.repeat(40)
      window.ethereum = {
        on(key, cb) {
          window[key] = cb
        },
        request: async ({ method }) => {
          if (method === 'eth_chainId') return '0x1'
          if (method === 'eth_accounts' || method === 'eth_requestAccounts')
            return [window.current]
          if (method === 'eth_getBalance') return '0x1'
          if (method === 'wallet_getAssets')
            return window.current.endsWith('1')
              ? {
                  '0x2105': [
                    {
                      type: 'ERC20',
                      address: '0x' + '3'.repeat(40),
                      balance: '0x1312d00',
                    },
                  ],
                }
              : {}
          if (method === 'eth_call') return result
          throw Error(method)
        },
      }
    },
    { result },
  )
  const tokens = [
    {
      symbol: 'USDC',
      blockchain: 'eth',
      assetId: 'usd1',
      contractAddress: addr(3),
      decimals: 6,
      price: 1,
    },
    {
      symbol: 'USDC',
      blockchain: 'base',
      assetId: 'usd2',
      contractAddress: addr(3),
      decimals: 6,
      price: 1,
    },
    {
      symbol: 'ETH',
      blockchain: 'arb',
      assetId: 'arb-eth',
      decimals: 18,
      price: 2000,
    },
    {
      symbol: 'USDC',
      blockchain: 'arb',
      assetId: 'arb-usdc',
      contractAddress: addr(4),
      decimals: 6,
      price: 1,
    },
    ...Array.from({ length: 38 }, (_, i) => ({
      symbol: 'T' + i,
      blockchain: 'c' + i,
      assetId: 'test' + i,
      decimals: 8,
    })),
  ]
  await p.route('https://1click.chaindefuser.com/v0/tokens', (r) =>
    r.fulfill({ json: tokens }),
  )
  let reads = 0
  await p.route('https://arb1.arbitrum.io/**', (r) => {
    reads++
    const first = r
      .request()
      .postDataJSON()
      .params[0].data.includes(addr(1).slice(2))
    return r.fulfill({
      json: { jsonrpc: '2.0', id: 1, result: first ? result : '0x' },
    })
  })
  await p.route('https://mainnet.base.org/**', (r) => r.abort())
  await p.goto(process.env.URL || 'http://127.0.0.1:3000')
  await p.setViewportSize({ width: 1250, height: 420 })
  await p.click('#settings')
  await p.click('#diagnostics')
  const clip = await p.evaluate(() => {
    const d = document.querySelector('dialog'),
      c = document.querySelector('#content'),
      x = document.querySelector('#close')
    const top = x.getBoundingClientRect().top
    c.scrollTop = 60
    return (
      d.scrollHeight <= d.clientHeight + 1 &&
      c.scrollTop > 0 &&
      top === x.getBoundingClientRect().top &&
      c.getBoundingClientRect().bottom < d.getBoundingClientRect().bottom - 15
    )
  })
  assert.ok(clip, 'Scrollbar must be inside the dialog')
  await p.click('#close')
  await p.setViewportSize({ width: 1250, height: 720 })
  await p.click('#wallet')
  await p.waitForTimeout(700)
  assert.equal(reads, 1, 'other networks load before opening the picker')
  await p.click('#from')
  assert.equal(
    await p.locator('#portfolio:visible,#tokens h3,dialog h2:visible').count(),
    0,
  )
  assert.equal(
    await p
      .locator('#market')
      .getByText(/Other networks|Other EVM|Check now/)
      .count(),
    0,
  )
  await p.waitForFunction(
    () => document.querySelectorAll('.owned').length === 4,
  )
  assert.deepEqual(
    await p
      .locator('.owned')
      .evaluateAll((es) => es.map((e) => e.firstChild.data)),
    ['20', '12.5', '12.5', '0.000000000000000001'],
  )
  await p.click('#close')
  await p.click('#to')
  await p.waitForSelector('.owned')
  assert.equal(await p.locator('.owned').count(), 4)
  assert.equal(reads, 1, 'reopening uses cached balances')
  await p.evaluate(() => {
    window.current = '0x' + '2'.repeat(40)
    window.accountsChanged()
  })
  await p.waitForFunction(
    () => document.querySelectorAll('.owned').length === 2,
  )
  assert.equal(
    await p
      .locator('.owned')
      .first()
      .evaluate((e) => e.firstChild.data),
    '12.5',
  )
  await p.click('[data-chain=base]')
  assert.equal(await p.locator('#tokens button').count(), 1)
  assert.equal(await p.locator('.owned').count(), 0)
  await p.click('[data-chain=""]')
  for (const width of [1250, 701, 390, 320]) {
    await p.setViewportSize({ width, height: 700 })
    assert(
      await p.evaluate(() =>
        ['dialog', '#content', '#market', '#tokens'].every((sel) => {
          const e = document.querySelector(sel)
          return e.scrollWidth <= e.clientWidth + 1
        }),
      ),
      'Horizontal overflow at ' + width,
    )
  }
  assert.deepEqual(errors, [])
  console.log(
    'Picker passed · scroll containment, balances, account changes, filters, desktop & mobile',
  )
} finally {
  await browser.close()
}
