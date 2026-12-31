import type { AutoStep } from './auto-team'

// A pending approval only stops its own lane. Never suggest progress for
// cancelled work, blocked dependencies, or a restored transcript.
export function crewPhase(tasks: AutoStep[], live: boolean, interrupted: boolean, leadWaiting = false) {
  if (interrupted || tasks.length === 0 || (live && leadWaiting)) return 'quiet'
  if (tasks.every((task) => task.status === 'done')) return live ? 'collecting' : 'settled'
  if (live && tasks.some((task) => task.status === 'running' && !task.awaiting)) return 'active'
  return 'quiet'
}
export type CrewPhase = ReturnType<typeof crewPhase>

export function routeFor(task: AutoStep, phase: CrewPhase) {
  if (phase === 'quiet') return 'still'
  if (task.status === 'done') return phase === 'collecting' ? 'return' : 'delivered'
  if (phase === 'active' && task.status === 'running' && !task.awaiting) return 'send'
  return 'still'
}

export type Lane = ReturnType<typeof routeFor>

export function crewReport(tasks: AutoStep[], live: boolean, interrupted: boolean, leadWaiting = false) {
  const phase = crewPhase(tasks, live, interrupted, leadWaiting)
  const done = tasks.filter((t) => t.status === 'done').length
  const active = tasks.filter((t) => t.status === 'running')
  const waiting = active.some((t) => t.awaiting)
  const working = active.filter((t) => !t.awaiting).length
  function summary() {
    if (tasks.some((t) => t.status === 'stopped')) return '已停止'
    if (interrupted) return '本轮未完成'
    if (live && leadWaiting) return '等待批准'
    if (phase === 'settled') return '协作完成'
    if (phase === 'collecting') return '主 Agent 正在汇总'
    if (waiting) return working ? '等待批准 · ' + working + ' 人处理中' : '等待批准'
    if (working > 1) return '并行处理中'
    if (working) return '正在协作'
    if (tasks.some((t) => t.status === 'denied')) return '操作被拒绝'
    if (live && tasks.some((t) => t.status === 'waiting')) return '正在协作'
    return done ? '部分任务未完成' : '未完成交付'
  }
  const label = summary()
  const mainStatus =
    phase === 'settled'
      ? '汇总完成'
      : phase === 'collecting'
        ? '正在汇总'
        : live && leadWaiting
          ? '等你批准'
          : !live || interrupted
            ? label
            : waiting && !working
              ? '等待员工获批'
              : '统筹与汇总'
  return { done, summary: label, mainStatus, phase } as const
}
