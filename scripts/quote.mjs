import { estimate } from '../engine.js'
import { createPublicClient, http } from 'viem'
const client = createPublicClient({
  transport: http('https://ethereum-rpc.publicnode.com', { retryCount: 0 }),
})
console.log(await estimate(client, 10n ** 17n, 0n))
