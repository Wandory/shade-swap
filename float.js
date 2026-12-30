// A small always-on-top window with the state of the swap. Besides being handy,
// it keeps this page visible to Chrome, which otherwise starves hidden tabs.
import { el } from './ui.js'
let win = null
let parts = null
let latest = null
let closeTimer
export function payoutFloat(pending, network, symbol) {
  if (pending === 'Delivering via NEAR Intents')
    return { state: 'Delivering to ' + network, hint: 'NEAR Intents · Keep this tab open', tone: '' }
  if (pending === 'Updating payout quote')
    return { state: 'Updating payout quote', hint: 'Automatic retry · Keep this tab open', tone: '' }
  if (pending)
    return { state: 'Needs you', hint: 'Open Shade Swap to continue', tone: 'stop' }
  return { state: 'Swap complete', hint: symbol + ' delivered on ' + network, tone: 'done' }
}
export const canFloat = () => 'documentPictureInPicture' in window
export const floating = () => !!win
function paint() {
  if (!win || !latest) return
  const { title, state, hint, step, total, tone = '' } = latest
  parts.state.textContent = state
  parts.hint.textContent = hint
  win.document.body.title = title
  win.document.body.className = 'float ' + tone
  parts.ring.style.strokeDashoffset = 1 - Math.min(1, (step + 0.5) / total)
}
export function setFloat(next) {
  clearTimeout(closeTimer)
  latest = next
  paint()
  if (next.tone === 'done') closeTimer = setTimeout(closeFloat, 20000)
}
export function closeFloat() {
  clearTimeout(closeTimer)
  win?.close()
  win = null
}
// Chrome opens it only shortly after a click, so failing here is normal.
export async function openFloat(onChange = () => {}) {
  if (win || !canFloat()) return !!win
  let next
  try {
    next = await documentPictureInPicture.requestWindow({
      width: 240,
      height: 56,
      // Always the lower right corner, where notifications appear.
      preferInitialWindowPlacement: true,
    })
  } catch {
    return false
  }
  win = next
  const doc = win.document
  doc.title = 'Shade Swap'
  for (const link of document.querySelectorAll('link[rel=stylesheet]')) {
    const copy = doc.createElement('link')
    copy.rel = 'stylesheet'
    copy.href = link.href
    doc.head.append(copy)
  }
  doc.body.className = 'float'
  const ring = el('div', '', 'floatRing'),
    text = el('div')
  ring.innerHTML =
    '<svg viewBox="0 0 36 36" fill="none" stroke-width="4" aria-hidden="true"><circle cx="18" cy="18" r="15"/><circle cx="18" cy="18" r="15" pathLength="1"/><path d="m12.5 18.5 4 4 7.5-8.5" stroke-linecap="round" stroke-linejoin="round" stroke-width="3"/></svg>'
  parts = {
    ring: ring.querySelectorAll('circle')[1],
    state: el('strong'),
    hint: el('span'),
  }
  text.append(parts.state, parts.hint)
  doc.body.append(ring, text)
  win.addEventListener('pagehide', () => {
    win = null
    onChange()
  })
  paint()
  onChange()
  return true
}
