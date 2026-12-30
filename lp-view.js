import { el } from './ui.js'

const number = (n) =>
  Number(n).toLocaleString('en-US', { maximumSignificantDigits: 6 })
const eth = (n) => number(n) + ' ETH'
const token = (n) => number(n) + ' wOCT'

function explorer(label, path) {
  const a = el('a', label + ' ↗')
  a.href = 'https://etherscan.io/' + path
  a.target = '_blank'
  a.rel = 'noopener noreferrer'
  return a
}
function row(name, value) {
  const line = el('div', '', 'metricRow')
  line.append(el('span', name), el('b', value))
  return line
}
export function renderLP(host, data) {
  const { balance, dust, positions, address, block, total } = data
  const batch = Number(data.batch || 0.01)
  const amount = Number(balance),
    share = Math.min(100, (amount / batch) * 100)
  const active = positions.filter((p) => Number(p.liquidity) > 0)
  const unknown = positions.some((p) => p.unavailable)
  const grid = el('div', '', 'statGrid lpGrid')
  const progress = el('div', '', 'stat lpProgress')
  const track = el('div', '', 'lpTrack')
  const fill = el('div')
  fill.style.width = share + '%'
  track.append(fill)
  progress.append(
    el('span', 'Next liquidity batch'),
    el('strong', eth(amount)),
    track,
    el(
      'small',
      amount >= batch
        ? 'Threshold reached · awaiting execution'
        : eth(batch - amount) + ' to go · ' + number(share) + '% funded',
    ),
  )
  grid.append(progress)
  function stat(title, value, sub) {
    const box = el('div', '', 'stat')
    box.append(el('span', title), el('strong', value), el('small', sub))
    grid.append(box)
  }
  stat('Total vault inflow', eth(total), 'Includes any direct ETH transfers')
  stat(
    'Active positions',
    unknown ? '—' : String(active.length),
    positions.length + ' minted · full range',
  )
  const vault = el('div', '', 'stat lpSummary')
  vault.append(
    el('b', 'Vault accounting'),
    row(
      'ETH used in batches',
      eth(positions.reduce((s, p) => s + Number(p.spent), 0)),
    ),
    row(
      'wOCT paired at mint',
      token(positions.reduce((s, p) => s + Number(p.paired), 0)),
    ),
    row('wOCT carried forward', token(dust)),
    explorer('View vault', 'address/' + address),
  )
  const assets = el('div', '', 'stat lpSummary')
  assets.append(
    el('b', 'Current pool holdings'),
    row('ETH', unknown ? '—' : eth(active.reduce((s, p) => s + p.eth, 0))),
    row('wOCT', unknown ? '—' : token(active.reduce((s, p) => s + p.woct, 0))),
    el(
      'small',
      'Estimated principal across all vault-minted NFTs, including transferred positions. Unclaimed trading fees excluded.',
    ),
  )
  grid.append(vault, assets)
  const ledger = el('div', '', 'lpLedger')
  if (!positions.length) {
    const empty = el('div', '', 'stat')
    empty.append(
      el('b', 'Waiting for the first position'),
      el(
        'small',
        'Each swap contributes 0.5% of its ETH input. At ' +
          eth(batch) +
          ' the fee wallet can open a position. Gas costs, price movement or relay funding may delay a batch.',
      ),
    )
    ledger.append(empty)
  }
  for (const p of positions) {
    const item = el('details', '', 'stat')
    const summary = el('summary')
    summary.append(
      el('b', 'NFT #' + p.id),
      el(
        'span',
        p.unavailable
          ? 'Unavailable'
          : p.liquidity === '0'
            ? 'No liquidity'
            : p.initial === p.liquidity
              ? 'Active'
              : 'Active · changed',
      ),
      el('b', eth(p.spent)),
    )
    item.append(
      summary,
      row('Mint block', numberBlock(p.block)),
      row('ETH used incl. swap', eth(p.spent)),
      row('wOCT paired at mint', token(p.paired)),
      row('Initial liquidity units', p.initial),
    )
    if (!p.unavailable)
      item.append(
        row('Current liquidity units', p.liquidity),
        row('Estimated principal', eth(p.eth) + ' + ' + token(p.woct)),
      )
    const links = el('div', '', 'lpLinks')
    links.append(
      explorer('Mint transaction', 'tx/' + p.tx),
      explorer(
        'Position NFT',
        'nft/0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e/' + p.id,
      ),
    )
    if (p.owner) links.append(explorer('Current owner', 'address/' + p.owner))
    item.append(links)
    ledger.append(item)
  }
  host.replaceChildren(
    grid,
    el('h2', 'Position history'),
    el('p', 'Uniswap v4 · wOCT / ETH · 0.30% pool fee'),
    ledger,
    el(
      'p',
      'Ethereum block ' +
        numberBlock(block) +
        ' · 12 blocks behind chain tip · cached for 2 minutes',
    ),
  )
}
const numberBlock = (n) => Number(n).toLocaleString('en-US')
export async function showLP(panel) {
  const head = el('div', '', 'chartHead')
  const reload = el('button', 'Refresh ↻', 'reloadData')
  head.append(el('h2', 'wOCT / ETH'), reload)
  const host = el('div', 'Reading the liquidity vault…')
  panel.append(head, el('p', '0.5% liquidity fee · gas paid separately'), host)
  async function refresh() {
    reload.disabled = true
    try {
      const r = await fetch('/service/liquidity', {
        credentials: 'omit',
        cache: 'no-store',
        signal: AbortSignal.timeout(20000),
      })
      if (!r.ok) throw Error()
      renderLP(host, await r.json())
    } catch {
      host.textContent =
        'Vault data is temporarily unavailable. Try refreshing in a moment.'
    } finally {
      reload.disabled = false
    }
  }
  reload.onclick = refresh
  await refresh()
}
