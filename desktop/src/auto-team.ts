import type { WebEmployee } from '../shared/web-employee'
import type { RunEvent, Session } from '../shared/contracts'

export type StepStatus = 'waiting' | 'running' | 'done' | 'denied' | 'failed' | 'skipped' | 'stopped'
export type AutoStep = {
  id: string
  title: string
  after: string[]
  status: StepStatus
  text: string
  assignment?: string
  tool?: string
  toolActive?: boolean
  awaiting?: boolean
}
type Message = Session['messages'][number]
export type WebHandoff = Pick<WebEmployee, 'id' | 'name' | 'mode'>
export type ChatItem = Message & { team?: AutoStep[]; hired?: string; web?: WebHandoff }

function assignments(input: unknown, team: AutoStep[]) {
  if (typeof input !== 'string') return
  try {
    const plan = JSON.parse(input)?.tasks
    if (!Array.isArray(plan) || plan.length !== team.length) return
    for (const [i, row] of plan.entries()) {
      if (typeof row?.task === 'string' && row.task.length <= 4096) team[i].assignment = row.task
    }
  } catch {
    /* Older hosts don't retain task text. */
  }
}

// Only accept a matching tool call/result pair. Never render a plan quoted in user or model prose.
function steps(value: unknown, saved: boolean): AutoStep[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) return []
  const result: AutoStep[] = []
  for (const row of value) {
    if (
      !row ||
      row.id !== 't' + (result.length + 1) ||
      typeof row.title !== 'string' ||
      !row.title.trim() ||
      row.title.length > 64 ||
      !Array.isArray(row.after) ||
      row.after.length > result.length ||
      new Set(row.after).size !== row.after.length ||
      !row.after.every((id: unknown) => result.some((t) => t.id === id)) ||
      (saved &&
        (!['done', 'denied', 'failed', 'skipped'].includes(row.status) || typeof row.text !== 'string'))
    )
      return []
    result.push({
      id: row.id,
      title: row.title,
      after: row.after,
      status: saved ? row.status : 'waiting',
      text: saved ? row.text : '',
    })
  }
  return result
}

export function transcript(messages: Message[], includeHiring = false): ChatItem[] {
  const visible: ChatItem[] = []
  const calls = new Map<string, { name: string; arguments?: string }>()
  for (const message of messages) {
    if (message.role === 'TOOL') {
      const call = message.callId && calls.get(message.callId)
      if (message.callId && call && calls.delete(message.callId)) {
        const name = call.name
        try {
          const data = JSON.parse(message.text)
          if (
            name === 'create_employee' &&
            data?.status === 'created' &&
            data.scheduled === false &&
            typeof data.name === 'string' &&
            data.name.trim() &&
            data.name.length <= 40
          )
            visible.push({ ...message, hired: data.name })
          if (
            name === 'request_web_task' &&
            data?.kind === 'jagent.web.v1' &&
            data.status === 'waiting_user' &&
            typeof data.id === 'string' &&
            /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(data.id) &&
            typeof data.name === 'string' &&
            data.name.trim() &&
            data.name.length <= 40 &&
            ['read', 'fill', 'transfer'].includes(data.mode)
          )
            visible.push({ ...message, web: { id: data.id, name: data.name, mode: data.mode } })
          const team =
            name === 'delegate_tasks' && data?.kind === 'jagent.team.v1' ? steps(data.tasks, true) : []
          if (team.length) {
            assignments(call.arguments, team)
            visible.push({ ...message, team })
          }
        } catch {
          /* Denied or invalid tool calls have no report. */
        }
      }
      continue
    }
    calls.clear()
    if (message.role === 'ASSISTANT') {
      for (const call of message.calls ?? [])
        if (
          call.name === 'delegate_tasks' ||
          (includeHiring && ['create_employee', 'request_web_task'].includes(call.name))
        )
          calls.set(call.id, call)
    }
    if (message.text.trim()) visible.push(message)
  }
  return visible
}

