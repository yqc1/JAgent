import type { RunEvent, Session } from '../shared/contracts'

export type StepStatus = 'waiting' | 'running' | 'done' | 'failed' | 'skipped' | 'stopped'
export type AutoStep = { id: string; title: string; after: string[]; status: StepStatus; text: string }
type Message = Session['messages'][number]
export type ChatItem = Message & { team?: AutoStep[]; hired?: string }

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
      (saved && (!['done', 'failed', 'skipped'].includes(row.status) || typeof row.text !== 'string'))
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
  const calls = new Map<string, string>()
  for (const message of messages) {
    if (message.role === 'TOOL') {
      const name = message.callId && calls.get(message.callId)
      if (message.callId && name && calls.delete(message.callId)) {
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
          const team =
            name === 'delegate_tasks' && data?.kind === 'jagent.team.v1' ? steps(data.tasks, true) : []
          if (team.length) visible.push({ ...message, team })
        } catch {
          /* Denied or invalid tool calls have no report. */
        }
      }
      continue
    }
    calls.clear()
    if (message.role === 'ASSISTANT') {
      for (const call of message.calls ?? [])
        if (call.name === 'delegate_tasks' || (includeHiring && call.name === 'create_employee'))
          calls.set(call.id, call.name)
    }
    if (message.text.trim()) visible.push(message)
  }
  return visible
}

export function liveSteps(timeline: RunEvent[], ended: boolean): AutoStep[] {
  const plan = timeline.find((e) => e.type === 'TEAM_PLANNED')
  if (!plan) return []
  const tasks = steps(plan.data.steps, false)
  for (const e of timeline) {
    if (e.sequence <= plan.sequence) continue
    const task = tasks.find((t) => e.path === plan.path + '/' + t.id)
    if (!task) continue
    if (e.type === 'WORKER_STARTED') task.status = 'running'
    if (e.type === 'WORKER_FINISHED') task.status = 'done'
    if (e.type === 'WORKER_FAILED') task.status = 'failed'
    if (e.type === 'NODE_SKIPPED') task.status = 'skipped'
  }
  if (ended) for (const t of tasks) if (t.status === 'waiting' || t.status === 'running') t.status = 'stopped'
  return tasks
}
