// Preload only in a disposable relay child. No RPC is forwarded.
import { Server } from 'node:http'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

assert(process.send && process.env.SHADE_FIXTURE)
const listen = Server.prototype.listen
Server.prototype.listen = function (port, host) {
  assert.equal(host, '127.0.0.1')
  assert.equal(port, 0)
  return listen.call(this, port, host, () => process.send(this.address().port))
}
globalThis.fetch = async (_, options) => {
  const { method, id } = JSON.parse(options.body)
  const { gas, offline, balance } = JSON.parse(
    readFileSync(process.env.SHADE_FIXTURE),
  )
  const responses = {
    eth_chainId: '0x1',
    eth_gasPrice: '0x' + gas.toString(16),
    eth_getBalance: '0x' + BigInt(balance).toString(16),
    eth_getCode:
      '0x7fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffe03601600081602082378035828234f58015156039578182fd5b8082525050506014600cf3',
    octra_recommendedFee: { minimum: '1000', recommended: '5000' },
    octra_balance: {
      nonce: '0',
      pending_nonce: '0',
      balance_raw: '1000000000',
    },
    contract_call: { result: '0' },
  }
  if (!Object.hasOwn(responses, method)) throw Error('Unexpected RPC ' + method)
  if (offline && method === 'eth_getBalance')
    return new Response('', { status: 503 })
  return Response.json({ jsonrpc: '2.0', id, result: responses[method] })
}
