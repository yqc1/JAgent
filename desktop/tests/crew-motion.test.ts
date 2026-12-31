import assert from 'node:assert/strict'
import test from 'node:test'
import { crewReport, routeFor } from '../src/crew-motion.ts'
import { leadAwaiting, liveSteps, retainTeamEvents } from '../src/auto-team.ts'
import type { AutoStep, StepStatus } from '../src/auto-team.ts'

const task = (status: StepStatus, awaiting = false): AutoStep => ({
  id: 't1',
  title: 'A',
  status,
  awaiting,
  after: [],
  text: '',
})
const event = (sequence: number, type: string, path: string, data: Record<string, unknown> = {}) => ({
  sequence,
  type,
  path,
  data,
  timestamp: 0,
  runId: 'r',
})
const worker = 'assistant/auto/t1'
const steps = [
  { id: 't1', title: 'A', after: [] },
  { id: 't2', title: 'B', after: [] },
]
const start = [
  event(1, 'TEAM_PLANNED', 'assistant/auto', { steps }),
  event(2, 'WORKER_STARTED', worker),
  event(3, 'WORKER_STARTED', 'assistant/auto/t2'),
]
function links(team: AutoStep[], live = true, interrupted = false, leadWaiting = false) {
  const info = crewReport(team, live, interrupted, leadWaiting)
  return team.map((t) => routeFor(t, info.phase))
}
test('approval suspends its link only, blocked and failed employees do not send traffic', () => {
  const team = [task('running', true), task('running'), task('waiting'), task('done')]
  assert.deepEqual(links(team), ['still', 'send', 'still', 'delivered'])
  assert.match(crewReport(team, true, false).summary, /等待批准.*1 人处理中/)
  assert.deepEqual(
    links([task('denied'), task('failed'), task('skipped'), task('running', true)]),
    Array(4).fill('still'),
  )
  assert.equal(crewReport([], true, false).phase, 'quiet')
})
test('only live synthesis returns results, stopped runs and saved reports show no live traffic', () => {
  const both = [task('done'), task('done')]
  assert.deepEqual(links(both), ['return', 'return'])
  assert.deepEqual(links(both, false), ['delivered', 'delivered'])
  assert.deepEqual(links(both, false, true), ['still', 'still'])
  assert.deepEqual(links([task('done'), task('stopped')], false, true), ['still', 'still'])
  assert.equal(crewReport([task('done'), task('failed')], false, false).summary, '部分任务未完成')
  assert.deepEqual(links([task('running')], false), ['still'])
})
test('pending worker approval survives heavy sibling traffic, then clears after a decision', () => {
  const pending = event(4, 'APPROVAL_REQUESTED', worker)
  const noisySibling = Array.from({ length: 300 }, (_, i) =>
    event(i + 5, 'TOOL_FINISHED', 'assistant/auto/t2', { status: 'ok' }),
  )
  const window = retainTeamEvents([...start, pending, ...noisySibling])
  assert.equal(window.length, 204)
  assert.deepEqual(links(liveSteps(window, false)), ['still', 'send'])
  const resolved = retainTeamEvents([...window, event(305, 'APPROVAL_RESOLVED', worker)])
  assert(!resolved.includes(pending))
  assert.deepEqual(links(liveSteps(resolved, false)), ['send', 'send'])
  assert.deepEqual(links(liveSteps(start, false, {}, [], [{ path: worker }])), ['still', 'send'])
})
test('main agent waiting for a decision cannot claim it is collecting results', () => {
  const team = [task('done')]
  const waiting = event(5, 'APPROVAL_REQUESTED', 'assistant')
  assert.equal(leadAwaiting([waiting], 'assistant', []), true)
  assert.equal(leadAwaiting([], 'assistant', [{ path: 'assistant' }]), true)
  assert.equal(leadAwaiting([waiting, event(6, 'APPROVAL_RESOLVED', 'assistant')], 'assistant', []), false)
  assert.equal(leadAwaiting([], 'assistant', [{ path: worker }]), false)
  assert.deepEqual(links(team, true, false, true), ['still'])
  const info = crewReport(team, true, false, true)
  assert.equal(info.summary, '等待批准')
  assert.equal(info.mainStatus, '等你批准')
})
test('completed tools remain in details, not in the in-progress label', () => {
  const events = [...start, event(4, 'TOOL_REQUESTED', worker, { tool: 'write_file' })]
  assert(liveSteps(events, false)[0].toolActive)
  const current = liveSteps([...events, event(5, 'TOOL_FINISHED', worker, { status: 'ok' })], false)[0]
  assert.equal(current.toolActive, false)
  assert.equal(current.tool, 'write_file')
})
