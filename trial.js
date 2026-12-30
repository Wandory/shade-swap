import { encodeDeployData, decodeAbiParameters } from 'viem'
import trial from './contracts/trial.json' with { type: 'json' }
const account = '0x1000000000000000000000000000000000000011'
export async function dryRun(client, value, reserve) {
  const data = encodeDeployData({ ...trial, args: [reserve] })
  const r = await client.call({
    account,
    value,
    data,
    stateOverride: [{ address: account, balance: value + 10n ** 18n }],
  })
  const [bought, net, out] = decodeAbiParameters(
    Array(3).fill({ type: 'uint256' }),
    r.data,
  )
  if (net + reserve !== bought || net === 0n || out === 0n)
    throw Error('The simulated amounts do not add up')
  return { bought, net, out }
}
