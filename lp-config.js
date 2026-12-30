import { formatEther, parseEther } from 'viem'

export function lpBatch(value = '0.01') {
  if (typeof value !== 'string' || !/^0[.]\d{1,18}$/.test(value))
    throw Error('Invalid LP batch size')
  const wei = parseEther(value)
  if (wei <= 0n || wei > 10n ** 17n) throw Error('Invalid LP batch size')
  return { wei, eth: formatEther(wei) }
}
