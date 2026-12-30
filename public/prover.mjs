// The proof engine. With shared memory one engine works on several operations at
// once, on many threads. Without it (the browser inside a wallet app) it takes
// one at a time, and the page may start a second engine.
let ready
const waiting = new Set()
let timer
async function open(wanted, jobs) {
  const shared = crossOriginIsolated && typeof SharedArrayBuffer !== 'undefined'
  const lanes = shared
    ? Math.max(
        1,
        Math.min(
          Math.trunc(wanted) || 1,
          navigator.hardwareConcurrency || 1,
          32,
        ),
      )
    : 1
  if (lanes > 1)
    try {
      const { default: init } = await import('./parallel.mjs')
      return { module: await init({ lanes, jobs }), lanes }
    } catch {
      // Not enough memory for the threads: one thread still works.
    }
  const { default: init } = await import('./kernel.mjs')
  return { module: await init(), lanes: 1 }
}
function collect(module, lanes) {
  for (;;) {
    const text = module.ccall('poll', 'string', [], [])
    if (!text) break
    const { job, ...result } = JSON.parse(text)
    waiting.delete(job)
    self.postMessage({ ...result, id: job, lanes })
  }
  if (waiting.size) timer = setTimeout(collect, 40, module, lanes)
  else timer = null
}
self.onmessage = async ({
  data: { id, lanes: wanted = 4, jobs = 1, ...data },
}) => {
  try {
    ready ||= open(wanted, jobs)
    const { module, lanes } = await ready
    waiting.add(id)
    const started = module.ccall(
      'start',
      'number',
      ['string'],
      [JSON.stringify({ ...data, lanes, job: id })],
    )
    if (!started) throw Error('No free thread')
    if (!timer) collect(module, lanes)
  } catch {
    waiting.delete(id)
    self.postMessage({
      id,
      fatal: true,
      error:
        'WebAssembly did not start. Check the memory available to the browser.',
    })
  }
}
