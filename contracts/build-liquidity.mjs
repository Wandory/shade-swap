import solc from 'solc'
import fs from 'node:fs'
const sources = Object.fromEntries(
  ['Route.sol', 'Liquidity.sol'].map((name) => [
    name,
    {
      content: fs
        .readFileSync('contracts/' + name, 'utf8')
        .replaceAll('\r\n', '\n'),
    },
  ]),
)
const result = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: 'Solidity',
      sources,
      settings: {
        optimizer: { enabled: true, runs: 200 },
        viaIR: true,
        evmVersion: 'cancun',
        outputSelection: {
          '*': {
            '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'],
          },
        },
      },
    }),
  ),
)
if (result.errors?.some((e) => e.severity === 'error'))
  throw Error(result.errors.map((e) => e.formattedMessage).join('\n'))
for (const [name, c] of Object.entries(result.contracts['Liquidity.sol'])) {
  if (!c.evm.bytecode.object) continue
  fs.writeFileSync(
    'contracts/' + name + '.json',
    JSON.stringify({
      abi: c.abi,
      bytecode: '0x' + c.evm.bytecode.object,
      ...(name === 'LiquidityVault'
        ? { runtime: '0x' + c.evm.deployedBytecode.object }
        : {}),
    }) + '\n',
  )
}
