// Creates the service keys once, on the server. Prints public addresses only.
import {
  existsSync,
  writeFileSync,
  readFileSync,
  appendFileSync,
} from 'node:fs'
import { randomBytes } from 'node:crypto'
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts'
import initialize from '../public/kernel.mjs'
const relayFile = '/etc/veil/env'
const feeFile = '/etc/veil/fees.env'
const read = (file) =>
  Object.fromEntries(
    readFileSync(file, 'utf8')
      .split('\n')
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]),
  )
const save = (file, lines) =>
  writeFileSync(file, lines.join('\n') + '\n', { mode: 0o600, flag: 'wx' })
if (existsSync(relayFile) !== existsSync(feeFile))
  throw Error('Only one key file exists. Restore the other one from a backup.')
if (!existsSync(relayFile)) {
  const relay = generatePrivateKey(),
    fees = generatePrivateKey()
  save(feeFile, [
    '# yes lets the timer move collected fees to the relay wallet.',
    'ENABLED=no',
    '# Move funds after about this many fees, keep at most TARGET on the relay.',
    'BATCH=100',
    'TARGET=200',
    'RELAY_ADDRESS=' + privateKeyToAccount(relay).address,
    'FEE_KEY=' + fees,
  ])
  save(relayFile, [
    '# yes accepts real funds. Anything else is preview.',
    'ENABLE_MAINNET=no',
    'FEE_ADDRESS=' + privateKeyToAccount(fees).address,
    'SPONSOR_ETH_KEY=' + relay,
    'SPONSOR_OCT_SEED=' + randomBytes(32).toString('base64'),
  ])
}
const env = read(relayFile),
  fees = read(feeFile)
const kernel = await initialize()
const octra = JSON.parse(
  kernel.ccall(
    'execute',
    'string',
    ['string'],
    [JSON.stringify({ op: 'identity', seed: env.SPONSOR_OCT_SEED })],
  ),
)
// Settings for the automatic OCT purchase. Added once to older files too.
// Only the public batch size may be shared between the two systemd services.
const lpFile = '/etc/veil/lp.env'
const batch = fees.LP_BATCH_ETH ?? env.LP_BATCH_ETH ?? '0.01'
if (!existsSync(lpFile)) {
  if (
    !/^0[.]\d{1,18}$/.test(batch) ||
    !(Number(batch) > 0 && Number(batch) <= 0.1)
  )
    throw Error('Invalid LP batch size')
  save(lpFile, ['LP_BATCH_ETH=' + batch])
}
const config = readFileSync(lpFile, 'utf8').trim()
if (
  !/^LP_BATCH_ETH=0[.]\d{1,18}$/.test(config) ||
  !(Number(config.split('=')[1]) > 0 && Number(config.split('=')[1]) <= 0.1)
)
  throw Error('lp.env must contain only LP_BATCH_ETH')
if (!fees.RELAY_OCT)
  appendFileSync(
    feeFile,
    [
      '# Buy OCT for the relay when it falls below OCT_LOW, up to OCT_TARGET,',
      '# for at most OCT_MAX_ETH at a time.',
      'RELAY_OCT=' + octra.address,
      'OCT_LOW=5',
      'OCT_TARGET=50',
      'OCT_MAX_ETH=0.005',
      '',
    ].join('\n'),
  )
console.log('RELAY ETH ' + privateKeyToAccount(env.SPONSOR_ETH_KEY).address)
console.log('RELAY OCT ' + octra.address)
console.log('FEES ETH  ' + env.FEE_ADDRESS)
console.log(
  'SWAPS     ' + (env.ENABLE_MAINNET === 'yes' ? 'real funds' : 'preview'),
)
console.log('TOP-UPS   ' + (fees.ENABLED === 'yes' ? 'on' : 'off'))
process.exit(0)
