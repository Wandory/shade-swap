import { check, eq, claimData, Notice } from './ethereum.js'
export const vault = 'oct5MrNfjiXFNRDLwsodn8Zm9hDKNGAYt3eQDCQ52bSpCHq'
export const validOct = (a) => /^oct[1-9A-HJ-NP-Za-km-z]{44}$/.test(a)
export async function rpc(
  method,
  params = [],
  url = 'https://octra.network/rpc',
) {
  const attempts = method === 'contract_call' ? 5 : 3
  for (let i = 0; i < attempts; i++) {
    // A dropped connection or a server error: repeat a read at once.
    const again = method !== 'octra_submit' && i + 1 < attempts
    let response
    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(90000),
      })
    } catch (e) {
      if (!again) throw e
      await new Promise((resolve) => setTimeout(resolve, 500 * (i + 1)))
      continue
    }
    if (response.status >= 500 && again) {
      await new Promise((resolve) => setTimeout(resolve, 500 * (i + 1)))
      continue
    }
    // The public node limits request bursts. Never repeat a submission blindly.
    if (response.status === 429) {
      if (method !== 'octra_submit' && i + 1 < attempts) {
        await new Promise((resolve) =>
          setTimeout(resolve, 900 * (i + 1) + Math.random() * 400),
        )
        continue
      }
      throw new Notice(
        'The Octra node is limiting requests. Try again in a moment.',
        { retry: method !== 'octra_submit' },
      )
    }
    check(response.ok, 'The Octra node did not answer · ' + response.status, {
      retry: true,
    })
    const data = await response.json()
    if (
      (data.error?.code === -32012 ||
        data.error?.message === 'Program view busy') &&
      method !== 'octra_submit' &&
      i + 1 < attempts
    ) {
      await new Promise((resolve) =>
        setTimeout(resolve, 350 * (i + 1) + Math.random() * 200),
      )
      continue
    }
    // The node asks to repeat, for example "committed state changed during
    // read; retry". Reads repeat here. A submission is repeated by the route,
    // which first looks for the transaction it already sent.
    if (
      /\bretry\b|try again|changed during read|temporar|timed? ?out|unavailable|overload/i.test(
        data.error?.message || '',
      )
    ) {
      if (method !== 'octra_submit' && i + 1 < attempts) {
        await new Promise((resolve) => setTimeout(resolve, 700 * (i + 1)))
        continue
      }
      throw new Notice('The Octra node is busy. Trying again.', { retry: true })
    }
    if (data.error?.message === 'Program view busy')
      throw new Notice('The Octra node is busy. Trying again.', { retry: true })
    if (data.error)
      throw Object.assign(Error(String(data.error.message).slice(0, 200)), {
        code: data.error.code,
      })
    return data.result
  }
}
export async function balance(address) {
  try {
    const b = await rpc('octra_balance', [address])
    check(
      /^\d+$/.test(b.balance_raw) && Number.isSafeInteger(Number(b.nonce)),
      'Octra returned an invalid balance',
    )
    return {
      value: BigInt(b.balance_raw),
      nonce: Number(b.nonce),
      pending: Number(b.pending_nonce ?? b.nonce),
    }
  } catch (e) {
    if (e.code === 100 && e.message === 'sender not found')
      return { value: 0n, nonce: 0, pending: 0 }
    throw e
  }
}
export async function unpaused() {
  const state = await rpc('contract_call', [vault, 'is_paused', [], ''])
  check(
    String(state.result) === '0',
    'The Octra vault is paused or unavailable',
    { retry: true },
  )
}
export async function fee(op) {
  const q = await rpc('octra_recommendedFee', [op])
  const floor =
    op === 'standard' || op === 'call' ? 1n : op === 'claim' ? 3000n : 5000n
  check(
    q && /^\d+$/.test(q.minimum) && /^\d+$/.test(q.recommended),
    'No fee returned for ' + op,
    { retry: true },
  )
  const f = [floor, BigInt(q.minimum), BigInt(q.recommended)].reduce((a, b) =>
    a > b ? a : b,
  )
  check(f > 0n && f <= 10000000n, 'The fee is too high for ' + op, {
    retry: true,
  })
  return f
}
export async function budgets() {
  const [k, e, s, c, d] = await Promise.all(
    ['key_switch', 'encrypt', 'stealth', 'claim', 'decrypt'].map(fee),
  )
  return { a: (k + e + s) * 2n, b: (k + c + d + 1000n) * 2n }
}
export async function output(j) {
  let before = null
  for (let i = 0; i < 64; i++) {
    const page = await rpc('octra_stealthOutputsPage', [
      j.sentEpoch || 0,
      before,
      32,
    ])
    const matches = page.outputs.filter(
      (o) =>
        o.tx_hash === j.hashes.stealth &&
        Number(o.claimed) === 0 &&
        o.amount_hash === 'keyed_output',
    )
    if (matches.length === 1) return matches[0]
    if (!page.has_more) break
    const cursor = Number(page.next_before_id)
    check(
      /^\d+$/.test(page.next_before_id) &&
        Number.isSafeInteger(cursor) &&
        (before === null || cursor < before),
      'Octra returned an invalid page',
    )
    before = cursor
  }
  throw new Notice(
    'The private transfer is not indexed yet. Wait a little, then continue.',
    { retry: true },
  )
}
export async function mint(j) {
  const relay = (method, params) =>
    rpc(method, params, 'https://relayer-002838819188.octra.network/').catch(
      (e) => {
        // These calls only read. "Failure(...)" is the relayer's own trouble: the
        // epoch is too young, or its node has not caught up. Waiting is safe.
        if (/^Failure\(/.test(e.message)) {
          console.warn('bridge', method, e.message.slice(0, 160))
          throw new Notice(
            'The bridge is not ready yet. This usually takes 5 to 15 minutes.',
            { retry: true },
          )
        }
        throw e
      },
    )
  const header = await relay('bridgeHeader', [j.epoch])
  check(header?.message_count > 0, 'Waiting for the bridge header', {
    retry: true,
  })
  // The relayer's message list can fail while the claims themselves are ready.
  // Read each claim instead: claimData checks the recipient, amount and epoch.
  const count = Number(header.message_count)
  check(count <= 64, 'Too many bridge messages in one epoch')
  const matches = []
  for (let leaf = 0; leaf < count; leaf++) {
    const { calldata } = await relay('bridgeClaimCalldata', [j.epoch, leaf])
    try {
      matches.push(claimData(calldata, j.epoch, j.target, BigInt(j.net), leaf))
    } catch {
      // Another user's message.
    }
  }
  check(matches.length === 1, 'Waiting for a matching bridge message', {
    retry: true,
  })
  return matches[0]
}
export async function octConfirmation(hash) {
  let tx
  try {
    tx = await rpc('octra_transaction', [hash])
  } catch (e) {
    if (/not found/i.test(e.message)) return
    throw e
  }
  if (!tx) return
  check(
    ![
      'rejected',
      'dropped',
      'unaccepted',
      'replaced',
      'discarded',
      'failed',
    ].includes(tx.status),
    'Octra · ' + tx.status + '. Check the transaction in the explorer.',
  )
  if (
    tx.status === 'confirmed' ||
    (tx.status === 'accepted' && Number(tx.epoch) > 0)
  )
    return tx
}
