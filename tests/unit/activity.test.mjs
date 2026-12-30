import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { activity } from '../../activity.mjs'
test('release only closed groups of 15, with no route identifiers', () => {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE promised(ticket TEXT PRIMARY KEY,at INTEGER)')
  const a = activity(db),
    day = 86400000
  function add(i, t) {
    const id = 'private' + i
    db.prepare('INSERT INTO promised VALUES(?,?)').run(id, t)
    for (let j = 0; j < 2; j++) a.settle(id, 10n ** 15n, t - 900000, t)
  }
  for (let i = 0; i < 14; i++) add(i, day)
  assert.deepEqual(a.snapshot(day * 2).batches, [])
  add(14, day * 2)
  assert.deepEqual(a.snapshot(day * 2 + 1).batches, [])
  add(15, day * 3)
  const expected = [
    { date: '1970-01-03', swaps: 15, eth: 0.015, minutes: 15, launch: false },
  ]
  assert.deepEqual(activity(db).snapshot(day * 4).batches, expected)
  db.exec('INSERT INTO activity_baseline VALUES(1,0,6,0.0074,33)')
  assert.deepEqual(a.snapshot(day * 2).batches, [])
  assert.deepEqual(a.snapshot(day * 4).batches, [
    { date: '1970-01-03', swaps: 21, eth: 0.022, minutes: 20, launch: true },
  ])
  db.close()
})
test('time and fee distributions follow the group cutoff and deduplicate', () => {
  const db = new DatabaseSync(':memory:')
  db.exec('CREATE TABLE promised(ticket TEXT PRIMARY KEY,at INTEGER)')
  const a = activity(db),
    day = 86400000
  for (let i = 0; i < 15; i++) {
    const now = i < 14 ? day : 2 * day
    db.prepare('INSERT INTO promised VALUES(?,?)').run(String(i), now)
    for (let j = 0; j < 2; j++)
      a.settle(String(i), 10n ** 15n, now - (i + 10) * 60000, now, 10n ** 14n)
  }
  assert.equal(a.snapshot(2 * day).performance, undefined)
  assert.deepEqual(a.snapshot(3 * day).performance, {
    n: 15,
    median: 17,
    p90: 23,
    under20: 67,
    fees: 0.0015,
  })
  db.close()
})
import { localMetrics, periods, percentile } from '../../analytics.js'
test('local analytics excludes unfinished and recovered swaps and groups networks independently', () => {
  const sample = {
    step: 'done',
    created: 1,
    paid: '1000000000000000',
    times: { entry: 1, registerB: 1001, lock: 3001, deploy: 7001, done: 8001 },
    ingress: { network: 'Base' },
    onward: { network: 'Arbitrum' },
  }
  const store = {
    getItem(k) {
      return this[k]
    },
  }
  ;[
    sample,
    { ...sample, step: 'mint' },
    { ...sample, recovered: true },
  ].forEach((j, i) => (store['veil.v4.' + i] = JSON.stringify(j)))
  const totals = localMetrics(store, (j) => j.times.done)
  assert.deepEqual(totals.phases, [1, 2, 4, 1])
  assert.deepEqual(totals.output, [['Arbitrum', 0.001]])
  assert.deepEqual(totals.input, [['Base', 0.001]])
  assert.equal(percentile([2, 4], 0.5), 3)
  assert.deepEqual(
    periods(
      ['2026-01-15', '2026-01-08', '2026-01-01'].map((date) => ({ date })),
      Date.parse('2026-01-15'),
      7,
    ).map((a) => a.length),
    [1, 1],
  )
})
test('a failed metrics update rolls back settlement time and reservation together', () => {
  const db = new DatabaseSync(':memory:')
  db.exec(
    "CREATE TABLE promised(ticket TEXT PRIMARY KEY,at INTEGER);INSERT INTO promised VALUES('test',1)",
  )
  const a = activity(db)
  db.exec(
    "CREATE TRIGGER stop BEFORE INSERT ON activity_batches BEGIN SELECT RAISE(ABORT,'test rollback');END",
  )
  assert.throws(() => a.settle('test', 1n, 1, 2), /test rollback/)
  assert.equal(db.prepare('SELECT count(*) n FROM promised').get().n, 1)
  assert.equal(db.prepare('SELECT count(*) n FROM settled_at').get().n, 0)
  db.exec('DROP TRIGGER stop')
  a.settle('test', 1n, 1, 3)
  a.settle('test', 1n, 1, 4)
  assert.equal(db.prepare('SELECT at FROM settled_at').get().at, 3)
  assert.equal(db.prepare('SELECT count(*) n FROM promised').get().n, 0)
  db.close()
})
