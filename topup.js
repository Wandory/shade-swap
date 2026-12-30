// Decides when collected fees move to the relay wallet. One transfer per batch.
export function planTopup({ collected, relay, fee, gasPrice, batch, target }) {
  if (fee <= 0n || collected <= 0n)
    return { send: 0n, reason: 'nothing collected' }
  const low = relay < fee * 20n
  // Enough for one or two swaps only: move whatever there is. Being able to pay
  // comes before mixing the fees of many users.
  const empty = relay < fee * 3n
  // Otherwise wait for a batch, or for ten fees when the relay is running out: a
  // small transfer would point to single users.
  const needed = empty ? 1n : fee * BigInt(low ? Math.min(10, batch) : batch)
  if (collected < needed)
    return { send: 0n, reason: low ? 'relay is low' : 'batch is not full' }
  const room = fee * BigInt(target) - relay
  if (room <= 0n) return { send: 0n, reason: 'relay is full' }
  const cost = 21000n * gasPrice * 3n
  const available = collected - cost
  const send = available < room ? available : room
  if (send < cost * 10n) return { send: 0n, reason: 'gas is too high' }
  return { send, reason: low ? 'relay is low' : 'batch is full' }
}
// Decides when collected ETH becomes OCT for the relay. One purchase per batch,
// with limits on size, price and frequency.
export function planOct({
  oct,
  low,
  want,
  collected,
  gasPrice,
  lastBuy,
  now,
  rate,
  largest,
}) {
  if (oct >= low) return { spend: 0n, reason: 'enough OCT' }
  // The bridge needs time. Never buy again while the last batch may be on its way.
  if (now - lastBuy < 6 * 3600000)
    return { spend: 0n, reason: 'the last purchase may still be in the bridge' }
  if (rate <= 0n) return { spend: 0n, reason: 'no price' }
  // rate: OCT units for one ETH.
  let spend = ((want - oct) * 10n ** 18n) / rate
  if (spend > largest) spend = largest
  const gas = 450000n * gasPrice * 3n
  if (collected < gas) return { spend: 0n, reason: 'not enough collected ETH' }
  if (spend > collected - gas) spend = collected - gas
  // Gas must stay a small part of the purchase, unless OCT is nearly gone.
  const cost = 350000n * gasPrice
  const worth = oct < low / 4n ? cost : cost * 3n
  if (spend < worth)
    return { spend: 0n, reason: 'the purchase would mostly pay for gas' }
  return { spend, reason: 'OCT is low' }
}
