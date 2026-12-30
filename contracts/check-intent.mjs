// Read-only simulation with a synthetic balance, no transaction or signature.
import { createPublicClient, encodeDeployData, http, parseEther } from 'viem'
import fs from 'node:fs'
import solc from 'solc'
import assert from 'node:assert/strict'
import artifact from './intent.json' with { type: 'json' }
const sources = Object.fromEntries(
  ['Route.sol', 'Trial.sol', 'IntentPayout.sol'].map((file) => [
    file,
    { content: fs.readFileSync(new URL(file, import.meta.url), 'utf8') },
  ]),
)
sources['Test.sol'] = {
  content: `
pragma solidity 0.8.30;
import "./IntentPayout.sol";
contract Test is Pool {
 constructor(uint mode) payable {
   trade(true,uint128(msg.value),1,block.timestamp);
   bool cancel = mode == 1; address order = address(0x123456); uint128 bought = uint128(WOCT.balanceOf(address(this)));
   IntentPayout p = new IntentPayout(payable(address(this)), bought, cancel ? type(uint128).max : uint128(1), address(0), order, mode == 2 ? type(uint128).max : uint128(1), mode == 3 ? 0 : uint64(block.timestamp + 3600));
   require(WOCT.transfer(address(p), bought));
   if (cancel) {
     try p.settle() { revert("ignored floor"); } catch {}
     p.recover();
     require(WOCT.balanceOf(address(this)) == bought);
   } else {
     uint beforeDeposit = (mode == 0 ? order : address(this)).balance;
     p.settle();
     require(address(p).balance == 0 && WOCT.balanceOf(address(p)) == 0);
     require((mode == 0 ? order : address(this)).balance > beforeDeposit + msg.value*9/10, "wrong recipient");
   }
 }
}`,
}
const { contracts } = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources,
      settings: {
        optimizer: { enabled: true, runs: 200 },
        evmVersion: 'cancun',
        outputSelection: { '*': { '*': ['abi', 'evm.bytecode.object'] } },
      },
    }),
  ),
)
assert.equal(
  '0x' + contracts['IntentPayout.sol'].IntentPayout.evm.bytecode.object,
  artifact.bytecode,
)
const t = contracts['Test.sol'].Test
const account = '0x1000000000000000000000000000000000000011'
const c = createPublicClient({
  transport: http(
    process.env.TEST_RPC || 'https://ethereum-rpc.publicnode.com',
    { timeout: 90000, retryCount: 0 },
  ),
})
for (const cancel of [0, 1, 2, 3]) {
  const data = encodeDeployData({
    abi: t.abi,
    bytecode: '0x' + t.evm.bytecode.object,
    args: [cancel],
  })
  try {
    await c.call({
      account,
      data,
      value: parseEther('0.002'),
      stateOverride: [{ address: account, balance: parseEther('1') }],
    })
    console.log(
      ['Forward', 'Recover', 'Below minimum', 'Expired'][cancel] + ' passed',
    )
  } catch (e) {
    console.error(e.shortMessage, e.details?.slice(0, 200))
    process.exitCode = 1
  }
}
