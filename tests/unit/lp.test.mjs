import test from 'node:test'
import assert from 'node:assert/strict'
import { lpSnapshot } from '../../lp-snapshot.mjs'

test('LP snapshot counts each mint once, separates principal and cost, and ignores unrelated log data', async () => {
  let reads = 0
  const read = lpSnapshot({
    getBlockNumber: async () => 26743800n,
    getLogs: async ({ event, fromBlock, toBlock }) => {
      assert.equal(event.name, 'Invested')
      assert.equal(fromBlock, 26743783n)
      assert.equal(toBlock, 26743788n)
      reads++
      return [
        {
          blockNumber: 26743784n,
          transactionHash: '0xab',
          extra: 'private',
          args: {
            id: 123n,
            ethUsed: 10n ** 16n,
            tokensUsed: 5500000n,
            liquidity: 10n ** 12n,
          },
        },
      ]
    },
    getBalance: async () => 10n ** 15n,
    readContract: async ({ functionName }) =>
      ({
        balanceOf: 125n,
        getSlot0: [2n ** 96n],
        getPositionLiquidity: 10n ** 12n,
        ownerOf: 'collector',
      })[functionName],
  })
  const [a, b] = await Promise.all([read(), read()])
  assert.equal(a, b)
  assert.equal(reads, 1)
  assert.ok(!a.includes('private'))
  const data = JSON.parse(a)
  assert.equal(data.total, '0.011')
  assert.equal(data.dust, '0.000125')
  assert.equal(data.positions[0].owner, 'collector')
  assert.equal(data.positions[0].paired, '5.5')
  assert.equal(data.positions[0].eth, 0.000001)
})
test('unavailable vault logs never produce a false zero balance', async () => {
  const read = lpSnapshot({
    getBlockNumber: async () => 26743800n,
    getLogs: async () => {
      throw Error('RPC offline')
    },
  })
  await assert.rejects(read(), /RPC offline/)
})
