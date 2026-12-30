import { el } from './ui.js'
const palette = {
  Serenity: '#92a8d1',
  Iris: '#4938dc',
  Blue: '#1555ce',
  Lagoon: '#006f87',
  Jade: '#007659',
  Forest: '#357021',
  Ochre: '#965800',
  Ember: '#bb410c',
  Coral: '#c33042',
  Rose: '#c41968',
  Plum: '#922894',
  Violet: '#772adc',
  Ink: '#17171e',
}
let current = 'Serenity'
function apply(name) {
  if (!Object.hasOwn(palette, name)) return
  current = name
  const root = document.documentElement
  root.dataset.accent = name
  root.style.setProperty('--accent', palette[name])
}
try {
  apply(localStorage.getItem('shade.accent') || current)
} catch {
  apply(current)
}
export function chooseAccent(content) {
  const box = el('div', '', 'palette'),
    label = el('strong'),
    choices = el('div')
  function paint() {
    label.textContent = 'Accent · ' + current
    for (const button of choices.children)
      button.setAttribute('aria-pressed', String(current === button.title))
  }
  for (const [name, color] of Object.entries(palette)) {
    const button = el('button')
    button.title = name
    button.setAttribute('aria-label', name)
    button.style.setProperty('--swatch', color)
    button.onclick = () => {
      apply(name)
      paint()
      try {
        localStorage.setItem('shade.accent', name)
      } catch {}
    }
    choices.append(button)
  }
  box.append(label, choices)
  content.append(box)
  paint()
}
