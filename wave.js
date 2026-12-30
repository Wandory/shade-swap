// Sweep a circular cross-section along a torus knot, with a radial normal.
const canvas = document.querySelector('canvas'),
  ctx = canvas.getContext('2d')
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const points = [],
  tau = 2 * Math.PI,
  { sin, cos, hypot } = Math
function path(t) {
  const r = 1.6 + 0.64 * cos(3 * t)
  return [r * sin(2 * t), -r * cos(2 * t), 0.96 * sin(3 * t)]
}
function unit(a) {
  return a.map((v) => v / hypot(...a))
}
function cross([x, y, z], [a, b, c]) {
  return [y * c - z * b, z * a - x * c, x * b - y * a]
}
for (let i = 0; i < 384; i++) {
  const t = (tau * i) / 384,
    p = path(t),
    v = unit(path(t + 0.0001).map((a, k) => a - p[k]))
  const n = unit(cross(v, [0, 0, 1])),
    m = cross(v, n)
  for (let j = 0; j < 52; j++) {
    const u = (tau * j) / 52,
      d = n.map((x, k) => x * cos(u) + m[k] * sin(u))
    points.push([...p.map((x, k) => x + 0.53 * d[k]), ...d])
  }
}
let last = -100
function paint(time) {
  const size = canvas.clientWidth
  if (!size || document.hidden) return
  const w = Math.round(size * Math.min(2, devicePixelRatio))
  if (canvas.width !== w) canvas.width = canvas.height = w
  const a = 0.23 + 0.28 * sin(time / 5700),
    b = 0.15 + 0.22 * cos(time / 4900),
    c = cos(a),
    s = sin(a),
    h = cos(b),
    g = sin(b)
  ctx.setTransform(w / 6, 0, 0, w / 6, w / 2, w * 0.54)
  ctx.clearRect(-3, -4, 6, 8)
  ctx.fillStyle = '#153fff'
  for (const [x, y, z, l, m, n] of points) {
    const u = x * c - z * s,
      v = x * s + z * c,
      depth = y * g + v * h,
      light = m * g + (l * s + n * c) * h
    const r = (0.009 + 0.011 * Math.abs(light)) * (1 + 0.12 * depth)
    ctx.globalAlpha = Math.max(0.15, 0.64 + 0.16 * depth + 0.18 * light)
    ctx.fillRect(u - r, y * h - v * g - r, 2 * r, 2 * r)
  }
}
function tick(t) {
  if (t - last > 48) {
    paint(t)
    last = t
  }
  if (!reduced.matches) requestAnimationFrame(tick)
}
new ResizeObserver(() => paint(last)).observe(canvas)
reduced.onchange = () => {
  if (!reduced.matches) requestAnimationFrame(tick)
}
tick(0)
