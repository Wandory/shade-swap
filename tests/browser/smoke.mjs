import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const p = await browser.newPage()
  p.setDefaultTimeout(30000)
  p.on('pageerror', (e) => console.error(e.message.slice(0, 200)))
  p.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 180))
  })
  await p.goto(process.env.URL || 'http://127.0.0.1:4173/')
  await p.click('#settings')
  await p.click('#diagnostics')
  await p.getByText('Test wallet creation').click()
  await p.waitForFunction(() => document.querySelector('#content .oct-address'))
  const pair = (await p.textContent('#content .oct-address')).split('\n')
  console.log(pair)
  assert(
    pair.length === 2 &&
      pair[0] !== pair[1] &&
      pair.every((s) => /^oct.{44}$/.test(s)),
  )
  await p.click('#close')
  for (const width of [360, 1280]) {
    await p.setViewportSize({ width, height: 840 })
    assert(await p.evaluate(() => document.body.scrollWidth <= innerWidth))
    await p.fill('#recipient', '0x1111111111111111111111111111111111111111')
    await p.fill('#amount', '0.5')
    await p.click('#start')
    await p.waitForFunction(() => !document.getElementById('quote').disabled)
    console.log(await p.textContent('#msg'), await p.textContent('#limits'))
    await p.screenshot({
      path: (process.env.SHOTS || '.') + '/veil' + width + '.png',
    })
    if (await p.textContent('#limits')) {
      if (!(await p.locator('dialog[open]').count())) await p.click('#start')
      assert.equal(await p.textContent('h2'), 'Review swap')
      await p.click('#close')
    }
  }
} finally {
  await browser.close()
}
