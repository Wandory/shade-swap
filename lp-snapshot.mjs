import { lpBatch } from './lp-config.js'
import {
  isAddress,
  zeroAddress,
  parseAbi,
  formatEther,
  formatUnits,
} from 'viem'
import { pool, token } from './engine.js'
import vault from './contracts/LiquidityVault.json' with { type: 'json' }

const defaultAddress = '0x070F5481F0d52a55f46b76457670B74B6083f6cA'
const manager = '0xbd216513d74c8cf14cf4747e6aaa6420ff64ee9e'
const view = '0x7ffe42c4a5deea5b0fec41c94c136cf115597227'
const event = vault.abi.find((x) => x.name === 'Invested')
const abi = parseAbi([
  'function getPositionLiquidity(uint256) view returns(uint128)',
  'function ownerOf(uint256) view returns(address)',
  'function balanceOf(address) view returns(uint256)',
  'function getSlot0(bytes32) view returns(uint160,int24,uint24,uint24)',
])
// Public vault events only. Never read or join swap orders or wallet history.
export function lpSnapshot(
  client,
  { address = defaultAddress, batch = '0.01', start = 26743783n } = {},
) {
  batch = lpBatch(batch).eth
  if (!isAddress(address) || address.toLowerCase() === zeroAddress)
    throw Error('Invalid LP vault')
  const seen = new Set()
  let next = BigInt(start),
    events = [],
    expires = 0,
    pending
  async function read() {
    const blockNumber = (await client.getBlockNumber({ cacheTime: 0 })) - 12n
    if (blockNumber < next - 1n) throw Error('Stale node')
    const call = (address, functionName, ...args) =>
      client.readContract({ address, abi, functionName, args, blockNumber })
    while (next <= blockNumber) {
      const toBlock = next + 9999n < blockNumber ? next + 9999n : blockNumber
      const logs = await client.getLogs({
        address,
        event,
        fromBlock: next,
        toBlock,
        strict: true,
      })
      for (const log of logs) {
        const id = String(log.args.id)
        if (seen.has(id)) continue
        seen.add(id)
        events.push(log)
      }
      next = toBlock + 1n
    }
    const [balance, dust, [sqrt]] = await Promise.all([
      client.getBalance({ address, blockNumber }),
      call(token, 'balanceOf', address),
      call(view, 'getSlot0', pool),
    ])
    const positions = []
    let total = balance
    for (const log of events) {
      const { id, ethUsed, tokensUsed, liquidity } = log.args
      total += ethUsed
      const item = {
        id: String(id),
        tx: log.transactionHash,
        block: Number(log.blockNumber),
        spent: formatEther(ethUsed),
        paired: formatUnits(tokensUsed, 6),
        initial: String(liquidity),
      }
      positions.unshift(item)
      try {
        const live = await call(manager, 'getPositionLiquidity', id)
        item.liquidity = String(live)
        // Full-range principal at spot, excluding uncollected trading fees.
        const ratio = Number(sqrt) / 2 ** 96,
          edge = 1.0001 ** (-887220 / 2)
        item.eth = (Number(live) * Math.max(0, 1 / ratio - edge)) / 1e18
        item.woct = (Number(live) * Math.max(0, ratio - edge)) / 1e6
        if (live) item.owner = await call(manager, 'ownerOf', id)
      } catch {
        item.unavailable = true
      }
    }
    return JSON.stringify({
      address,
      batch,
      block: Number(blockNumber),
      balance: formatEther(balance),
      dust: formatUnits(dust, 6),
      total: formatEther(total),
      positions,
    })
  }
  return () => {
    if (!pending || Date.now() >= expires) {
      expires = Infinity
      pending = read()
        .then((value) => {
          expires = Date.now() + 120000
          return value
        })
        .catch((e) => {
          expires = Date.now() + 15000
          throw e
        })
    }
    return pending
  }
}
