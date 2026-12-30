import { encodeFunctionData, parseAbi, isAddressEqual } from 'viem'
import vault from './contracts/LiquidityVault.json' with { type: 'json' }
import { market, token } from './engine.js'
import { check } from './ethereum.js'

export async function verifyVault(client, address, owner) {
  check(
    (await client.getChainId()) === 1 &&
      (await client.getCode({ address })) === vault.runtime,
    'Unexpected liquidity vault',
  )
  const actual = await client.readContract({
    address,
    abi: vault.abi,
    functionName: 'owner',
  })
  check(isAddressEqual(actual, owner), 'Wrong liquidity owner')
}

export function allocation(amount, rate, previous, dust) {
  const unit = 10n ** 14n
  check(
    rate > 0n &&
      previous > 0n &&
      rate * 100n >= previous * 98n &&
      rate * 100n <= previous * 102n,
    'Unstable wOCT price',
  )
  const equivalent = (dust * unit) / rate
  // A large unsolicited token transfer must not disable normal batches.
  const buy =
    ((amount - (equivalent < amount / 2n ? equivalent : 0n)) * 1000n) / 1997n
  return { buy, fair: (buy * rate) / unit }
}

export async function investment(client, address, amount) {
  const block = (await client.getBlockNumber({ cacheTime: 0 })) - 1n
  const [current, old, dust] = await Promise.all([
    market(client, block),
    market(client, block - 30n),
    client.readContract({
      address: token,
      abi: parseAbi(['function balanceOf(address) view returns(uint256)']),
      functionName: 'balanceOf',
      args: [address],
      blockNumber: block,
    }),
  ])
  const [rate, previous] = await Promise.all([
    current.quote(true, 10n ** 14n),
    old.quote(true, 10n ** 14n),
  ])
  const { buy, fair } = allocation(amount, rate, previous, dust)
  const expected = await current.quote(true, buy)
  check(expected * 1000n >= fair * 995n, 'Batch price impact too high')
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 180)
  const args = [amount, buy, (expected * 995n) / 1000n, deadline]
  return {
    to: address,
    data: encodeFunctionData({ abi: vault.abi, functionName: 'invest', args }),
  }
}
