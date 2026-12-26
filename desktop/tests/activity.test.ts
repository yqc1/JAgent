import assert from 'node:assert/strict'
import test from 'node:test'
import { activityFor } from '../src/panels/activity.ts'
import { route } from '../host/transport.ts'
import type { RunEvent, RunView } from '../shared/contracts.ts'

const usage = { modelCalls: 3, toolCalls: 1, inputTokens: 35, outputTokens: 19 }
const view: RunView = {
  run: { id: 'a', worker: 'inquiries/compose', status: 'RUNNING', session: null, usage, approvals: [] },
  result: null,
}
function event(path: string, type: string, runId = 'a'): RunEvent {
  return { runId, sequence: 1, timestamp: 0, path: 'inquiries/compose/' + path, type, data: {} }
}
test('panel steps track only this run and recover completed steps when event history is incomplete', () => {
  const stream = [
    event('facts', 'WORKER_STARTED'),
    event('rules', 'WORKER_STARTED'),
    event('facts', 'WORKER_FINISHED'),
    event('rules', 'WORKER_FAILED', 'older'),
  ]
  const current = activityFor(view, stream)
  assert.equal(current.states.facts, 'done')
  assert.equal(current.states.rules, 'active')
  assert(!current.finished)
  const complete = activityFor(
    {
      ...view,
      result: {
        id: 'a',
        status: 'SUCCEEDED',
        text: 'ok',
        error: null,
        usage,
        elapsedMillis: 445,
        outputs: ['facts', 'rules', 'draft'].map((name) => ({
          path: 'inquiries/compose/' + name,
          text: 'ok',
        })),
      },
    },
    [],
  )
  assert(complete.finished)
  assert.deepEqual({ ...complete.states }, { facts: 'done', rules: 'done', draft: 'done' })
})
test('panel preserves failed and skipped branches and clears active indicators on termination', () => {
  const final = activityFor(
    {
      ...view,
      result: { id: 'a', status: 'FAILED', text: '', error: 'failed', usage, elapsedMillis: 12, outputs: [] },
    },
    [event('facts', 'WORKER_FAILED'), event('rules', 'WORKER_STARTED'), event('draft', 'NODE_SKIPPED')],
  )
  assert.deepEqual({ ...final.states }, { facts: 'failed', rules: 'skipped', draft: 'skipped' })
})
test('health has a fixed endpoint and the client cannot supply approval totals or replace the catalog', () => {
  assert.deepEqual(route('health', { url: 'http://invalid' }), ['/health'])
  const input = { id: 'south', title: '华南仓', template: 'retail', preset: 'WH-318' }
  assert.deepEqual(route('create', { ...input, quantity: 99, orders: [], token: 'other' }), [
    '/boards',
    input,
  ])
  assert.throws(() => route('create', { ...input, preset: '../WH-318' }))
  assert.deepEqual(route('create', { id: 'simple', title: 'Other', template: 'blank' }), [
    '/boards',
    { id: 'simple', title: 'Other', template: 'blank' },
  ])
})
