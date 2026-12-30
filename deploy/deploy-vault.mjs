// Run only under the isolated fee signer, with its normal timer stopped.
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEther,
  formatEther,
  getContractAddress,
  isAddressEqual,
} from 'viem'
import { mainnet } from 'viem/chains'
import { privateKeyToAccount } from 'viem/accounts'
import vault from '../contracts/LiquidityVault.json' with { type: 'json' }
import { verifyVault } from '../liquidity.mjs'
import { check } from '../ethereum.js'
const env = process.env
const account = privateKeyToAccount(env.FEE_KEY)
const address = account.address
const transport = http(env.ETH_RPC || 'https://ethereum-rpc.publicnode.com')
const client = createPublicClient({ chain: mainnet, transport })
check(
  !env.LIQUIDITY_VAULT &&
    isAddressEqual(address, env.FEE_ADDRESS) &&
    (await client.getChainId()) === 1,
  'Check account, network and existing vault',
)
const nonce = await client.getTransactionCount({ address })
check(
  nonce ===
    (await client.getTransactionCount({ address, blockTag: 'pending' })),
  'Pending transaction',
)
const expected = getContractAddress({ from: address, nonce: BigInt(nonce) })
const data = vault.bytecode
const gas = ((await client.estimateGas({ account, data })) * 11n) / 10n
const { maxFeePerGas, maxPriorityFeePerGas } = await client.estimateFeesPerGas()
const cap = gas * maxFeePerGas
console.log(
  'Predicted vault',
  expected,
  'Maximum deployment gas in ETH',
  formatEther(cap),
)
if (process.argv.includes('--broadcast')) {
  check(
    isAddressEqual(expected, env.EXPECTED_VAULT) &&
      cap <= parseEther(env.MAX_DEPLOY_ETH) &&
      (await client.getBalance({ address })) >= cap,
    'Address or gas budget changed',
  )
  const wallet = createWalletClient({ chain: mainnet, transport, account })
  const hash = await wallet.sendTransaction({
    nonce,
    data,
    gas,
    maxFeePerGas,
    maxPriorityFeePerGas,
  })
  console.log('Deployment', hash)
  const r = await client.waitForTransactionReceipt({ hash, confirmations: 3 })
  check(
    r.status === 'success' && isAddressEqual(r.contractAddress, expected),
    'Deployment failed',
  )
  await verifyVault(client, expected, address)
  console.log('Verified vault', expected)
}
