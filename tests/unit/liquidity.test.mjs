import test from 'node:test'
import assert from 'node:assert/strict'
import { parseEther, zeroAddress } from 'viem'
import { feeTerms, gasFee, netInput, entryPlan, Entry } from '../../route.js'
import { allocation, verifyVault } from '../../liquidity.mjs'
import vaultCode from '../../contracts/LiquidityVault.json' with { type: 'json' }
const vault = '0x' + '11'.repeat(20)
const owner = '0x' + '22'.repeat(20)
test('0.5% of ETH before operating costs, rounded down, never part of the gas budget', () => {
  const input = parseEther('1') + 199n
  const gas = parseEther('0.001')
  const q = feeTerms(input, gas, vault)
  assert.equal(q.liquidityFee, String(parseEther('0.005')))
  assert.equal(gasFee({ ...q, input }), gas)
  assert.equal(netInput(input, BigInt(q.fee)), parseEther('0.994') + 199n)
  assert.throws(() => feeTerms(199n, gas, vault))
  assert.throws(() => feeTerms(input, gas, zeroAddress))
  assert.throws(() => netInput(200n, BigInt(feeTerms(200n, gas, vault).fee)))
})
test('old tickets keep their original deployment, new entries commit to the vault', () => {
  const j = {
    v: 2,
    input: '1000000',
    payee: owner,
    octA: 'oct' + 'A'.repeat(44),
    ticket: '0x' + '04'.repeat(32),
    minimum: '1',
    deadline: 1920000000,
  }
  const old = feeTerms(j.input, 500n)
  assert.deepEqual(old, { fee: '500' })
  assert.ok(entryPlan({ ...j, ...old }).data.startsWith(Entry.bytecode))
  const q = feeTerms(j.input, 500n, vault)
  const tx = entryPlan({ ...j, ...q })
  assert.equal(tx.value, 1000000n)
  assert.ok(!tx.data.startsWith(Entry.bytecode))
  assert.notEqual(
    tx.data,
    entryPlan({ ...j, ...q, vault: '0x' + '33'.repeat(20) }).data,
  )
})
test('cash allocation accounts for dust and suspends on a price jump', () => {
  const n = parseEther('0.01')
  const rate = 10000000n
  const { buy } = allocation(n, rate, rate, 0n)
  assert.ok(buy > n / 2n && buy < (n * 51n) / 100n)
  assert.ok(allocation(n, rate, rate, rate).buy < buy)
  assert.throws(() => allocation(n, rate, rate * 2n, 0n))
})
test('vault must be on mainnet with matching bytecode and owner', async () => {
  const client = {
    getChainId: async () => 1,
    getCode: async () => vaultCode.runtime,
    readContract: async () => owner,
  }
  await verifyVault(client, vault, owner)
  await assert.rejects(verifyVault(client, vault, vault))
  await assert.rejects(
    verifyVault({ ...client, getCode: async () => '0x' }, vault, owner),
  )
  await assert.rejects(
    verifyVault({ ...client, getChainId: async () => 10 }, vault, owner),
  )
})
