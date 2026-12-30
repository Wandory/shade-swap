import {
  encodeFunctionData,
  decodeFunctionResult,
  parseAbi,
  isAddress,
  formatUnits,
} from 'viem'
import {
  mainnet,
  base,
  arbitrum,
  optimism,
  polygon,
  bsc,
  avalanche,
  gnosis,
  monad,
  abstract,
  berachain,
  scroll,
  robinhood,
  xLayer,
  plasma,
  adi,
} from 'viem/chains'

import { createPublicClient, custom } from 'viem'
import { estimateL1Fee } from 'viem/op-stack'
export async function nativeReserve(provider, network, account, value) {
  const chain = chains[network]
  const client = createPublicClient({
    chain,
    transport: custom(provider, { retryCount: 0 }),
  })
  const price = await client.getGasPrice()
  const gas = await client.estimateGas({ account, to: account, value: 1n })
  const l1 =
    network === 'op' || network === 'base'
      ? await estimateL1Fee(client, { to: account, value, gas })
      : 0n
  if ((await client.getChainId()) !== chain.id || price <= 0n || gas <= 0n)
    throw Error('Check network gas and try again.')
  return (price * gas + l1) * 2n
}
const chains = {
  eth: mainnet,
  base,
  arb: arbitrum,
  op: optimism,
  pol: polygon,
  bsc,
  avax: avalanche,
  gnosis,
  monad,
  abs: abstract,
  bera: berachain,
  scroll,
  hood: robinhood,
  xlayer: xLayer,
  plasma,
  adi,
}
const rpc = (c) =>
  c === 'eth'
    ? 'https://ethereum-rpc.publicnode.com'
    : chains[c].rpcUrls.default.http[0]
