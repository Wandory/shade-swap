import { keccak256, toHex } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { check, eq } from './ethereum.js'

// Separate from both the ingress wallet and Octra. Changing the asset or
// recipient changes the wallet, so a modified record cannot redirect refunds.
function derive(j, seed) {
  check(seed, 'Unlock this swap with your wallet.')
  return keccak256(
    toHex(
      JSON.stringify([
        'Veil payout v1',
        seed,
        j.id,
        j.onward.assetId,
        j.onward.recipient,
      ]),
    ),
  )
}
export function bindExit(j, seed) {
  if (!j.onward?.market) return
  j.marketExit = true
  j.dest = privateKeyToAccount(derive(j, seed)).address
}
export function payoutKey(j, seed) {
  const key = derive(j, seed)
  check(
    eq(privateKeyToAccount(key).address, j.dest),
    'The payout wallet does not match this record.',
  )
  return key
}

// Only the fallback branch pays gas here. Store the exact signed transaction
// before broadcast. A lost RPC response must never produce a second transfer.
export async function resendExit(j, seed, client, requote, save, refunded) {
  const wallet = privateKeyToAccount(payoutKey(j, seed))
  const address = wallet.address
  check(
    j.marketExit &&
      j.step === 'done' &&
      BigInt(j.paid) > 0n &&
      (await client.getChainId()) === 1,
    'Check the payout network.',
  )
  if (!j.retry || j.forwarded) {
    check(!j.forwarded || refunded, 'Waiting for a confirmed refund.')
    const nonce = (j.retry?.nonce ?? -1) + 1
    check(nonce < 2, 'Automatic retries stopped to preserve the remaining ETH.')
    const [balance, price, count] = await Promise.all([
      client.getBalance({ address }),
      client.getGasPrice(),
      client.getTransactionCount({ address, blockTag: 'pending' }),
    ])
    check(count === nonce, 'Waiting for the previous transaction.')
    const gasPrice = (price * 12n) / 10n + 1n
    const gas = 21000n
    const funds = balance < BigInt(j.paid) ? balance : BigInt(j.paid)
    const value = funds - gas * gasPrice
    check(value > 0n, 'Waiting for enough ETH to cover gas.')
    const order = await requote(j, value)
    const to = order.q.depositAddress
    check(
      order.req.recipient === j.onward.recipient &&
        order.req.destinationAsset === j.onward.assetId &&
        order.req.refundTo === address &&
        order.req.amount === String(value) &&
        !eq(to, j.intent.address) &&
        !eq(to, j.retry?.order.q.depositAddress) &&
        !(await client.getCode({ address: to })),
      'Check the new payout order.',
    )
    const wire = await wallet.signTransaction({
      type: 'legacy',
      chainId: 1,
      gasPrice,
      nonce,
      gas,
      value,
      to,
    })
    if (j.retry) j.previousExitId = j.retry.order.id
    j.retry = { order, wire, hash: keccak256(wire), nonce }
    j.forwarded = false
    save(j)
  }
  const { hash, wire, order } = j.retry
  check(keccak256(wire) === hash, 'Check the saved payout transaction.')
  const receipt = await client.getTransactionReceipt({ hash }).catch((e) => {
    if (e.name !== 'TransactionReceiptNotFoundError') throw e
  })
  if (receipt) {
    check(
      receipt.status === 'success' &&
        eq(receipt.from, address) &&
        eq(receipt.to, order.q.depositAddress),
      'The retry transaction failed.',
    )
  } else {
    check(
      Date.now() + 600000 < order.expiry,
      'The retry window closed. Check the transaction before recovering funds.',
    )
    check(
      (await client.sendRawTransaction({ serializedTransaction: wire })) ===
        hash,
      'Waiting for broadcast confirmation.',
    )
  }
  if (!receipt) {
    const mined = await client.waitForTransactionReceipt({
      hash,
      timeout: 60000,
      confirmations: 1,
    })
    check(
      mined.status === 'success' &&
        eq(mined.transactionHash, hash) &&
        eq(mined.from, address) &&
        eq(mined.to, order.q.depositAddress),
      'Retry not confirmed. Check the transaction.',
    )
  }
  j.forwarded = true
  delete j.exitError
  save(j)
}
