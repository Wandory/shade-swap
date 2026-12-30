// Small interface helpers: toasts, system notifications, key/value rows.
const icons = {
  ok: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  info: '<path d="M12 11v6M12 7.2v.1"/>',
  warn: '<path d="M12 6.5v7M12 17v.1"/>',
}
export function mark(kind) {
  const b = document.createElement('b')
  b.className = 'mark ' + kind
  b.innerHTML =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    (icons[kind] || icons.info) +
    '</svg>'
  return b
}
export function el(tag, text = '', cls = '') {
  const e = document.createElement(tag)
  if (cls) e.className = cls
  e.textContent = text
  return e
}
let host
function toastHost() {
  if (!host) {
    host = el('div', '', 'toasts')
    host.setAttribute('role', 'status')
    host.setAttribute('aria-live', 'polite')
    if (host.showPopover) host.popover = 'manual'
    document.body.append(host)
  }
  return host
}
// The top layer is ordered: re-open the host so it sits above a new dialog.
export function raiseToasts() {
  if (!host?.childElementCount || !host.showPopover) return
  if (host.matches(':popover-open')) host.hidePopover()
  host.showPopover()
}
export function toast(title, text = '', kind = 'ok') {
  const h = toastHost()
  const same = [...h.children].find((t) => t.dataset.title === title)
  same?.remove()
  while (h.childElementCount > 2) h.firstChild.remove()
  const t = el('div', '', 'toast ' + kind)
  t.dataset.title = title
  const body = el('div')
  body.append(el('strong', title))
  if (text) body.append(el('span', text))
  t.append(mark(kind), body)
  h.append(t)
  if (h.showPopover && !h.matches(':popover-open')) h.showPopover()
  setTimeout(
    () => {
      t.classList.add('leaving')
      setTimeout(() => {
        t.remove()
        if (!h.childElementCount && h.showPopover && h.matches(':popover-open'))
          h.hidePopover()
      }, 220)
    },
    kind === 'warn' ? 6500 : 3800,
  )
}
const NOTIFY = 'veil.notify'
export const canNotify = () => 'Notification' in window
export const notifyOn = () =>
  canNotify() &&
  Notification.permission === 'granted' &&
  localStorage.getItem(NOTIFY) === '1'
export async function setNotify(on) {
  if (on && Notification.permission !== 'granted')
    on = (await Notification.requestPermission()) === 'granted'
  localStorage.setItem(NOTIFY, on ? '1' : '0')
  return on
}
// No amounts or addresses: notifications can show on a locked screen.
export function notify(title, body) {
  if (!notifyOn() || !document.hidden) return
  try {
    const n = new Notification(title, { body, tag: 'veil' })
    n.onclick = () => {
      window.focus()
      n.close()
    }
  } catch {}
}
export function rows(list) {
  const dl = el('dl', '', 'rows')
  for (const [name, value, cls] of list) {
    if (value == null || value === '') continue
    const row = el('div', '', cls || '')
    row.append(el('dt', name), el('dd', value))
    dl.append(row)
  }
  return dl
}
export function pop(node) {
  node.classList.remove('pop')
  void node.offsetWidth
  node.classList.add('pop')
}
export function group(label, options, selected, onPick) {
  const g = el('div', '', 'segments')
  g.setAttribute('role', 'group')
  g.setAttribute('aria-label', label)
  const paint = (value) => {
    for (const b of g.children)
      b.setAttribute('aria-pressed', String(b.dataset.value === String(value)))
  }
  for (const [text, value] of options) {
    const b = el('button', text)
    b.type = 'button'
    b.dataset.value = value
    b.onclick = () => {
      paint(value)
      onPick(value)
    }
    g.append(b)
  }
  paint(selected)
  g.paint = paint
  return g
}