export const rpcOrigins = [
  ...new Set(Object.keys(chains).map((c) => new URL(rpc(c)).origin)),
]
const abi = parseAbi([
  'function aggregate3((address target,bool allowFailure,bytes callData)[] calls) payable returns ((bool success,bytes returnData)[])',
  'function getEthBalance(address addr) view returns (uint256)',
  'function balanceOf(address addr) view returns (uint256)',
])
function key(t) {
  if (t.contractAddress)
    return isAddress(t.contractAddress, { strict: false })
      ? t.contractAddress.toLowerCase()
      : null
  return chains[t.blockchain]?.nativeCurrency.symbol.toLowerCase() ===
    t.symbol.toLowerCase()
    ? 'native'
    : null
}
const supported = (ts, c) => ts.filter((t) => t.blockchain === c && key(t))
export function parseAssets(tokens, assets) {
  const result = new Map()
  for (const [id, items] of Object.entries(assets ?? {})) {
    const c = Object.keys(chains).find((c) => chains[c].id === Number(id))
    if (!c || !Array.isArray(items)) continue
    for (const item of items) {
      const addr =
        item.type?.toLowerCase() === 'native'
          ? 'native'
          : item.address?.toLowerCase()
      if (!addr || !/^0x[0-9a-f]+$/i.test(item.balance)) continue
      for (const t of supported(tokens, c))
        if (key(t) === addr) result.set(t.assetId, BigInt(item.balance))
    }
  }
  return result
}
async function batch(tokens, c, owner, call) {
  const group = supported(tokens, c),
    values = new Map()
  if (!group.length) return values
  const target = chains[c].contracts?.multicall3?.address
  if (!target) {
    await Promise.allSettled(
      group.map(async (t) => {
        const raw =
          key(t) === 'native'
            ? await call('eth_getBalance', [owner, 'latest'])
            : await call('eth_call', [
                {
                  to: key(t),
                  data: encodeFunctionData({
                    abi,
                    functionName: 'balanceOf',
                    args: [owner],
                  }),
                },
                'latest',
              ])
        if (/^0x[0-9a-f]+$/i.test(raw)) values.set(t.assetId, BigInt(raw))
      }),
    )
    return values
  }
  const calls = group.map((t) => ({
    target: key(t) === 'native' ? target : key(t),
    allowFailure: true,
    callData: encodeFunctionData({
      abi,
      functionName: key(t) === 'native' ? 'getEthBalance' : 'balanceOf',
      args: [owner],
    }),
  }))
  const data = encodeFunctionData({
    abi,
    functionName: 'aggregate3',
    args: [calls],
  })
  const raw = await call('eth_call', [{ to: target, data }, 'latest'])
  const rows = decodeFunctionResult({
    abi,
    functionName: 'aggregate3',
    data: raw,
  })
  rows.forEach(({ success, returnData }, i) => {
    if (success && /^0x[\da-f]{64}$/i.test(returnData) && group[i])
      values.set(group[i].assetId, BigInt(returnData))
  })
  return values
}
const hex = (n) => '0x' + n.toString(16)
export const chainId = (c) => (chains[c] ? hex(chains[c].id) : null)
// Ask the wallet to use a network, adding it first if the wallet lacks it.
export async function switchTo(provider, c) {
  const call = (method, params = []) => provider.request({ method, params })
  const target = chains[c]
  if (!target) throw Error('This network is not supported by the wallet.')
  const active = async () =>
    BigInt(await call('eth_chainId')) === BigInt(target.id)
  if (await active()) return
  const switching = () =>
    call('wallet_switchEthereumChain', [{ chainId: hex(target.id) }])
  try {
    await switching()
  } catch (e) {
    const code = e.data?.originalError?.code ?? e.code
    if (code !== 4902 && !/unrecognized|not been added/i.test(e.message))
      throw e
    await call('wallet_addEthereumChain', [
      {
        chainId: hex(target.id),
        chainName: target.name,
        nativeCurrency: target.nativeCurrency,
        rpcUrls: [target.rpcUrls.default.http[0]],
        blockExplorerUrls: target.blockExplorers
          ? [target.blockExplorers.default.url]
          : undefined,
      },
    ])
    if (!(await active())) await switching()
  }
  if (!(await active()))
    throw Error('Select ' + target.name + ' in your wallet and try again.')
}
// Ask the wallet for one particular account, letting the user pick it there.
export async function useAccount(provider, wanted) {
  const same = (list) => list?.[0]?.toLowerCase() === wanted.toLowerCase()
  const call = (method, params = []) => provider.request({ method, params })
  if (same(await call('eth_requestAccounts'))) return
  await call('wallet_requestPermissions', [{ eth_accounts: {} }]).catch((e) => {
    if (e.code === 4001) throw e
  })
  if (!same(await call('eth_accounts')))
    throw Object.assign(
      Error('Select this account in your wallet and try again: ' + wanted),
      { account: true },
    )
}
export async function walletBalances(tokens, owner, provider, onBalances) {
  const call = async (method, params) => provider.request({ method, params })
  const timed = (promise) =>
    Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(reject, 4500)),
    ])
  const publish = async (promise) => {
    const values = await timed(promise)
    onBalances(values)
  }
  await Promise.allSettled([
    publish(
      call('wallet_getAssets', [
        {
          account: owner,
          chainFilter: Object.values(chains).map(
            (c) => '0x' + c.id.toString(16),
          ),
          assetTypeFilter: ['native', 'erc20'],
        },
      ]).then((a) => parseAssets(tokens, a)),
    ),
    // The wallet answers for the network it is on, so read only that one.
    publish(
      call('eth_chainId').then((id) => {
        const c = Object.keys(chains).find(
          (c) => BigInt(chains[c].id) === BigInt(id),
        )
        return c ? batch(tokens, c, owner, call) : new Map()
      }),
    ),
  ])
}
// Query only balances not returned by the connected wallet.
export async function externalBalances(tokens, owner, signal, onBalances) {
  const queue = Object.keys(chains).filter((c) => supported(tokens, c).length)
  async function worker() {
    while (queue.length && !signal.aborted) {
      const c = queue.shift()
      try {
        const results = await batch(
          tokens,
          c,
          owner,
          async (method, params) => {
            const r = await fetch(rpc(c), {
              method: 'POST',
              credentials: 'omit',
              referrerPolicy: 'no-referrer',
              redirect: 'error',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
              signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
            })
            if (!r.ok) throw Error()
            return (await r.json()).result
          },
        )
        if (results.size) onBalances(results)
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker))
}
export function displayBalance(n, t) {
  const exact = formatUnits(n, t.decimals)
  const [whole, fraction = ''] = exact.split('.')
  const limit = whole === '0' ? Math.max(6, fraction.search(/[1-9]/) + 4) : 6
  const tail = fraction.slice(0, limit).replace(/0+$/, '')
  return {
    exact,
    short: whole + (tail ? '.' + tail : ''),
    usd: Number(exact) * (Number(t.price) || 0),
  }
}
