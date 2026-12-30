// Thread preference for local proofs. Safe to import outside a browser.
const KEY = 'veil.threads'
const TIMES = 'veil.speed'
const CAP = 32
const read = (key) => {
  try {
    return globalThis.window ? localStorage.getItem(key) : null
  } catch {
    return null
  }
}
const write = (key, value) => {
  try {
    localStorage.setItem(key, value)
  } catch {}
}
export const cores = () =>
  Math.max(1, globalThis.navigator?.hardwareConcurrency || 1)
// Shared memory needs a cross-origin isolated page. Without it: one thread.
export const threaded = () =>
  !!globalThis.crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined'
export const maxLanes = () => (threaded() ? Math.min(cores(), CAP) : 1)
export const clampLanes = (n, max = maxLanes()) =>
  Math.min(max, Math.max(1, Math.trunc(Number(n)) || 1))
export function presets(max = maxLanes()) {
  // Several proofs run at once, so more threads help. Leave some for the user.
  const list = [
    ['Light', Math.min(2, max)],
    ['Balanced', Math.min(4, max)],
    ['Recommended', defaultLanes(max)],
    ['Max', max],
  ]
  return list.filter(([, n], i) => i === 0 || n !== list[i - 1][1])
}
export const defaultLanes = (max = maxLanes()) =>
  Math.max(Math.min(4, max), Math.round(max * 0.75))
export function getLanes() {
  const saved = read(KEY)
  return saved ? clampLanes(saved) : defaultLanes()
}
export function setLanes(n) {
  const value = clampLanes(n)
  write(KEY, String(value))
  return value
}
export function speeds() {
  try {
    return JSON.parse(read(TIMES)) || {}
  } catch {
    return {}
  }
}
export function saveSpeed(lanes, seconds) {
  write(TIMES, JSON.stringify({ ...speeds(), [lanes]: seconds }))
}
