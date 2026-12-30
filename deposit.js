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
export const clearDeposit = (id) => forget(slot(id)).catch(() => {})
// The user's way out: everything back to the wallet that started the swap.
export async function sendBack(key, client, to, limit) {
  const account = privateKeyToAccount(key)
  const [balance, price, nonce] = await Promise.all([
    client.getBalance({ address: account.address }),
    client.getGasPrice(),
    client.getTransactionCount({ address: account.address }),
  ])
  check(
    (await client.getTransactionCount({
      address: account.address,
      blockTag: 'pending',
    })) === nonce,
    'A transfer is already pending.',
  )
  check(
    !(await client.getCode({ address: to })),
    'Automatic returns require an ordinary Ethereum account.',
  )
  const gasPrice = (price * 12n) / 10n + 1n
  check(
    !limit || gasPrice * 21000n <= limit,
    'Gas changed. Check the return again.',
  )
  const value = balance - 21000n * gasPrice
  check(value > 0n, 'There is not enough ETH left to pay for a transfer.')
  const hash = await client.sendRawTransaction({
    serializedTransaction: await account.signTransaction({
      chainId: 1,
      type: 'legacy',
      nonce,
      gas: 21000n,
      to,
      value,
      gasPrice,
    }),
  })
  const receipt = await client.waitForTransactionReceipt({ hash })
  check(receipt.status === 'success', 'The transfer failed. Try again.')
  return { hash, value }
}
