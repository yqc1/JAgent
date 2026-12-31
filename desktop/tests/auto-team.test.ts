import { strict as assert } from 'node:assert'
import test from 'node:test'
import { chatWindow, liveSteps, retainTeamEvents, transcript } from '../src/auto-team.ts'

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

test('only persisted successful creation calls get a hiring receipt in the personal desktop', () => {
  const ask = { ...request, calls: [{ id: 'call', name: 'create_employee' }] }
  const created = { ...tool, text: JSON.stringify({ status: 'created', scheduled: false, name: '日报助理' }) }
  assert.equal(transcript([ask, created], true)[0].hired, '日报助理')
  assert.deepEqual(transcript([ask, created]), [])
  assert.deepEqual(transcript([request, created], true), [])
  assert.deepEqual(transcript([ask, { ...created, text: 'Tool denied by policy or user' }], true), [])
  assert.deepEqual(transcript([created], true), [])
})

test('an actual denied action is never counted as a delivery and blocks the reviewer on live and restored views', () => {
  const path = 'assistant/auto'
  const event = (sequence: number, type: string, leaf = '', data = {}) => ({
    sequence,
    type,
    path: path + leaf,
    data,
    timestamp: 0,
    runId: 'r',
  })
  const events = [
    event(1, 'TEAM_PLANNED', '', { steps: tasks }),
    event(2, 'WORKER_STARTED', '/t1'),
    event(3, 'TOOL_FINISHED', '/t1', { tool: 'write_file', status: 'denied' }),
    event(4, 'WORKER_FAILED', '/t1'),
    event(5, 'NODE_SKIPPED', '/t2'),
  ]
  assert.deepEqual(
    liveSteps(events, true).map((t) => t.status),
    ['denied', 'skipped'],
  )
  const rolled = retainTeamEvents([
    ...events,
    ...Array.from({ length: 340 }, (_, i) => event(i + 6, 'TOOL_FINISHED', '/t3', { status: 'success' })),
  ])
  assert.equal(rolled.length, 205)
  assert.deepEqual(
    liveSteps(rolled, false).map((t) => t.status),
    ['denied', 'skipped'],
  )
  const items = tasks.map((step, i) => ({ ...step, text: '', status: i ? 'skipped' : 'denied' }))
  const saved = { ...tool, text: JSON.stringify({ kind: 'jagent.team.v1', tasks: items }) }
  assert.deepEqual(transcript([request, saved])[0].team, items)
})

test('a sliding chat window never reuses the previous receipt or its split-panel identity', () => {
  const turn = [
    { role: 'USER', text: 'compare' },
    ...transcript([request, tool]),
    { role: 'ASSISTANT', text: 'done' },
  ]
  const history = Array.from({ length: 20 }, () => turn).flat()
  const first = chatWindow(history, 0)
  const next = chatWindow([...history, ...turn], 0)
  const expanded = chatWindow([...history, ...turn], 60)
  assert.equal(first.rows.length, 60)
  assert.equal(first.hasMore, false)
  assert.equal(next.hasMore, true)
  assert.equal(next.teamCount, 21)
  assert.equal(next.rows.at(-2)?.teamIndex, first.teamCount)
  assert.notEqual(next.rows.at(-2)?.index, first.rows.at(-2)?.index)
  assert.deepEqual(next.rows.at(-5), first.rows.at(-2))
  assert.deepEqual(expanded.rows.at(-5), next.rows.at(-5))
})
