import { runProblem } from '../shared/provider-errors.ts'
import { isPendingQuestion } from '../../sdk/shared/questions.ts'
import type { Assignment, Board, Capability, Library, Post, PostKind, Role, Task } from '../shared/contracts'

export const colors: Record<string, string> = {
  atlas: 'purple',
  iris: 'pink',
  flux: 'gold',
  orion: 'purple',
  lumen: 'blue',
  echo: 'green',
  nova: 'pink',
  vega: 'amber',
}
export const kindNames: Record<Post['kind'], string> = {
  message: '消息',
  question: '提问',
  reply: '回复',
  delivery: '交付',
  broadcast: '广播',
  review: '复核',
  handoff: '交接',
  decision: '决定',
  return: '退回',
  pass: '通过',
}
export const riskNames: Record<Capability['risk'], [string, string]> = {
  READ: ['只读', 'green'],
  DRAFT: ['草稿', 'blue'],
  WRITE: ['每次确认', 'amber'],
  EXECUTE: ['执行确认', 'amber'],
  EXTERNAL: ['外发确认', 'amber'],
  DENY: ['不可用', 'gray'],
}
export const formatNames = {
  summary: '结构化摘要',
  markdown: 'Markdown 文档',
  json: 'JSON 数据',
  table: '表格 CSV',
}
export const failNames = { pause: '暂停并询问我', retry: '安全时重试一次', notify: '通知主协调' }
export const distinct = <T>(items: T[]) => Array.from(new Set(items))
export const toggle = <T>(items: T[], item: T) =>
  items.includes(item) ? items.filter((t) => t !== item) : [...items, item]
export const sensitive = (t: Capability) => ['WRITE', 'EXECUTE', 'EXTERNAL'].includes(t.risk)
export const taskBy = (b: Board, id: string) => b.tasks.find((t) => t.id === id)
export function unfinishedDeps(board: Board, task: Task) {
  return task.spec.deps.filter((id) => taskBy(board, id)?.status !== 'done')
}

export function dispatchNote(board: Board, task: Task) {
  if (task.status === 'failed') return runProblem(task.summary)?.title ?? task.summary
  if (task.status !== 'queued' && task.status !== 'paused') return task.summary
  const count = unfinishedDeps(board, task).length
  if (count) return `等 ${count} 项前置`
  return task.status === 'queued' ? '接收后可开始' : task.summary
}

export const roleLabel = (roles: Role[], id: string) =>
  id === 'me'
    ? '你'
    : id === 'all'
      ? '全体成员'
      : id === 'atlas'
        ? 'Atlas'
        : roles.find((t) => t.id === id)?.label || id
export const related = (b: Board, peer: string) =>
  b.messages.filter((m) => m.from.id === peer || m.audience.some((a) => a.id === peer))
export const current = (b: Board, m: Post) =>
  m.kind === 'question'
    ? isPendingQuestion(b, m)
    : !m.from.revision || taskBy(b, m.from.id)?.revision === m.from.revision
export const answered = (b: Board, m: Post) =>
  b.messages.some((v) => v.quote === m.id && ['decision', 'reply'].includes(v.kind))
export function canTalk(a: Task, b: Task) {
  return (
    a.id !== b.id &&
    (a.spec.channel === 'team' || a.spec.recipients.includes(b.id)) &&
    (b.spec.channel === 'team' || b.spec.recipients.includes(a.id))
  )
}
export function canAttach(b: Board, id: string, to: string) {
  const file = b.files.find((f) => f.id === id)
  const source = file && taskBy(b, file.by.id)
  if (!source || source.output !== id || source.revision !== file?.by.revision) return false
  if (to === 'all') return source.spec.channel === 'team'
  const dest = taskBy(b, to)
  return !dest || source === dest || canTalk(source, dest)
}

export type Draft = { text: string; kind: PostKind; file?: string }
export type Destination = { to: string; quote?: string }
export function draftKey(workspace: string, board: Board, destination: Destination) {
  const { to, quote } = destination
  const rev = taskBy(board, to)?.revision ?? 0
  return JSON.stringify([workspace, board.id, 'me', to, rev, quote ?? ''])
}

export function newAssignment(role: Role, library: Library, initial = false): Assignment {
  return {
    title: initial && role.id === 'iris' ? '交叉复核' : '',
    goal:
      initial && role.id === 'iris' ? '检查安全库存、销量与补货假设是否一致，标注差异并给出复核结论。' : '',
    agent: role.id,
    model: role.models[0],
    tools: role.defaultTools,
    skills: role.defaultSkills,
    prompt: role.prompt,
    context: Object.keys(library.contexts).filter((c) => c !== 'summary'),
    deps: [],
    channel: 'team',
    recipients: [],
    reviewer: 'me',
    maxCalls: 8,
    deadline: 5,
    format: 'summary',
    onError: 'pause',
  }
}
export { switchRole, type Editor, type PerRole } from '../../sdk/shared/assignment.ts'
export function interpolate(spec: Assignment, variables: Record<string, string>) {
  const values: Record<string, string> = { ...variables, goal: spec.goal }
  const missing: string[] = []
  const pattern = /\{\{\s*([a-zA-Z]+)\s*\}\}/g
  const residue = spec.prompt.replace(pattern, '')
  if (residue.includes('{{') || residue.includes('}}')) missing.push('格式不完整')
  const preview = spec.prompt.replace(pattern, (match, name) => {
    if (Object.hasOwn(values, name)) return values[name]
    missing.push(name)
    return match
  })
  return { preview, missing: distinct(missing) }
}
export function requires(spec: Assignment, library: Library) {
  return distinct(library.skills.filter((s) => spec.skills.includes(s.id)).flatMap((s) => s.requires)).filter(
    (t) => !spec.tools.includes(t),
  )
}
export function wouldCycle(
  board: Board,
  editing: string | undefined,
  dep: string,
  seen = new Set<string>(),
): boolean {
  if (!editing || seen.has(dep)) return false
  seen.add(dep)
  return dep === editing || !!taskBy(board, dep)?.spec.deps.some((id) => wouldCycle(board, editing, id, seen))
}
export function safeTemplate(s: Assignment, lib: Library): Assignment {
  const tools = s.tools.filter((id) =>
    lib.tools.some((t) => t.id === id && !sensitive(t) && t.risk !== 'DENY'),
  )
  return {
    ...s,
    tools,
    skills: s.skills.filter((id) =>
      lib.skills.some((k) => k.id === id && k.requires.every((t) => tools.includes(t))),
    ),
    context: [],
    deps: [],
    channel: 'lead',
    recipients: [],
    reviewer: 'me',
  }
}
