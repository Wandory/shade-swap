import { fork } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'

const dir = mkdtempSync(join(tmpdir(), 'shade-relay-'))
const env = {
  HOST: '127.0.0.1',
  PORT: '0',
  ENABLE_MAINNET: 'yes',
  ETH_RPC: 'https://fixture.invalid',
  SPONSOR_ETH_KEY: '0x' + randomBytes(32).toString('hex'),
  SPONSOR_OCT_SEED: randomBytes(32).toString('base64'),
  FEE_ADDRESS: '0x' + '4'.repeat(40),
  VEIL_DB: join(dir, 'test.sqlite'),
  SHADE_FIXTURE: join(dir, 'state.json'),
}
let child, url
let logs = ''
async function start() {
  child = fork('service.mjs', [], {
    env,
    stdio: ['ignore', 'inherit', 'pipe', 'ipc'],
    execArgv: ['--import', './tests/staging/rpc.mjs'],
  })
  child.stderr.setEncoding('utf8').on('data', (chunk) => {
    logs += chunk
  })
  const [port] = await Promise.race([
    once(child, 'message', { signal: AbortSignal.timeout(20000) }),
    once(child, 'exit').then(() => {
      throw Error('Relay exited before startup')
    }),
  ])
  url = 'http://127.0.0.1:' + port + '/service/'
}
async function stop() {
  if (!child || child.exitCode !== null || child.signalCode) return
  const done = once(child, 'exit')
  child.kill('SIGKILL')
  await done
}
function configure(gas, balance, offline = false) {
  writeFileSync(
    env.SHADE_FIXTURE,
    JSON.stringify({ gas, balance: String(balance), offline }),
  )
}
async function request(path, ticket) {
  const response = await fetch(url + path, {
    signal: AbortSignal.timeout(12000),
    ...(ticket && {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ticket }),
    }),
  })
  return { status: response.status, data: await response.json() }
}
const prepare = (ticket) => request('prepare', ticket)
function snapshot() {
  const db = new DatabaseSync(env.VEIL_DB, { readOnly: true })
  try {
    assert.equal(
      db.prepare('PRAGMA integrity_check').get().integrity_check,
      'ok',
    )
    return db.prepare('SELECT * FROM promised ORDER BY ticket').all()
  } finally {
    db.close()
  }
}
try {
  const gas = 1000000000
  const budget = 5000000n * BigInt(gas)
  configure(gas, budget * 4n)
  await start()
  const quotes = await Promise.all(
    Array.from({ length: 24 }, () => request('quote')),
  )
  assert(quotes.every((q) => q.status === 200 && q.data.enabled))
  const ids = quotes.map((q) => q.data.ticket)
  assert.equal(new Set(ids).size, 24)
  const accepted = await Promise.all(ids.slice(0, 4).map(prepare))
  assert(accepted.every((r) => r.status === 200))
  const excess = await Promise.all(ids.slice(4).map(prepare))
  assert(
    excess.every(
      (r) => r.status === 503 && r.data.error.includes('balance is too low'),
    ),
  )
  const before = snapshot()
  assert.equal(before.length, 4)
  assert.equal(
    before.reduce((sum, r) => sum + BigInt(r.eth), 0n),
    budget * 4n,
  )
  console.log(
    'PASS 24 quotes, 4 concurrent reservations, 20 over-budget refusals',
  )
  await stop()
  configure(gas * 3, budget * 12n, true)
  await start()
  assert.deepEqual(snapshot(), before)
  assert.equal((await prepare(ids[4])).status, 503)
  assert.deepEqual(snapshot(), before)
  console.log('PASS forced restart, SQLite integrity and RPC outage rollback')
  configure(gas * 3, budget * 12n)
  assert.equal((await prepare(ids[4])).status, 200)
  assert.equal(snapshot().length, 5)
  const fresh = await request('quote')
  assert.equal(fresh.data.fee, String(BigInt(quotes[0].data.fee) * 3n))
  assert.equal((await prepare(fresh.data.ticket)).status, 200)
  assert.equal(snapshot().length, 6)
  await stop()
  assert.match(logs, /Service request failed upstream/)
  assert.doesNotMatch(logs, /fixture\.invalid|0x[a-f0-9]{40}|Request body/i)
  console.log('PASS relay failure log redaction')
  console.log('PASS recovery, previous quote and 3x gas on new quote')
} finally {
  await stop()
  rmSync(dir, { recursive: true, force: true })
}
