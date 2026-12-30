// Run by a timer as its own user. The relay process cannot read this key.
// Collected fees refill the relay: first OCT for Octra fees, then ETH for gas.
import { readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import {
  createPublicClient,
  createWalletClient,
  http,
  formatEther,
  formatUnits,
  parseUnits,
} from 'viem'
import { mainnet } from 'viem/chains'
import { privateKeyToAccount } from 'viem/accounts'
import { feeFor, entryPlan } from '../route.js'
import { investment, verifyVault } from '../liquidity.mjs'
import { market } from '../engine.js'
import { check, checkCaps } from '../ethereum.js'
import { balance as octBalance, unpaused, validOct } from '../octra.js'
import { planTopup, planOct } from '../topup.js'
const env = process.env
const transport = http(env.ETH_RPC || 'https://ethereum-rpc.publicnode.com')
const client = createPublicClient({ chain: mainnet, transport })
const account = privateKeyToAccount(env.FEE_KEY)
const wallet = createWalletClient({ account, chain: mainnet, transport })
const to = env.RELAY_ADDRESS
const live = env.ENABLED === 'yes'
const stateFile = (env.STATE_DIRECTORY || '.') + '/topup.json'
check(/^0x[0-9a-fA-F]{40}$/.test(to), 'RELAY_ADDRESS is not set')
check(
  to.toLowerCase() !== account.address.toLowerCase(),
  'The wallets must be different',
)
const at = (blockTag) =>
  client.getTransactionCount({ address: account.address, blockTag })
const [chain, collected, relay, gasPrice, latest, pending] = await Promise.all([
  client.getChainId(),
  client.getBalance({ address: account.address }),
  client.getBalance({ address: to }),
  client.getGasPrice(),
  at('latest'),
  at('pending'),
])
check(chain === 1, 'Wrong network')
console.log(
  `collected ${formatEther(collected)} ETH, relay ${formatEther(relay)} ETH`,
)
// A fixed nonce: a repeated run replaces this transaction, never adds to it.
const price = {
  nonce: latest,
  maxFeePerGas: gasPrice * 3n,
  maxPriorityFeePerGas: gasPrice / 10n + 1n,
}
let submitting = false
if (pending > latest) console.log('previous transaction is still pending')
else {
  let buying = false
  try {
    buying = await buyOct()
  } catch (e) {
    // A broadcast with a lost response must never be replaced by a different action.
    if (
      submitting ||
      !(
        e.retry === true ||
        e.name === 'TimeoutError' ||
        e.name === 'HttpRequestError' ||
        (e.name === 'TypeError' && e.message === 'fetch failed')
      )
    )
      throw e
    console.warn('OCT preflight unavailable. Checking ETH reserves.')
  }
  if (!buying && !(await moveEth()) && env.LIQUIDITY_VAULT) await addLiquidity()
}

async function addLiquidity() {
  const address = env.LIQUIDITY_VAULT
  const amount = parseUnits(env.LP_BATCH_ETH || '0.01', 18)
  check(amount > 0n && amount <= parseUnits('0.1', 18), 'Invalid batch size')
  if ((await client.getBalance({ address })) < amount) return
  await verifyVault(client, address, account.address)
  const tx = await investment(client, address, amount)
  const gas = ((await client.estimateGas({ account, ...tx })) * 12n) / 10n
  const cap = gas * price.maxFeePerGas
  if (cap > collected || cap * 10n > amount || gas > 1200000n)
    return console.log('Waiting for lower LP gas costs or more operating ETH')
  if (!live || env.LP_LIVE !== 'yes')
    return console.log('LP batch simulated. Signing off.')
  const hash = await wallet.sendTransaction({ ...tx, ...price, gas })
  console.log('LP batch submitted', hash)
}

async function buyOct() {
  const target = env.RELAY_OCT
  if (!target) return false
  check(validOct(target), 'RELAY_OCT is not an Octra address')
  const { value: oct } = await octBalance(target)
  const state = (() => {
    try {
      return JSON.parse(readFileSync(stateFile, 'utf8'))
    } catch {
      return {}
    }
  })()
  const low = parseUnits(env.OCT_LOW || '5', 6)
  const largest = parseUnits(env.OCT_MAX_ETH || '0.005', 18)
  // The price for a tiny amount is the reference for the whole purchase.
  const { quote } = await market(client, await client.getBlockNumber())
  const sample = 10n ** 14n
  const rate =
    oct < low ? (await quote(true, sample)) * (10n ** 18n / sample) : 1n
  const plan = planOct({
    oct,
    low,
    want: parseUnits(env.OCT_TARGET || '50', 6),
    collected,
    gasPrice,
    lastBuy: state.lastBuy || 0,
    now: Date.now(),
    rate,
    largest,
  })
  console.log(`relay ${formatUnits(oct, 6)} OCT, ${plan.reason}`)
  if (!plan.spend) return false
  const expected = await quote(true, plan.spend)
  const fair = (rate * plan.spend) / 10n ** 18n
  check(expected * 100n >= fair * 97n, 'The OCT price is bad right now')
  await unpaused()
  await checkCaps(client, expected, 0n)
  // The deposit contract of a normal swap: buys OCT and bridges all of it.
  const tx = entryPlan({
    octA: target,
    input: plan.spend,
    fee: 0n,
    payee: account.address,
    minimum: (expected * 98n) / 100n,
    deadline: Math.floor(Date.now() / 1000) + 600,
    ticket: '0x' + randomBytes(32).toString('hex'),
  })
  const label = `${formatEther(plan.spend)} ETH for about ${formatUnits(expected, 6)} OCT`
  if (!live) {
    await client.call({ account: account.address, ...tx })
    console.log(`would spend ${label}, transfers are off`)
    return true
  }
  const gas = (await client.estimateGas({ account, ...tx })) * 12n
  submitting = true
  // Written first: a crash after sending must not lead to a second purchase.
  writeFileSync(stateFile, JSON.stringify({ lastBuy: Date.now() }))
  const hash = await wallet.sendTransaction({ ...tx, ...price, gas: gas / 10n })
  console.log(`spent ${label} ${hash}`)
  return true
}
async function moveEth() {
  const plan = planTopup({
    collected,
    relay,
    fee: feeFor(gasPrice),
    gasPrice,
    batch: Number(env.BATCH || 100),
    target: Number(env.TARGET || 200),
  })
  console.log(plan.reason)
  if (!plan.send) return false
  if (!live) {
    console.log(`would send ${formatEther(plan.send)} ETH, transfers are off`)
    return true
  }
  const hash = await wallet.sendTransaction({
    to,
    value: plan.send,
    gas: 21000n,
    ...price,
  })
  console.log(`sent ${formatEther(plan.send)} ETH ${hash}`)
  return true
}
