import { keccak256 } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { stage, retrieve, forget } from './journal.js'
import { check } from './ethereum.js'

// A one-time Ethereum wallet for swaps that start on another network. Its key
// comes from the same signature as the Octra keys and stays in this browser.
const slot = (id) => 'deposit:' + id
const GAS = 450000n
export const depositAddress = (key) => privateKeyToAccount(key).address
// What can enter the route after setting gas aside at twice today's price.
export const depositReserve = (price) => GAS * price * 2n
export const spendable = (balance, price) => balance - depositReserve(price)

// Speaks the wallet protocol, so the route code treats it like any wallet.
export function localWallet(key, client, id) {
  const account = privateKeyToAccount(key)
  return {
    request: async ({ method, params = [] }) => {
      if (method === 'eth_accounts' || method === 'eth_requestAccounts')
        return [account.address]
      if (method === 'eth_chainId') return '0x1'
      check(method === 'eth_sendTransaction', 'Not supported: ' + method)
      const { data, value } = params[0]
      const amount = BigInt(value)
      const [nonce, used, price, balance] = await Promise.all([
        client.getTransactionCount({ address: account.address }),
        client.estimateGas({ account: account.address, data, value: amount }),
        client.getGasPrice(),
        client.getBalance({ address: account.address }),
      ])
      const gas = (used * 12n) / 10n
      const affordable = (balance - amount) / gas
      const maxFeePerGas = affordable < price * 3n ? affordable : price * 3n
      check(
        maxFeePerGas > (price * 11n) / 10n,
        'Ethereum gas went up. The ETH stays in this swap until you try again.',
      )
      const wire = await account.signTransaction({
        chainId: 1,
        type: 'eip1559',
        nonce,
        gas,
        data,
        value: amount,
        maxFeePerGas,
        maxPriorityFeePerGas: price / 10n + 1n,
      })
      const hash = keccak256(wire)
      // Save it before sending: a reload must not lose track of the deposit.
      await stage(slot(id), { hash, wire, nonce })
      await client.sendRawTransaction({ serializedTransaction: wire })
      return hash
    },
  }
}
// Brings an interrupted deposit back to a known state. Returns false if it can
// no longer enter the route, so the ETH is free for another attempt.
export async function checkDeposit(j, client) {
  const sent = await retrieve(slot(j.id))
  if (!sent) {
    if (j.pending && !j.pending.hash) j.pending = null
    return true
  }
  j.pending = { hash: sent.hash }
  const receipt = await client
    .getTransactionReceipt({ hash: sent.hash })
    .catch(() => null)
  if (receipt?.status === 'success') return true
  const expired = Date.now() / 1000 > j.deadline + 60
  if (receipt || expired) {
    await forget(slot(j.id))
    j.pending = null
    return false
  }
  await client
    .sendRawTransaction({ serializedTransaction: sent.wire })
    .catch(() => {})
  return true
}
export const clearDeposit = (id, strict = false) =>
  strict ? forget(slot(id)) : forget(slot(id)).catch(() => {})
export async function returnPlan(client, address, to) {
  const [balance, price, code] = await Promise.all([
    client.getBalance({ address }),
    client.getGasPrice(),
    client.getCode({ address: to }),
  ])
  const gasPrice = (price * 12n) / 10n + 1n
  let gas = 21000n
  const contract = code && code !== '0x'
  if (contract) {
    const sample = balance - gas * gasPrice
    check(sample > 0n, 'Not enough ETH for a return.')
    const estimate = await client.estimateGas({
      account: address,
      to,
      value: sample / 2n,
      gasPrice,
    })
    gas = (estimate * 12n + 9n) / 10n
  }
  const cost = gas * gasPrice
  const value = balance - cost
  check(value > 0n, 'Not enough ETH to cover a return.')
  if (contract)
    await client.call({ account: address, to, value, gas, gasPrice })
  return { balance, gas, gasPrice, cost, value }
}
// The user's way out: everything back to the wallet that started the swap.
export async function sendBack(key, client, to, limit) {
  const account = privateKeyToAccount(key)
  const { gas, gasPrice, cost, value } = await returnPlan(
    client,
    account.address,
    to,
  )
  const nonce = await client.getTransactionCount({ address: account.address })
  check(
    (await client.getTransactionCount({
      address: account.address,
      blockTag: 'pending',
    })) === nonce,
    'A transfer is already pending.',
  )
  check(!limit || cost <= limit, 'Gas changed. Check the return again.')
  const hash = await client.sendRawTransaction({
    serializedTransaction: await account.signTransaction({
      chainId: 1,
      type: 'legacy',
      nonce,
      gas,
      to,
      value,
      gasPrice,
    }),
  })
  const receipt = await client.waitForTransactionReceipt({ hash })
  check(receipt.status === 'success', 'The transfer failed. Try again.')
  return { hash, value }
}
