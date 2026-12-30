// Read-only mainnet simulation. No wallet or private key required.
import { createPublicClient, http, parseEther, padHex, toHex } from 'viem'
import vault from './LiquidityVault.json' with { type: 'json' }
import { investment } from '../liquidity.mjs'
const client = createPublicClient({
  transport: http(
    process.env.ETH_RPC || 'https://ethereum-rpc.publicnode.com',
    { retryCount: 0 },
  ),
})
const account = '0x1000000000000000000000000000000000000001'
const address = '0x1000000000000000000000000000000000000002'
const amount = parseEther('0.01')
const tx = await investment(client, address, amount)
const stateOverride = [
  {
    address,
    code: vault.runtime,
    balance: amount,
    stateDiff: [{ slot: padHex('0x00'), value: padHex(account) }],
  },
  { address: account, balance: parseEther('1') },
]
const block = await client.getBlock()
console.log(
  'clock offset',
  Number(block.timestamp) - Math.floor(Date.now() / 1000),
)
await client.call({ account, ...tx, stateOverride })
console.log('Simulated full-range mint and NFT ownership check passed')

const { entryPlan, feeTerms } = await import('../route.js')
const deposit = entryPlan({
  v: 2,
  input: amount,
  ...feeTerms(amount, parseEther('0.001'), address),
  payee: account,
  minimum: 1n,
  deadline: block.timestamp + 240n,
  ticket: '0x' + '04'.repeat(32),
  octA: 'oct' + 'A'.repeat(44),
})
await client.call({ account, ...deposit, stateOverride })
console.log('Simulated entry, fee split and bridge burn passed')
