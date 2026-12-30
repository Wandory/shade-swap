import { gasFee } from './route.js'
// Local breakdowns never leave the browser. Do not retain identifiers here.
export function localMetrics(store, finishedAt) {
  const input = new Map(),
    output = new Map(),
    times = [],
    phases = [0, 0, 0, 0],
    external = []
  const add = (m, key, value) => m.set(key, (m.get(key) || 0) + value)
  let n = 0,
    volume = 0,
    fees = 0
  for (const key of Object.keys(store)) {
    if (!key.startsWith('veil.v4.')) continue
    try {
      const j = JSON.parse(store.getItem(key))
      if (j.step !== 'done' || j.recovered || j.back || !(Number(j.paid) > 0))
        continue
      const end = finishedAt(j)
      if (!end) continue
      const value = Number(j.paid) / 1e18
      if (!Number.isFinite(value)) continue
      const a = j.ingress?.network || 'Ethereum',
        b = j.onward?.network || 'Ethereum'
      if (typeof a !== 'string' || typeof b !== 'string') continue
      add(input, a, value)
      add(output, b, value)
      n++
      volume += value
      fees += (j.fee ? Number(gasFee(j)) : 0) / 1e18
      const t = j.times || {}
      const marks = [
        t.entry || j.created,
        t.registerB,
        t.lock,
        t.deploy,
        t.done,
      ]
      if (
        !marks.every((v, i) => Number.isFinite(v) && (!i || v >= marks[i - 1]))
      )
        continue
      const duration = (t.done - marks[0]) / 1000
      if (duration <= 0) continue
      times.push(duration)
      phases.forEach((v, i) => (phases[i] += (marks[i + 1] - marks[i]) / 1000))
      if (end >= j.created) external.push((end - j.created) / 1000)
    } catch {
      /* Ignore incomplete legacy records. */
    }
  }
  const rank = (map) => [...map].sort((a, b) => b[1] - a[1])
  return {
    input: rank(input),
    output: rank(output),
    n,
    volume,
    fees,
    times,
    phases,
    external,
  }
}
export function percentile(values, fraction) {
  if (!values.length) return null
  const a = values.slice().sort((a, b) => a - b)
  const index = (a.length - 1) * fraction,
    i = Math.floor(index)
  return a[i] + (a[Math.ceil(index)] - a[i]) * (index - i)
}
export function periods(batches, now, days) {
  const start = Math.floor(now / 86400000) + 1 - days
  const groups = [[], []]
  for (const b of batches) {
    const d = Date.parse(b.date) / 86400000
    if (d >= start - days && d < start + days)
      groups[d >= start ? 0 : 1].push(b)
  }
  return groups
}
