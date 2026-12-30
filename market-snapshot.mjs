import { market, limits } from './engine.js'
// All visitors share one read-only, fixed-size simulation. No request parameters.
async function readMarket(client) {
  const block = (await client.getBlockNumber({ cacheTime: 0 })) - 1n
  const result = await Promise.allSettled([
    limits(client, block, 0n, 0n),
    client.getGasPrice(),
    (async () => {
      const { quote, key } = await market(client, block)
      const sizes = [1, 10, 50, 100, 500, 1000, 5000, 10000]
      const amounts = await Promise.all(
        sizes.map(async (n) => {
          try {
            return Number(await quote(true, BigInt(n) * 10n ** 14n)) / 1e6
          } catch {
            return null
          }
        }),
      )
      if (!amounts[0]) throw Error()
      return { sizes, amounts, fee: key[2] }
    })(),
  ])

  const [bridge, gas, pool] = result.map((v) => v.value)
  return JSON.stringify({ bridge, gas, pool, block }, (_, v) =>
    typeof v === 'bigint' ? String(v) : v,
  )
}
export function marketSnapshot(client) {
  let pending,
    expires = 0
  return function snapshot() {
    if (!pending || Date.now() >= expires) {
      expires = Date.now() + 120000
      pending = readMarket(client)
    }
    return pending
  }
}
