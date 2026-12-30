import { encodeFunctionData, erc20Abi, parseEventLogs } from 'viem'
import { payout, Payout } from './route.js'
import { token } from './engine.js'
import { eq, check, identity } from './ethereum.js'
import { switchTo, useAccount } from './holdings.js'

// Only the beneficiary may recover the minted tokens. The local app never supplies
// a calldata blob from the operator for a user to sign.
// A sped-up transaction has a new hash. Find it by the money it moved.
async function replaced(j, c, from) {
  const toBlock = await c.getBlockNumber()
  const logs = await c.getLogs({
    address: token,
    event: erc20Abi.find((x) => x.type === 'event' && x.name === 'Transfer'),
    args: { from, to: j.dest },
    fromBlock: toBlock > 900n ? toBlock - 900n : 0n,
    toBlock,
  })
  const hit = logs.find((l) => l.args.value >= BigInt(j.net))
  if (!hit) return false
  j.recoverHash = hit.transactionHash
  j.recoverLost = 0
  return true
}
export async function recover(j, c, provider, save, stopMissing = false) {
  const exit = payout(j)
  check(
    eq(exit.address, j.target) && ['deploy', 'settle'].includes(j.step),
    'Check the step and contract address',
  )
  if (j.recoverHash) {
    const receipt = await c
      .getTransactionReceipt({ hash: j.recoverHash })
      .catch((e) => {
        if (e.name === 'TransactionReceiptNotFoundError') return null
        throw e
      })
    if (!receipt) {
      // Still waiting for a block, unless the wallet replaced the transaction.
      const known = await c
        .getTransaction({ hash: j.recoverHash })
        .catch((e) => {
          if (e.name === 'TransactionNotFoundError') return null
          throw e
        })
      if (known) {
        check(!stopMissing, 'The transaction is still visible on Ethereum.')
        if (j.recoverLost) {
          j.recoverLost = 0
          save()
        }
      } else if (
        j.recoveryKind === 'deploy' &&
        (await c.getCode({ address: exit.address }))
      ) {
        j.step = 'settle'
        delete j.recoveryKind
        j.recoverHash = null
        j.recoverLost = 0
        save()
      } else if (await replaced(j, c, exit.address)) save()
      else if (stopMissing && j.recoverLost > 30) {
        j.recoverHash = null
        j.recoverLost = 0
        delete j.recoveryKind
        save()
      } else if ((j.recoverLost = (j.recoverLost || 0) + 1) > 30) {
        save()
        check(
          false,
          'Confirmation unavailable. Check your wallet for a replacement hash before continuing.',
        )
      } else save()
      return
    }
    if (receipt.status !== 'success') {
      j.recoverHash = null
      j.recoverLost = 0
      delete j.recoveryKind
      save()
    }
    check(
      receipt.status === 'success',
      'The recovery transaction failed. Check your Ethereum history',
    )
    const tx = await c.getTransaction({ hash: j.recoverHash })
    check(eq(tx.from, j.dest), 'The signer is not the recipient')
    check(
      eq(tx.to, exit.address) ||
        (eq(tx.to, exit.deploy.to) &&
          eq(tx.input, exit.deploy.data) &&
          (await c.getCode({ address: exit.address }))),
      'Check the recovery transaction.',
    )
    if (eq(tx.to, exit.address)) {
      const events = parseEventLogs({
        abi: erc20Abi,
        eventName: 'Transfer',
        logs: receipt.logs.filter((l) => eq(l.address, token)),
      })
      const transfer = events.find(
        (e) =>
          eq(e.args.from, exit.address) &&
          eq(e.args.to, j.dest) &&
          e.args.value >= BigInt(j.net),
      )
      check(transfer, 'No incoming wOCT found')
      j.recovered = String(transfer.args.value)
      j.step = 'done'
    }
    j.hashes[j.recovered ? 'recover' : 'deploy'] = j.recoverHash
    j.recoverHash = null
    j.recoverLost = 0
    delete j.recoveryKind
    if (!j.recovered) j.step = 'settle'
    j.pending = null
    save()
    return
  }
  await switchTo(provider, 'eth')
  await useAccount(provider, j.dest)
  const [account] = await provider.request({ method: 'eth_accounts' })
  await identity(provider, j.dest)
  const balance = await c.readContract({
    address: token,
    abi: erc20Abi,
    functionName: 'balanceOf',
    args: [exit.address],
  })
  check(
    balance >= BigInt(j.net),
    'The contract holds no wOCT, or the funds were already paid out. Check both transactions.',
  )
  const exists = await c.getCode({ address: exit.address })
  const plan = exists
    ? {
        to: exit.address,
        data: encodeFunctionData({ abi: Payout.abi, functionName: 'recover' }),
      }
    : exit.deploy
  const result = await c.call({ ...plan, account })
  if (!exists) check(eq(result.data, exit.address), 'Wrong CREATE2 address')
  const text = exists
    ? 'Collect wOCT to the recipient address'
    : 'Deploy the payout contract. Collecting wOCT then needs a second signature'
  check(confirm(text + '\nThe recipient pays ETH gas.\n' + j.dest), 'Cancelled')
  j.recoveryKind = exists ? 'recover' : 'deploy'
  j.recoverLost = 0
  j.recoverHash = await provider.request({
    method: 'eth_sendTransaction',
    params: [{ ...plan, from: j.dest, chainId: '0x1' }],
  })
  save()
}
