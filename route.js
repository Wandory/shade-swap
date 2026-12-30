import {
  encodeDeployData,
  getContractAddress,
  concatHex,
  keccak256,
  encodeFunctionData,
  parseEventLogs,
  isAddress,
  zeroAddress,
} from 'viem'
import lpEntry from './contracts/LiquidityEntry.json' with { type: 'json' }
import compiled from './contracts/compiled.json' with { type: 'json' }
import intent from './contracts/intent.json' with { type: 'json' }
import { check, eq, bridgeAbi } from './ethereum.js'
import { bridge } from './engine.js'
import first from './contracts/compiled-v1.json' with { type: 'json' }
export const { Entry, Payout } = compiled
// The payout address depends on the bytecode, so an order keeps its version.
const payoutOf = (j) => (j.v === 3 ? intent : j.v === 2 ? Payout : first.Payout)
const entryOf = (j) => (j.v === 2 || j.v === 3 ? Entry : first.Entry)
export const proxy = '0x4e59b44847b379578588920ca78fbf26c0b4956c'
export function feeFor(gasPrice) {
  // About 1 million units are used. The rest covers gas rising on the way.
  return gasPrice * 2500000n
}
// The same top-up for everyone: a unique amount would mark the route.
const step = 50000n
export function splitReserve(a, standard) {
  return {
    reserve: String(a.a),
    funding: String(((a.b + step - 1n) / step) * step),
    topupFee: String(2n * standard),
  }
}
export function netInput(value, fee) {
  check(
    fee >= 0n && value > fee,
    'The amount is too small to cover the service fee.',
  )
  return value - fee
}
export const liquidityFee = (input) => BigInt(input) / 200n
export function feeTerms(input, gas, vault) {
  if (!vault) return { fee: String(gas) }
  const lp = liquidityFee(input)
  check(
    lp > 0n && BigInt(gas) > 0n && isAddress(vault) && !eq(vault, zeroAddress),
    'Invalid liquidity fee',
  )
  return { fee: String(BigInt(gas) + lp), liquidityFee: String(lp), vault }
}
export const gasFee = (j) =>
  BigInt(j.fee) - (j.vault ? liquidityFee(j.input) : 0n)
export function entryPlan(j) {
  const value = BigInt(j.input),
    fee = BigInt(j.fee)
  netInput(value, fee)
  check(
    isAddress(j.payee) && !eq(j.payee, zeroAddress),
    'The service payment address is missing',
  )
  return {
    data: encodeDeployData({
      ...(j.vault ? lpEntry : entryOf(j)),
      args: [
        j.octA,
        BigInt(j.minimum),
        BigInt(j.deadline),
        keccak256(j.ticket),
        j.payee,
        fee,
        ...(j.vault ? [j.vault] : []),
      ],
    }),
    value,
  }
}
export function payout(j) {
  const bytecode = encodeDeployData({
    ...payoutOf(j),
    args: [
      j.dest,
      BigInt(j.net),
      BigInt(j.floor),
      // Whoever may pay out at the current price besides the recipient.
      ...(j.v === 2 || j.v === 3 ? [j.atMarket ? j.relay : zeroAddress] : []),
      ...(j.v === 3
        ? [j.intent.address, BigInt(j.intent.min), BigInt(j.intent.until)]
        : []),
    ],
  })
  const address = getContractAddress({
    opcode: 'CREATE2',
    from: proxy,
    salt: j.salt,
    bytecode,
  })
  return {
    address,
    deploy: { to: proxy, data: concatHex([j.salt, bytecode]) },
    settle: {
      to: address,
      data: encodeFunctionData({ abi: Payout.abi, functionName: 'settle' }),
    },
  }
}
export function received(j, r) {
  check(
    r.status === 'success' && r.contractAddress,
    'The deposit transaction was not executed',
  )
  const event = (address, abi, eventName) =>
    parseEventLogs({
      abi,
      eventName,
      logs: r.logs.filter((l) => eq(l.address, address)),
    })[0]?.args
  const order = event(r.contractAddress, Entry.abi, 'Order')
  const burns = parseEventLogs({
    abi: bridgeAbi,
    eventName: 'BurnInitiated',
    logs: r.logs.filter((l) => eq(l.address, bridge)),
  }).map((l) => l.args)
  const burn = burns.find((b) => b.octraRecipient === j.octA)
  check(
    order &&
      burn &&
      order.ticket === keccak256(j.ticket) &&
      eq(order.payee, j.payee) &&
      order.fee === BigInt(j.fee) &&
      burn.octraRecipient === j.octA &&
      eq(burn.burner, r.contractAddress) &&
      burns.length === 1 &&
      burn.amount === order.amount &&
      order.amount >= BigInt(j.minimum),
    'Bridge events do not match this route',
  )
  return order.amount
}
// Selling below the agreed minimum is the recipient's own call.
export const settleFor = (j, floor) => ({
  to: payout(j).address,
  data: encodeFunctionData({
    abi: Payout.abi,
    functionName: 'settleFor',
    args: [floor],
  }),
})
export function paid(j, r) {
  const events = parseEventLogs({
    abi: Payout.abi,
    eventName: 'Paid',
    logs: r.logs.filter((l) => eq(l.address, payout(j).address)),
  })
  const p = events[0]?.args
  check(
    p &&
      (eq(p.recipient, j.dest) ||
        (j.v === 3 &&
          eq(p.recipient, j.intent.address) &&
          p.amount >= BigInt(j.intent.min))) &&
      p.amount >= (j.atMarket ? 1n : BigInt(j.anyPrice || j.floor)),
    'Check the payout amount',
  )
  if (j.v === 3) j.forwarded = eq(p.recipient, j.intent.address)
  return p.amount
}
