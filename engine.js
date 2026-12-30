import {
  parseAbi,
  parseEther,
  encodeAbiParameters,
  parseAbiParameters,
  keccak256,
  zeroAddress,
} from 'viem'
export const token = '0x4647e1fe715c9e23959022c2416c71867f5a6e80'
export const pool =
  '0x5eb459d3fc44f3f412ef43f93fa1e44ecb4ca9cb62a16bcbd94b5d0b834ff854'
export function amount(str) {
  if (!/^\d{1,12}([.,]\d{0,18})?$/.test(str)) return 0n
  return parseEther(str.replace(',', '.'))
}
export const feeModel = (x) => (((x * 997n) / 1000n) * 997n) / 1000n
export async function market(client, blockNumber) {
  const key = await client.readContract({
    blockNumber,
    address: '0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e',
    abi: parseAbi([
      'function poolKeys(bytes25) view returns (address,address,uint24,int24,address)',
    ]),
    functionName: 'poolKeys',
    args: [pool.slice(0, 52)],
  })
  const id = keccak256(
    encodeAbiParameters(
      parseAbiParameters('address,address,uint24,int24,address'),
      key,
    ),
  )
  if (id !== pool || key[0] !== zeroAddress || key[1].toLowerCase() !== token)
    throw Error('Pool mismatch')
  async function quote(direction, value) {
    if (value <= 0n || value >= 2n ** 128n) throw Error('Amount')
    const { result } = await client.simulateContract({
      blockNumber,
      address: '0x99bd42b2b22e531f283b7f8a86dff631eb16a9d1',
      abi: parseAbi([
        'function quoteExactInputSingle(((address,address,uint24,int24,address),bool,uint128,bytes)) returns (uint256,uint256)',
      ]),
      functionName: 'quoteExactInputSingle',
      args: [[key, direction, value, '0x']],
    })
    if (!result[0]) throw Error('No liquidity')
    return result[0]
  }
  return { key, quote }
}
export async function estimate(client, input, reserve) {
  // One block behind the tip: public nodes do not all have the newest one.
  const blockNumber = (await client.getBlockNumber({ cacheTime: 0 })) - 1n
  const { key, quote } = await market(client, blockNumber)
  const oct = await quote(true, input)
  const [output, bridgeState] = await Promise.all([
    quote(false, oct - reserve),
    limits(client, blockNumber, oct, oct - reserve),
  ])
  // The same trip at the price of a tiny amount shows what the pool's size costs.
  const tiny = 10n ** 14n
  const there = await quote(true, tiny)
  const back = await quote(false, there)
  const ideal = (((input * there) / tiny - reserve) * back) / there
  const part = (x, whole) =>
    whole > 0n && x > 0n ? Number((x * 100000n) / whole) / 1000 : 0
  return {
    oct,
    output,
    bridgeState,
    blockNumber,
    fee: key[2],
    impact: part(ideal - output, ideal),
    poolFee: part(tiny - back, tiny),
  }
}
export const bridge = '0xe7ed69b852fd2a1406080b26a37e8e04e7da4cae'
const fields = [
  'burnCapDaily',
  'burnCapPerTx',
  'burnedToday',
  'lastBurnDay',
  'mintCapDaily',
  'mintCapPerTx',
  'mintedToday',
  'lastMintDay',
  'paused',
  'wOCT',
]
export function capacity(values, day, incoming, outgoing) {
  const [
    burnMax,
    burnLimit,
    burnUsed,
    burnDay,
    mintMax,
    mintLimit,
    mintUsed,
    mintDay,
    paused,
    asset,
  ] = values
  if (asset.toLowerCase() !== token) throw Error('Bridge token mismatch')
  const burn = burnMax - (burnDay === day ? burnUsed : 0n)
  const mint = mintMax - (mintDay === day ? mintUsed : 0n)
  const reason = paused
    ? 'The bridge is paused'
    : incoming > burnLimit || outgoing > mintLimit
      ? 'Above the bridge limit for one transfer'
      : incoming > burn || outgoing > mint
        ? 'Not enough daily bridge capacity left'
        : ''
  return { reason, burn, mint, burnLimit, mintLimit, burnMax, mintMax, paused }
}
export async function limits(client, blockNumber, incoming, outgoing) {
  const [block, values] = await Promise.all([
    client.getBlock({ blockNumber }),
    client.multicall({
      blockNumber,
      allowFailure: false,
      multicallAddress: '0xca11bde05977b3631167028862be2a173976ca11',
      contracts: fields.map((functionName) => ({
        address: bridge,
        functionName,
        abi: parseAbi([
          'function ' +
            functionName +
            '() view returns (' +
            (functionName === 'paused'
              ? 'bool'
              : functionName === 'wOCT'
                ? 'address'
                : 'uint256') +
            ')',
        ]),
      })),
    }),
  ])
  return capacity(values, block.timestamp / 86400n, incoming, outgoing)
}
