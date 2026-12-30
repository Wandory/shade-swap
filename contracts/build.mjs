import solc from 'solc'
import fs from 'node:fs'
const code = fs.readFileSync('contracts/Route.sol', 'utf8')
const compile = (extra = {}) =>
  JSON.parse(
    solc.compile(
      JSON.stringify({
        language: 'Solidity',
        sources: {
          'Route.sol': { content: code },
          ...extra,
          'Trial.sol': {
            content: fs.readFileSync('contracts/Trial.sol', 'utf8'),
          },
        },
        settings: {
          optimizer: { enabled: true, runs: 200 },
          evmVersion: 'cancun',
          outputSelection: {
            '*': {
              '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode'],
            },
          },
        },
      }),
    ),
  )
const result = compile()
if (result.errors?.some((e) => e.severity === 'error'))
  throw Error(result.errors.map((e) => e.formattedMessage).join('\n'))
const artifacts = {}
for (const name of ['Entry', 'Payout']) {
  const c = result.contracts['Route.sol'][name]
  const { object, immutableReferences } = c.evm.deployedBytecode
  artifacts[name] = {
    abi: c.abi,
    bytecode: '0x' + c.evm.bytecode.object,
    runtime: object,
    immutableReferences,
  }
}
fs.writeFileSync('contracts/compiled.json', JSON.stringify(artifacts))
const intentResult = compile({
  'IntentPayout.sol': {
    content: fs.readFileSync('contracts/IntentPayout.sol', 'utf8'),
  },
})
if (intentResult.errors?.some((e) => e.severity === 'error'))
  throw Error(intentResult.errors.map((e) => e.formattedMessage).join('\n'))
const intent = intentResult.contracts['IntentPayout.sol'].IntentPayout
fs.writeFileSync(
  'contracts/intent.json',
  JSON.stringify({
    abi: intent.abi,
    bytecode: '0x' + intent.evm.bytecode.object,
  }),
)

const trial = result.contracts['Trial.sol'].Trial
fs.writeFileSync(
  'contracts/trial.json',
  JSON.stringify({
    abi: trial.abi,
    bytecode: '0x' + trial.evm.bytecode.object,
  }),
)
