// Local, private instance only. Never return private material to an HTTP caller.
import { randomBytes } from 'node:crypto'
import { generatePrivateKey } from 'viem/accounts'
import {
  mkdirSync,
  openSync,
  closeSync,
  readFileSync,
  writeFileSync,
  fsyncSync,
  lstatSync,
} from 'node:fs'
import { resolve, join } from 'node:path'

export function pilotAccounts(directory, create = false) {
  const root = resolve(directory)
  if (root === resolve('dist') || root.startsWith(resolve('dist') + '/'))
    throw Error('Invalid key directory')
  mkdirSync(root, { recursive: true, mode: 0o700 })
  const info = lstatSync(root)
  if (!info.isDirectory() || info.mode & 0o077)
    throw Error('Restrict access to the key directory')
  const file = join(root, 'operator.json')
  try {
    const stat = lstatSync(file)
    if (!stat.isFile() || stat.mode & 0o077)
      throw Error('Check the key file permissions')
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
    if (!create) return null
    const fd = openSync(file, 'wx', 0o600)
    try {
      writeFileSync(
        fd,
        JSON.stringify({
          ethereum: generatePrivateKey(),
          octra: randomBytes(32).toString('base64'),
        }),
      )
      fsyncSync(fd)
    } finally {
      closeSync(fd)
    }
  }
  const credentials = JSON.parse(readFileSync(file, 'utf8'))
  if (
    !/^0x[0-9a-f]{64}$/.test(credentials.ethereum) ||
    Buffer.from(credentials.octra, 'base64').length !== 32
  )
    throw Error('Could not read the keys')
  return credentials
}
