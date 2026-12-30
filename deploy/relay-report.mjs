// Receives only top-up transaction references from the timer journal.
// No wallet keys or order data. Keep verified references private for deduplication.
import { readFileSync, writeFileSync, renameSync, existsSync } from 'node:fs'
import { createPublicClient, http, parseEventLogs } from 'viem'
import { bridgeAbi } from '../ethereum.js'
import { bridge } from '../engine.js'
const file = '/var/lib/veil/relay-receipts.json'
const known = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {}
const rpc = createPublicClient({
  transport: http('https://ethereum-rpc.publicnode.com'),
})
const head = await rpc.getBlockNumber()
const items = readFileSync(0, 'utf8').split(/\r?\n/)
for (const line of items) {
  const match = /^(sent|spent) .* (0x[a-fA-F0-9]{64})$/.exec(line)
  if (!match || known[match[2]]) continue
  const [, kind, hash] = match
  try {
    const r = await rpc.getTransactionReceipt({ hash })
    if (r.status !== 'success' || head - r.blockNumber < 12n) continue
    const tx = await rpc.getTransaction({ hash })
    if ((kind === 'sent') !== Boolean(tx.to) || !tx.value) continue
    const burn = parseEventLogs({
      abi: bridgeAbi,
      eventName: 'BurnInitiated',
      logs: r.logs.filter((l) => l.address.toLowerCase() === bridge),
    })[0]
    if (kind === 'spent' && !burn) continue
    known[hash] = {
      gas: tx.to ? Number(tx.value) / 1e18 : 0,
      oct: burn ? Number(burn.args.amount) / 1e6 : 0,
      cost: burn ? Number(tx.value) / 1e18 : 0,
    }
  } catch {
    console.warn('Receipt not ready')
  }
}
function save(path, value) {
  writeFileSync(path + '.new', JSON.stringify(value), { mode: 0o600 })
  renameSync(path + '.new', path)
}
save(file, known)
const rows = Object.values(known)
const sum = (k) => Number(rows.reduce((s, r) => s + r[k], 0).toPrecision(2))
const report = '/var/lib/veil/relay-report.json'
const published = existsSync(report)
  ? JSON.parse(readFileSync(report, 'utf8')).transfers
  : 0
if (rows.length >= published + 3)
  save(report, {
    transfers: rows.length,
    eth: sum('gas'),
    oct: sum('oct'),
    purchase: sum('cost'),
  })
console.log('Verified top-ups:', rows.length)
