import {
  encodeFunctionData,
  parseAbi,
  decodeFunctionData,
  formatUnits,
} from 'viem'
import { bridge, limits } from './engine.js'
export const bridgeAbi = parseAbi([
  'function burnToOctra(string,uint256) returns(uint64,bytes32)',
  'function verifyAndMint(uint64,(uint8,uint8,uint64,uint64,bytes32,bytes32,bytes32,address,uint128,uint64),bytes32[],uint32) returns(bytes32)',
  'event BurnInitiated(bytes32 indexed burnId,address indexed burner,string octraRecipient,uint256 amount,uint64 nonce)',
  'event MintFinalized(bytes32 indexed messageId,uint64 indexed epochId,address indexed recipient,uint256 amount)',
])
// A message written for the user. `retry` marks a wait the route may poll through.
export class Notice extends Error {
  constructor(message, { retry = false } = {}) {
    super(message)
    this.name = 'Notice'
    this.retry = retry
  }
}
// Decides whether a failed step runs again by itself. Only a check that found
// something wrong stops a route: repeating cannot fix a mismatch. Trouble with a
// node, the network or the service passes, and every step looks for what it has
// already sent before sending anything.
export function patience(e) {
  if (e?.code === 4001) return 0
  if (e?.retry) return 400
  if (e instanceof Notice) return 0
  // The prover itself failed: a few tries, then tell the user.
  if (/WebAssembly|Octra check|calculation/i.test(e?.message)) return 3
  return 200
}
export function check(ok, msg, options) {
  if (!ok) throw new Notice(msg, options)
}
export const eq = (x, y) =>
  typeof x === 'string' &&
  typeof y === 'string' &&
  x.toLowerCase() === y.toLowerCase()
export const units = (x) => formatUnits(BigInt(x), 6)
export function claimData(data, epoch, dest, quantity, leaf) {
  const { functionName, args } = decodeFunctionData({ abi: bridgeAbi, data })
  check(
    functionName === 'verifyAndMint' &&
      args[0] === BigInt(epoch) &&
      eq(args[1][7], dest) &&
      args[1][8] === quantity &&
      args[2].length <= 64 &&
      args[3] === leaf &&
      encodeFunctionData({
        abi: bridgeAbi,
        functionName,
        args,
      }).toLowerCase() === data.toLowerCase(),
    'Bridge data does not match this route',
  )
  return { to: bridge, data, value: 0n }
}
export async function checkCaps(client, incoming, outgoing) {
  const state = await limits(
    client,
    await client.getBlockNumber({ cacheTime: 0 }),
    incoming,
    outgoing,
  )
  check(!state.reason, state.reason)
}
export async function identity(provider, expected) {
  const [a] = await provider.request({ method: 'eth_accounts' })
  check(
    eq(a, expected),
    'Select this account in your Ethereum wallet: ' + expected,
  )
  check(
    (await provider.request({ method: 'eth_chainId' })) === '0x1',
    'Switch to Ethereum Mainnet',
  )
}
export async function simulate(client, account, { to, value, data }) {
  const params = { account, to, value, data }
  await client.call(params)
  const gas = await client.estimateGas(params)
  const price = await client.getGasPrice()
  check(
    (await client.getBalance({ address: account })) >= value + gas * price,
    'Not enough ETH to cover the amount and gas',
  )
  return formatUnits(gas * price, 18)
}
