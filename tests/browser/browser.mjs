// Finds a local Chromium for the interface checks. CHROME overrides the path.
import { chromium } from 'playwright-core'
import { existsSync } from 'node:fs'
const paths = [
  process.env.CHROME,
  '/usr/bin/chromium',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
]
export function launch() {
  const executablePath = paths.find((p) => p && existsSync(p))
  if (!executablePath) throw Error('Set CHROME to a Chromium executable')
  return chromium.launch({
    executablePath,
    args: process.platform === 'linux' ? ['--no-sandbox'] : [],
  })
}
