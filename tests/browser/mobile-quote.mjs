import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const page = await browser.newPage({
    viewport: { width: 382, height: 830 },
    isMobile: true,
  })
  const origin = process.env.URL || 'http://127.0.0.1:3000'
  await page.goto(origin)
  await page.fill('#amount', '0.002')
  await page.fill('#recipient', '0x1111111111111111111111111111111111111111')
  const response = page.waitForResponse((r) =>
    r.url().endsWith('/service/quote'),
  )
  await page.click('#quote')
  const r = await response
  console.log('HTTP', r.status(), r.request().postData())
  assert.deepEqual(r.request().postDataJSON(), { input: '2000000000000000' })
  await page.waitForFunction(
    () => !document.querySelector('#quote').disabled,
    null,
    { timeout: 100000 },
  )
  for (const id of ['out', 'limits', 'msg', 'start'])
    console.log(id, await page.textContent('#' + id))
  assert.match(await page.textContent('#out'), /^0\./)
  assert.match(await page.textContent('#start'), /Swap/)
  assert(await page.evaluate(() => document.body.scrollWidth <= innerWidth))
  await page.click('#start')
  assert.match(
    await page.textContent('dialog'),
    /does not accept funds|Create service accounts/,
  )
  await page.getByText('Simulate without funds').click()
  const report = page.getByText(/Ethereum simulation ·/)
  await report.waitFor()
  console.log(await report.textContent())
  assert.match(await report.textContent(), /wOCT/)
} finally {
  await browser.close()
}
