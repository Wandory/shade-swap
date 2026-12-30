import test from 'node:test'
import assert from 'node:assert/strict'
import { routeSteps } from '../../steps.js'
import { sequence } from '../../workflow.js'
import { payoutFloat } from '../../float.js'
test('automatic payout and retry stay active until success or manual action', () => {
  const show = pending => payoutFloat(pending, 'Robinhood', 'ETH')
  assert.equal(show('Delivering via NEAR Intents').tone, '')
  assert.equal(show('Updating payout quote').tone, '')
  assert.equal(show('Check payout order').tone, 'stop')
  assert.equal(show('NEAR Intents refunded').tone, 'stop')
  assert.equal(show('').tone, 'done')
  assert.equal(show('').hint, 'ETH delivered on Robinhood')
})
const entry = { network: 'Base', symbol: 'USDC' }
const exit = { symbol: 'BTC' }
const confirmed = (rows) => rows.filter((r) => r.state === 'complete').length
test('route adapts to both optional exchanges', () => {
  for (const [model, length] of [
    [{}, 16],
    [{ entry }, 19],
    [{ exit }, 19],
    [{ entry, exit }, 22],
  ]) {
    const rows = routeSteps(model)
    assert.equal(rows.length, length)
    assert.equal(confirmed(rows), 0)
  }
})
test('only observed Octra transitions advance the checklist', () => {
  const job = { octA: 'A', octB: 'B', pending: { hash: 'submitted' } }
  for (const [i, step] of sequence.entries()) {
    job.step = step
    if (step === 'done') job.paid = '123'
    assert.equal(confirmed(routeSteps({ job })), 2 + i + Number(!!job.detected))
    if (step === 'claim') {
      job.detected = 123
      assert.equal(confirmed(routeSteps({ job })), 3 + i)
    }
  }
  delete job.paid
  job.recovered = '10'
  assert.equal(confirmed(routeSteps({ job })), 15)
  assert.equal(routeSteps({ job }).at(-1).state, 'blocked')
})
test('payment pending, partial or refunded cannot finish a NEAR exchange', () => {
  const job = { octA: 'A', octB: 'B', step: 'done', paid: '100' }
  for (const [status, n] of [
    ['PENDING_DEPOSIT', 17],
    ['PROCESSING', 18],
    ['INCOMPLETE_DEPOSIT', 18],
    ['REFUNDED', 18],
    ['FAILED', 17],
    ['SUCCESS', 19],
  ]) {
    assert.equal(
      confirmed(routeSteps({ job, exit: { ...exit, created: true, status } })),
      n,
    )
  }
})
