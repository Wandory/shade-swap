// Getting the money out without Veil's server. Every step the server normally
// pays for can be sent by any wallet, so the user's own wallet can do it.
import { encodeFunctionData, erc20Abi, parseAbi, toHex } from 'viem'
import { payout, paid, settleFor, Payout } from './route.js'
import { market, token } from './engine.js'
import { check, eq, Notice } from './ethereum.js'
import { mint, balance } from './octra.js'
export const byServer = ['fund', 'mint', 'deploy', 'settle']
// Until wallet A encrypts its balance, the money can simply go back.
export const returnable = (j) =>
  !j.back && ['fund', 'registerB', 'registerA', 'encrypt'].includes(j.step)
const multicall = '0xca11bde05977b3631167028862be2a173976ca11'
const multicallAbi = parseAbi([
  'function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])',
])
const together = (calls) => ({
  to: multicall,
  data: encodeFunctionData({
    abi: multicallAbi,
    functionName: 'aggregate3',
    args: [
      calls.map(({ to, data }) => ({
        target: to,
        allowFailure: false,
        callData: data,
      })),
    ],
  }),
})
const complete = (j, amount, hash) => {
  j.paid = String(amount)
  if (hash) j.hashes.settle = hash
  j.pending = null
  j.step = 'done'
}
// Whatever is still missing, in one transaction: mint, payout contract, payout.
export async function finishAlone(j, c, provider, save) {
  const exit = payout(j)
  if (j.pending?.hash) {
    const hash = j.pending.hash
    const r = await c.getTransactionReceipt({ hash }).catch((e) => {
      if (e.name === 'TransactionReceiptNotFoundError') return null
      throw e
    })
    if (!r) return
    if (r.status === 'success' && j.pending.part) {
      j.pending = null
      return save()
    }
    if (r.status !== 'success') {
      j.pending = null
      save()
      throw new Notice('Your transaction failed. The money is safe, try again.')
    }
    complete(j, paid(j, r), hash)
    return save()
  }
  const [code, held] = await Promise.all([
    c.getCode({ address: exit.address }),
    c.readContract({
      address: token,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [exit.address],
    }),
  ])
  const minted = held >= BigInt(j.net)
  if (code && !minted) {
    // The server may have paid just before the user took over.
    const head = await c.getBlockNumber()
    const [event] = await c.getLogs({
      address: exit.address,
      event: Payout.abi.find((x) => x.name === 'Paid'),
      fromBlock: head > 7000n ? head - 7000n : 0n,
      toBlock: head,
    })
    if (event) {
      if (j.v === 3) j.forwarded = eq(event.args.recipient, j.intent.address)
      complete(j, event.args.amount, event.transactionHash)
      return save()
    }
  }
  const calls = [
    ...(minted ? [] : [await mint(j)]),
    ...(code ? [] : [exit.deploy]),
  ]
  const [account] = await provider.request({ method: 'eth_requestAccounts' })
  // Accepting any price needs the recipient's own signature on the sale, so the
  // missing parts, if any, go first.
  const own = !!j.anyPrice
  check(!own || eq(account, j.dest), 'Select the recipient wallet: ' + j.dest)
  if (own && !calls.length) {
    const { quote } = await market(c, (await c.getBlockNumber()) - 1n)
    j.anyPrice = String(((await quote(false, BigInt(j.net))) * 97n) / 100n)
  }
  const plan = own
    ? calls.length
      ? together(calls)
      : settleFor(j, BigInt(j.anyPrice))
    : together([...calls, exit.settle])
  let gas
  try {
    gas = await c.estimateGas({ account, ...plan })
  } catch (e) {
    if (e.walk?.((x) => JSON.stringify(x.data || '').includes('0xa2ad39b9')))
      throw new Notice(
        'Waiting for Octra to confirm the transfer on Ethereum. This can take 15 minutes.',
        { retry: true },
      )
    // Without the sale everything else works: then the price is the reason.
    const rest = calls.length
      ? await c
          .call({ account, ...together(calls) })
          .then(() => true)
          .catch(() => false)
      : true
    if (!own && rest && /revert/i.test(e.message)) {
      // Nothing to sign yet. Veil's server goes on watching the price for free.
      if (!j.back) j.self = false
      save()
      throw new Notice(
        'The OCT price is below your minimum right now. Waiting for it to recover.',
        { retry: true },
      )
    }
    throw e
  }
  const price = await c.getGasPrice()
  check(
    (await c.getBalance({ address: account })) >= (gas * price * 13n) / 10n,
    'This wallet has not enough ETH for gas. Use another wallet or add ETH.',
  )
  check(
    BigInt(await provider.request({ method: 'eth_chainId' })) === 1n,
    'Select Ethereum Mainnet in your wallet.',
  )
  const hash = await provider.request({
    method: 'eth_sendTransaction',
    params: [
      { from: account, ...plan, gas: toHex((gas * 13n) / 10n), chainId: '0x1' },
    ],
  })
  j.pending = { hash, ...(own && calls.length && { part: true }) }
  save()
}
const LOCK_FEE = 1000n
// Before the private part begins, wallet A holds everything. It can send the OCT
// straight back through the bridge, to a payout contract for the owner.
export async function turnBack(j, c, tolerance) {
  check(
    returnable(j),
    'The private part has already started. Finish the swap instead.',
  )
  const held = await balance(j.octA)
  check(
    held.nonce === held.pending,
    'Wallet A is just sending something. Try again in a minute.',
  )
  // One operation at most: the registration of its key. An encryption signed but
  // never delivered has the same number as this return, so only one can happen.
  check(
    held.nonce <= 1 && held.value >= BigInt(j.net),
    'The private part has already started. Continue the swap instead.',
  )
  const net = held.value - LOCK_FEE
  const { quote } = await market(c, (await c.getBlockNumber()) - 1n)
  const value = await quote(false, net)
  const next = {
    ...j,
    dest: j.owner || j.source,
    onward: undefined,
    marketExit: undefined,
    intent: undefined,
    order: undefined,
    back: true,
    self: true,
    v: 2,
    relay: j.relay,
    atMarket: false,
    raw: String(held.value),
    net: String(net),
    reserve: String(LOCK_FEE),
    floor: String((value * BigInt(10000 - tolerance)) / 10000n),
    pending: null,
    step: 'lock',
  }
  next.target = payout(next).address
  check(!eq(next.target, j.target), 'The way back could not be prepared.')
  return next
}
