// Owner page. The connected wallet signs everything; no key is used here.
import {
  createPublicClient,
  http,
  encodeFunctionData,
  erc20Abi,
  formatUnits,
  parseUnits,
} from 'viem'
import { bridge, token } from './engine.js'
import { bridgeAbi, check, checkCaps, eq, identity, units } from './ethereum.js'
import { balance, unpaused, validOct } from './octra.js'
import { rows, toast } from './ui.js'

const relay = import.meta.env.VITE_OCT_RELAY || ''
const $ = (id) => document.getElementById(id)
const client = createPublicClient({
  transport: http('https://ethereum-rpc.publicnode.com'),
})
const wallet = () =>
  window.ethereum?.providers?.find((p) => p.isRabby) || window.ethereum
const call = (method, params = []) => wallet().request({ method, params })
let account, hash
const note = (text, kind = '') => {
  $('msg').textContent = text
  $('msg').dataset.kind = kind
}
async function facts() {
  const b = validOct(relay) ? await balance(relay).catch(() => null) : null
  $('facts').replaceChildren(
    rows([
      ['Relay on Octra', relay, 'address-row'],
      ['Relay balance', b ? units(b.value) + ' OCT' : 'Not available'],
      ['Bridge transaction', hash, 'address-row'],
    ]),
  )
  return b?.value
}
const read = (functionName, args) =>
  client.readContract({ address: token, abi: erc20Abi, functionName, args })
async function send(to, data) {
  const plan = { account, to, data }
  await client.call(plan)
  await identity(wallet(), account)
  return call('eth_sendTransaction', [
    { from: account, to, data, chainId: '0x1' },
  ])
}
async function confirmed(tx) {
  const r = await client.waitForTransactionReceipt({ hash: tx })
  check(
    r.status === 'success',
    'The transaction failed. Check it in your wallet.',
  )
}
async function connect() {
  check(wallet(), 'No wallet found. Open this page in the browser with Rabby.')
  ;[account] = await call('eth_requestAccounts')
  check(
    BigInt(await call('eth_chainId')) === 1n,
    'Select Ethereum Mainnet in your wallet.',
  )
  $('have').textContent =
    'Balance: ' + units(await read('balanceOf', [account])) + ' wOCT'
  $('go').textContent = 'Send to the relay'
}
async function transfer() {
  const text = $('sum').value.trim().replace(',', '.')
  check(/^\d{1,9}(\.\d{1,6})?$/.test(text), 'Check the amount.')
  const amount = parseUnits(text, 6)
  check(amount > 0n, 'Check the amount.')
  check(validOct(relay), 'The relay address is invalid.')
  const [current] = await call('eth_accounts')
  check(eq(current, account), 'The account changed. Reload this page.')
  check(
    BigInt(await call('eth_chainId')) === 1n,
    'Select Ethereum Mainnet in your wallet.',
  )
  check(
    (await read('balanceOf', [account])) >= amount,
    'There is not enough wOCT in this wallet on Ethereum.',
  )
  note('Checking the bridge…')
  await unpaused()
  await checkCaps(client, amount, 0n)
  if ((await read('allowance', [account, bridge])) < amount) {
    note(
      'Signature 1 of 2: allow the bridge to take ' +
        formatUnits(amount, 6) +
        ' wOCT.',
    )
    await confirmed(
      await send(
        token,
        encodeFunctionData({
          abi: erc20Abi,
          functionName: 'approve',
          args: [bridge, amount],
        }),
      ),
    )
  }
  const before = await facts()
  note(
    'Last signature: bridge ' + formatUnits(amount, 6) + ' wOCT to the relay.',
  )
  hash = await send(
    bridge,
    encodeFunctionData({
      abi: bridgeAbi,
      functionName: 'burnToOctra',
      args: [relay, amount],
    }),
  )
  // From here a repeat would send a second amount.
  $('go').hidden = true
  await facts()
  note('Sent. Waiting for Ethereum…')
  await confirmed(hash)
  toast('Confirmed on Ethereum', 'The bridge now delivers it to Octra.')
  note(
    'Confirmed on Ethereum. Waiting for the OCT on Octra. Do not send again.',
  )
  const timer = setInterval(async () => {
    const now = await facts()
    if (before === undefined || now === undefined || now <= before) return
    clearInterval(timer)
    toast('The relay is topped up')
    note('Done. The relay received the OCT.')
  }, 15000)
}
$('go').onclick = async () => {
  $('go').disabled = true
  try {
    await (account ? transfer() : connect())
  } catch (e) {
    note(
      e.code === 4001
        ? 'You rejected the request. Nothing was sent.'
        : String(e.shortMessage || e.message).slice(0, 240),
      'warn',
    )
  } finally {
    $('go').disabled = false
  }
}
facts()
