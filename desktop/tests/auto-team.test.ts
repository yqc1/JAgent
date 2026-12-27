import { strict as assert } from 'node:assert'
import test from 'node:test'
import { liveSteps, transcript } from '../src/auto-team.ts'

const tasks = [
  { id: 't1', title: '成本', after: [], status: 'done', text: 'value' },
  { id: 't2', title: '校验', after: ['t1'], status: 'failed', text: '' },
]
const text = JSON.stringify({ kind: 'jagent.team.v1', tasks })
const request = { role: 'ASSISTANT', text: '', calls: [{ id: 'call', name: 'delegate_tasks' }] }
const tool = { role: 'TOOL', callId: 'call', text }
test('only matching tool calls produce saved reports, prose and unrelated tools stay separate', () => {
  const quote = { role: 'USER', text }
  assert.deepEqual(transcript([quote, tool]), [quote])
  assert.deepEqual(transcript([request, { ...tool, callId: 'x' }]), [])
  assert.deepEqual(transcript([request, { ...tool, text: 'denied' }]), [])
  assert.deepEqual(transcript([request, quote, tool]), [quote])
  assert.deepEqual(transcript([request, tool])[0].team, tasks)
  assert.deepEqual(transcript([request, { ...tool, text: text.replace('"t2"', '"t1"') }]), [])
})
test('live reports use worker events and stop unfinished branches when cancelled', () => {
  const event = (sequence: number, type: string, path: string, data: Record<string, unknown> = {}) => ({
    sequence,
    type,
    path,
    data,
    timestamp: 0,
    runId: 'r',
  })
  const timeline = [
    event(1, 'TEAM_PLANNED', 'assistant/auto', { steps: tasks }),
    event(2, 'WORKER_STARTED', 'assistant/auto/t1'),
    event(3, 'WORKER_FINISHED', 'assistant/other/t1'),
  ]
  assert.deepEqual(
    liveSteps(timeline, false).map((t) => t.status),
    ['running', 'waiting'],
  )
  assert.deepEqual(
    liveSteps(timeline, true).map((t) => t.status),
    ['stopped', 'stopped'],
  )
  timeline.push(event(4, 'WORKER_FAILED', 'assistant/auto/t1'), event(5, 'NODE_SKIPPED', 'assistant/auto/t2'))
  assert.deepEqual(
    liveSteps(timeline, true).map((t) => t.status),
    ['failed', 'skipped'],
  )
})
