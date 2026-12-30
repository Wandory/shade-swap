import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { clampLanes, presets, defaultLanes } from '../../power.js'
import { check, Notice, patience } from '../../ethereum.js'

test('both engines are the reviewed builds and take the thread count', async () => {
  const engine = await readFile('public/parallel.mjs', 'utf8')
  assert.match(engine, /pthreadPoolSize=\(Module\["lanes"\]\|\|4\)\+/)
  for (const name of ['parallel', 'kernel'])
    assert(WebAssembly.validate(await readFile(`public/${name}.wasm`)))
})
test('presets stay inside the device limits', () => {
  assert.equal(clampLanes('99', 12), 12)
  assert.equal(clampLanes('x', 12), 1)
  assert.deepEqual(
    presets(12).map(([, n]) => n),
    [2, 4, 9, 12],
  )
  assert.deepEqual(presets(1), [['Light', 1]])
  assert.deepEqual([1, 2, 4, 6, 12].map(defaultLanes), [1, 2, 4, 5, 9])
})
test('only marked notices let a route keep polling', () => {
  const thrown = (options) => {
    try {
      check(false, 'text', options)
    } catch (e) {
      return e
    }
  }
  assert(thrown() instanceof Notice)
  assert.equal(thrown().retry, false)
  assert.equal(thrown({ retry: true }).retry, true)
})

test('only a failed check or a refusal stops a running swap', () => {
  const node = Object.assign(Error('committed state changed'), { code: -32000 })
  for (const e of [node, TypeError('Failed to fetch'), Error('HTTP 502')])
    assert.equal(patience(e), 200)
  assert.equal(patience(new Notice('wait', { retry: true })), 400)
  assert.equal(patience(new Notice('The amount does not match')), 0)
  assert.equal(patience({ code: 4001 }), 0)
  assert.equal(patience(Error('Octra check 91')), 3)
})
