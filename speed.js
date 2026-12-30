// Fixed public fixture from wasm/benchmark.mjs. No wallet access or RPC.
export function measure(modal, lanes, { onTick, onDone, onFail }) {
  const w = new Worker('/prover.mjs', { type: 'module' })
  const start = performance.now()
  const seconds = () => Math.round((performance.now() - start) / 1000)
  onTick(0)
  const timer = setInterval(() => onTick(seconds()), 1000)
  const stop = () => {
    clearInterval(timer)
    w.terminate()
    modal.removeEventListener('close', stop)
  }
  modal.addEventListener('close', stop)
  const fail = () => {
    stop()
    onFail()
  }
  w.onerror = fail
  w.onmessage = ({ data }) => {
    if (data.error) return fail()
    if (data.address) {
      if (data.address !== 'oct4XmjKEd9A96KhoMX94zWJmd28dcPisbWGYWtad1dQ9v5')
        return fail()
      const chain_id = 'octra-mainnet'
      call({
        op: 'key_switch',
        nonce: 1,
        fee: '5000',
        runtime: {
          chain_id,
          tx_signing: { mode: 'opening', domain: chain_id },
        },
        policy: {
          address: data.address,
          proof_math: 'wide',
          proof_key: true,
          wallet_entry: { domain: chain_id, chain_id },
        },
      })
      return
    }
    if (data.tx?.op_type !== 'key_switch') return fail()
    const total = Math.max(1, seconds())
    stop()
    onDone(total, data.lanes)
  }
  function call(fields) {
    w.postMessage({
      seed: btoa(String.fromCharCode(...new Uint8Array(32).fill(1))),
      id: 1,
      lanes,
      ...fields,
    })
  }
  call({ op: 'identity' })
  return stop
}
