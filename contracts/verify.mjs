import { createPublicClient, http, parseEther, keccak256 } from 'viem'
import { entryPlan, proxy, payout } from '../route.js'
const client = createPublicClient({
  transport: http('https://ethereum-rpc.publicnode.com', { retryCount: 0 }),
})
const account = '0x1000000000000000000000000000000000000011'
const stateOverride = [{ address: account, balance: parseEther('1') }]
const code = await client.getCode({ address: proxy })
console.log('Proxy', keccak256(code))
const order = {
  octA: 'oct4XmjKEd9A96KhoMX94zWJmd28dcPisbWGYWtad1dQ9v5',
  input: parseEther('0.002'),
  fee: parseEther('0.0002'),
  minimum: 1n,
  deadline: BigInt(Math.floor(Date.now() / 1000) + 3600),
  ticket: '0x' + '01'.repeat(32),
  payee: account,
}
const result = await client.call({
  account,
  ...entryPlan(order),
  stateOverride,
})
console.log('Entry eth_call', result.data?.length)
const exit = payout({
  dest: account,
  net: '1000000',
  floor: '10000',
  salt: order.ticket,
})
const dep = await client.call({ account, ...exit.deploy, stateOverride })
console.log('Payout CREATE2', dep.data, exit.address)
import fs from 'node:fs'
import solc from 'solc'
import { encodeDeployData } from 'viem'
const fixture = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources: Object.fromEntries(
        ['Route.sol', 'Check.sol'].map((k) => [
          k,
          { content: fs.readFileSync('contracts/' + k, 'utf8') },
        ]),
      ),
      settings: {
        optimizer: { enabled: true, runs: 200 },
        evmVersion: 'cancun',
        outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
      },
    }),
  ),
)
const check = fixture.contracts['Check.sol'].Check
for (const fallbackOnly of [false, true]) {
  const data = encodeDeployData({
    abi: check.abi,
    bytecode: '0x' + check.evm.bytecode.object,
    args: [fallbackOnly],
  })
  const r = await client.call({
    account,
    data,
    value: order.input,
    stateOverride,
  })
  console.log(
    fallbackOnly ? 'Recovery OK' : 'Round-trip payout in wei',
    BigInt(r.data),
  )
}
