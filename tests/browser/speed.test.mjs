import { launch } from './browser.mjs'
import assert from 'node:assert/strict'
const browser = await launch()
try {
  const p = await browser.newPage()
  const base = process.env.URL || 'http://127.0.0.1:4173'
  const foreign = []
  await p.route('**/*', (r) => {
    const url = r.request().url()
    if (
      new URL(url).origin === new URL(base).origin &&
      !url.includes('/service/')
    )
      return r.continue()
    foreign.push(url)
    return r.abort()
  })
  await p.goto(base)
  await p.click('#power')
  await p.locator('#lanes').fill('4')
  const btn = p.locator('#speedTest')
  await btn.click()
  await p.getByText(/Building a test proof/).waitFor()
  await p.click('#close')
  await p.click('#power')
  await btn.click()
  const status = p.getByText(
    /One key registration proof took|The test did not finish/,
  )
  await status.waitFor({ timeout: 900000 })
  const result = await status.textContent()
  console.log(result)
  assert.ok(result.includes('on 4 threads'))
  assert.deepEqual(foreign, [])
} finally {
  await browser.close()
}
