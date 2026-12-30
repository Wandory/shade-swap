import {
  createPublicClient,
  http,
  parseEther,
  formatEther,
  formatUnits,
} from 'viem'
import { mainnet } from 'viem/chains'
import { dryRun } from './trial.js'
import { unpaused } from './octra.js'
import { entryPlan } from './route.js'
import { quote } from './service.mjs'
const client = createPublicClient({
  chain: mainnet,
  transport: http(process.env.ETH_RPC || 'https://ethereum-rpc.publicnode.com'),
})
const x = parseEther(process.argv[2] || '0.002')
const q = await quote()

console.log('Execution configured:', q.enabled)
console.log('OCT the service pays for B:', formatUnits(BigInt(q.funding), 6))
console.log(
  'Service fee ETH:',
  formatEther(BigInt(q.fee)),
  'Input ETH:',
  formatEther(x),
)
if (x <= BigInt(q.fee)) throw Error('Amount cannot cover fees')
const r = await dryRun(client, x - BigInt(q.fee), BigInt(q.reserve))
console.log('Simulated pool round trip without bridge ETH:', formatEther(r.out))
{
  const account = '0x1000000000000000000000000000000000000011'
  const plan = entryPlan({
    ...q,
    payee: q.payee || account,
    input: x,
    minimum: 1n,
    octA: 'oct4XmjKEd9A96KhoMX94zWJmd28dcPisbWGYWtad1dQ9v5',
  })
  const result = await client.call({
    ...plan,
    account,
    stateOverride: [{ address: account, balance: x + 10n ** 18n }],
  })
  console.log('Simulated Entry:', Boolean(result.data))
}
await unpaused()
console.log('Octra vault not paused. No transaction submitted.')
if (!q.enabled) process.exitCode = 2
