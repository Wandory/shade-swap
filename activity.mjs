const minimum = 15
const day = (t) => Math.floor(t / 86400000)
const date = (d) => new Date(d * 86400000).toISOString().slice(0, 10)
export function activity(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS settled_at(ticket TEXT PRIMARY KEY, at INTEGER);
 CREATE TABLE IF NOT EXISTS activity_baseline(id INTEGER PRIMARY KEY CHECK(id=1),day INTEGER,swaps INTEGER,eth REAL,minutes INTEGER);
 CREATE TABLE IF NOT EXISTS activity_batches(day INTEGER PRIMARY KEY,swaps INTEGER,eth REAL,seconds INTEGER);
 CREATE TABLE IF NOT EXISTS activity_distribution(day INTEGER,minute INTEGER,n INTEGER,fees REAL,fast INTEGER,PRIMARY KEY(day,minute));`)
  const release = db.prepare('DELETE FROM promised WHERE ticket=? RETURNING at')
  const last = db.prepare(
    'SELECT day,swaps FROM activity_batches ORDER BY day DESC LIMIT 1',
  )
  const insert = db.prepare('INSERT INTO activity_batches VALUES(?,1,?,?)')
  const update = db.prepare(
    'UPDATE activity_batches SET day=?,swaps=swaps+1,eth=eth+?,seconds=seconds+? WHERE day=?',
  )
  return {
    settle(ticket, wei, start, now = Date.now(), fee) {
      // Consume the relay reservation exactly once, even on overlapping status requests.
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('INSERT OR IGNORE INTO settled_at VALUES(?,?)').run(
          ticket,
          now,
        )
        if (release.get(ticket)) {
          const prev = last.get(),
            d = day(now),
            eth = Number(wei) / 1e18,
            seconds = Math.max(0, Math.round((now - start) / 1000))
          const fresh = !prev || (prev.day < d && prev.swaps >= minimum)
          const group = fresh ? d : Math.max(d, prev.day)
          if (fresh) insert.run(group, eth, seconds)
          else {
            update.run(group, eth, seconds, prev.day)
            if (group !== prev.day)
              db.prepare(
                'UPDATE activity_distribution SET day=? WHERE day=?',
              ).run(group, prev.day)
          }
          if (fee != null)
            db.prepare(
              `INSERT INTO activity_distribution VALUES(?,?,1,?,?)
            ON CONFLICT(day,minute) DO UPDATE SET n=n+1,fees=fees+excluded.fees,fast=fast+excluded.fast`,
            ).run(
              group,
              Math.round(seconds / 60),
              Number(fee) / 1e18,
              Number(seconds < 1200),
            )
        }
        db.exec('COMMIT')
      } catch (e) {
        db.exec('ROLLBACK')
        throw e
      }
    },
    snapshot(now = Date.now()) {
      const rows = db
        .prepare(
          'SELECT * FROM activity_batches WHERE day<? AND swaps>=? ORDER BY day',
        )
        .all(day(now), minimum)
      const launch = db
        .prepare('SELECT * FROM activity_baseline WHERE id=1')
        .get()
      // Never publish the small historical seed on its own or use it to meet the threshold.
      if (launch && rows.length) {
        rows[0].seconds += launch.minutes * 60 * launch.swaps
        rows[0].eth += launch.eth
        rows[0].swaps += launch.swaps
      }
      const distribution = db
        .prepare(
          `SELECT minute,sum(n) AS n,sum(fees) AS fees,sum(fast) AS fast
        FROM activity_distribution JOIN activity_batches USING(day)
        WHERE day<? AND swaps>=? GROUP BY minute ORDER BY minute`,
        )
        .all(day(now), minimum)
      const sum = (k) => distribution.reduce((a, b) => a + b[k], 0)
      const n = sum('n')
      function percentile(q) {
        let count = 0
        return distribution.find((b) => (count += b.n) >= q * n).minute
      }
      return {
        ...(n >= minimum
          ? {
              performance: {
                n,
                median: percentile(0.5),
                p90: percentile(0.9),
                under20: Math.round((100 * sum('fast')) / n),
                fees: Number(sum('fees').toPrecision(2)),
              },
            }
          : {}),
        minimum,
        batches: rows.map((r, i) => ({
          date: date(r.day),
          swaps: r.swaps,
          eth: Number(r.eth.toPrecision(2)),
          minutes: Math.round(r.seconds / 60 / r.swaps),
          launch: !!launch && i === 0,
        })),
      }
    },
  }
}
