import { strict as assert } from 'node:assert'
import test from 'node:test'
import {
  chatWindow,
  liveSteps,
  retainedRun,
  retainTeamEvents,
  savedRun,
  transcript,
  sessionReady,
} from '../src/auto-team.ts'
import type { RunInfo, TurnReceipt } from '../shared/contracts'

const tasks = [
  { id: 't1', title: '成本', after: [], status: 'done', text: 'value' },
  { id: 't2', title: '校验', after: ['t1'], status: 'failed', text: '' },
]
const text = JSON.stringify({ kind: 'jagent.team.v1', tasks })
const request = { role: 'ASSISTANT', text: '', calls: [{ id: 'call', name: 'delegate_tasks' }] }
const tool = { role: 'TOOL', callId: 'call', text }

test('show a shortened report only from the committed host result, never a literal ellipsis', () => {
  const snapshot = (originalChars?: unknown) => {
    const text = JSON.stringify({
      kind: 'jagent.team.v1',
      tasks: [{ ...tasks[0], text: 'pending…', originalChars }],
    })
    return transcript([request, { ...tool, text }])[0].team![0]
  }
  assert.equal(snapshot(6000).originalChars, 6000)
  for (const bad of [undefined, 1, '6000', 9.2, -2, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(snapshot(bad).originalChars, undefined)
  }
})

test('saved work follows exact committed turn boundaries before filtering and pagination', () => {
  const batch = [{ role: 'USER', text: 'same' }, request, tool, { role: 'ASSISTANT', text: 'same' }]
  const usage = { modelCalls: 3, toolCalls: 1, inputTokens: 20, outputTokens: 4 }
  const first: TurnReceipt = {
    runId: '00000000-0000-0000-0000-000000000001',
    worker: 'assistant',
    firstMessage: 0,
    messageCount: 4,
    savedAt: 1700000000000,
    usage,
  }
  const second = { ...first, runId: '00000000-0000-0000-0000-000000000002', firstMessage: 4 }
  const messages = [...batch, ...batch]
  const completed = { run: second.runId, before: 1 }
  const snapshot = { id: 'current', revision: 2, messages, receipts: [first, second] }
  assert(savedRun(snapshot, first.runId))
  assert(!savedRun({ ...snapshot, receipts: [first] }, second.runId))
  assert(!savedRun({ ...snapshot, receipts: undefined }, second.runId))
  assert(!savedRun({ ...snapshot, receipts: [first, first] }, first.runId))
  assert(!savedRun({ ...snapshot, receipts: [{ ...first, messageCount: 2 }] }, first.runId))
  assert(sessionReady(snapshot, 'current', 1, completed))
  assert(!sessionReady(snapshot, 'other', 1, completed))
  assert(!sessionReady(snapshot, 'current', 3))
  assert(!sessionReady({ ...snapshot, receipts: [first] }, 'current', 1, completed))
  assert(!sessionReady({ ...snapshot, revision: 1 }, 'current', 1, completed))
  assert(sessionReady({ ...snapshot, receipts: undefined }, 'current', 1, completed))
  assert(!sessionReady({ ...snapshot, receipts: undefined, revision: 1 }, 'current', 1, completed))
  assert.equal(transcript(messages, true, [first, second]).at(-1)?.receipt?.runId, second.runId)
  const saved = (records: TurnReceipt[]) =>
    transcript(messages, true, records)
      .filter((item) => item.team)
      .map((item) => item.receipt)
  assert.deepEqual(saved([second, first]), [first, second])
  assert.deepEqual(saved([second]), [undefined, second])
  assert.deepEqual(saved([]), [undefined, undefined])
  assert.deepEqual(saved([first, { ...second, firstMessage: 0 }]), [undefined, undefined])
  assert.deepEqual(saved([first, { ...second, runId: first.runId }]), [undefined, undefined])
  for (const invalid of [
    { messageCount: 8 },
    { messageCount: 3 },
    { firstMessage: 1 },
    { savedAt: -1 },
    { runId: 'bad' },
    { usage: { ...usage, toolCalls: -1 } },
  ]) {
    assert.deepEqual(saved([{ ...first, ...invalid }]), [undefined, undefined])
  }
  const long = [...Array.from({ length: 30 }, () => batch).flat(), ...batch]
  const receipt = { ...second, firstMessage: 120 }
  const transcriptRows = transcript(long, true, [receipt])
  assert.equal(transcriptRows.at(-2)?.receipt, receipt)
  assert.equal(transcriptRows[1].receipt, undefined)
  const run: RunInfo = {
    id: first.runId,
    worker: 'assistant',
    status: 'SUCCEEDED',
    session: 'a',
    usage,
    approvals: [],
  }
  assert.equal(retainedRun(first, 'a', [{ ...run, id: second.runId }, run]), run)
  for (const invalid of [
    { id: second.runId },
    { session: 'branch' },
    { worker: 'other' },
    { status: 'FAILED' },
    { status: 'RUNNING' },
  ]) {
    assert.equal(retainedRun(first, 'a', [{ ...run, ...invalid }]), undefined)
  }
})
test('only matching tool calls produce saved reports, prose and unrelated tools stay separate', () => {
  const quote = { role: 'USER', text }
  assert.deepEqual(transcript([quote, tool]), [quote])
  assert.deepEqual(transcript([request, { ...tool, callId: 'x' }]), [])
  assert.deepEqual(transcript([request, { ...tool, text: 'denied' }]), [])
  assert.deepEqual(transcript([request, quote, tool]), [quote])
  assert.deepEqual(transcript([request, tool])[0].team, tasks)
  assert.deepEqual(transcript([request, { ...tool, text: text.replace('"t2"', '"t1"') }]), [])
})
test('a finished stream is a preview until the runtime supplies the actual worker report', () => {
  const path = 'assistant/auto/t1'
  const base = { timestamp: 0, runId: 'r' }
  const timeline = [
    { ...base, path: 'assistant/auto', sequence: 1, type: 'TEAM_PLANNED', data: { steps: tasks } },
    { ...base, path, sequence: 2, type: 'WORKER_FINISHED', data: {} },
  ]
  const answer = '证'.repeat(4100) + '仅限预览的尾句'
  const stream = { [path]: '工具调用前缀' + answer }
  const [live] = liveSteps(timeline, false, stream)
  assert.equal(live.status, 'done')
  assert.equal(live.preview, true)
  assert.equal(live.text, stream[path])
  const report = answer.slice(0, 4000) + '…'
  const [ended] = liveSteps(timeline, true, stream, [{ path, text: report }])
  assert.equal(ended.preview, undefined)
  assert.equal(ended.text, report)
  assert.equal(liveSteps(timeline, true, stream, [{ path, text: '' }])[0].text, '')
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