// Keep the same React key and split-panel index as the 60-message window
// advances or expands. Relative indexes can leak a selection into the next turn.
export function chatWindow(messages: ChatItem[], older: number) {
  const first = Math.max(0, messages.length - 60 - older)
  let teamCount = 0
  const rows: { message: ChatItem; index: number; teamIndex: number }[] = []
  messages.forEach((message, index) => {
    if (index >= first) rows.push({ message, index, teamIndex: teamCount })
    if (message.team) teamCount++
  })
  return { rows, teamCount, hasMore: first > 0 }
}

// Preserve the small worker lifecycle and the terminal denial, even if tools
// from a different branch produce hundreds of events before this run ends.
export function retainTeamEvents(timeline: RunEvent[]) {
  const start = timeline.length - 200
  if (start <= 0) return timeline
  // A quieter worker may be waiting for approval while a sibling fills the
  // window. Keep its last open request, never an unbounded approval log.
  const pending = new Map<string, RunEvent>()
  for (const event of timeline) {
    if (!/\/auto\/t[1-4]$/.test(event.path)) continue
    if (event.type === 'APPROVAL_REQUESTED') pending.set(event.path, event)
    if (event.type === 'APPROVAL_RESOLVED' || event.type === 'TOOL_FINISHED') pending.delete(event.path)
  }
  return timeline.filter(
    (e, i) =>
      i >= start ||
      e.type === 'TEAM_PLANNED' ||
      pending.get(e.path) === e ||
      (/\/auto\/t[1-4]$/.test(e.path) &&
        (['WORKER_STARTED', 'WORKER_FAILED', 'WORKER_FINISHED', 'NODE_SKIPPED'].includes(e.type) ||
          (e.type === 'TOOL_FINISHED' && e.data.status === 'denied'))),
  )
}

// The authoritative snapshot may arrive just before or after the event batch.
export function leadAwaiting(timeline: RunEvent[], path: string, approvals: readonly { path: string }[]) {
  if (approvals.some((a) => a.path === path)) return true
  return (
    timeline.findLast(
      (e) =>
        e.path === path &&
        (e.type === 'APPROVAL_REQUESTED' || e.type === 'APPROVAL_RESOLVED' || e.type === 'TOOL_FINISHED'),
    )?.type === 'APPROVAL_REQUESTED'
  )
}

export function liveSteps(
  timeline: RunEvent[],
  ended: boolean,
  deltas: Record<string, string> = {},
  outputs: { path: string; text: string }[] = [],
  approvals: readonly { path: string }[] = [],
): AutoStep[] {
  const plan = timeline.find((e) => e.type === 'TEAM_PLANNED')
  if (!plan) return []
  const tasks = steps(plan.data.steps, false)
  for (const e of timeline) {
    if (e.sequence <= plan.sequence) continue
    const task = tasks.find((t) => e.path === plan.path + '/' + t.id)
    if (!task) continue
    if (e.type === 'TOOL_REQUESTED' && typeof e.data.tool === 'string') {
      task.tool = e.data.tool
      task.toolActive = true
    }
    if (e.type === 'TOOL_FINISHED' && task.toolActive) task.toolActive = false
    if (e.type === 'APPROVAL_REQUESTED') task.awaiting = true
    if (e.type === 'APPROVAL_RESOLVED' || e.type === 'TOOL_FINISHED') task.awaiting = false
    if (e.type === 'WORKER_STARTED') task.status = 'running'
    if (e.type === 'TOOL_FINISHED' && e.data.status === 'denied') task.status = 'denied'
    if (task.status !== 'denied') {
      if (e.type === 'WORKER_FINISHED') task.status = 'done'
      if (e.type === 'WORKER_FAILED') task.status = 'failed'
    }
    if (e.type === 'NODE_SKIPPED') task.status = 'skipped'
  }
  for (const t of tasks) {
    const path = plan.path + '/' + t.id
    if (!ended && t.status === 'running' && approvals.some((a) => a.path === path)) t.awaiting = true
    t.text = outputs.find((o) => o.path === path)?.text ?? deltas[path] ?? ''
    if (ended && (t.status === 'waiting' || t.status === 'running')) t.status = 'stopped'
  }
  return tasks
}
