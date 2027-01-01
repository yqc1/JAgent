import type { Address, Board, Post, PostKind, Task } from './protocol'
import type { Recipient } from './broadcast'
import { isPendingQuestion } from './questions.ts'

export const taskBy = (b: Board, id: string) => b.tasks.find((t) => t.id === id)

export function assigned(board: Board, address: Address) {
  if (!address.revision) return address.id === 'me' || address.id === 'atlas'
  const task = taskBy(board, address.id)
  return task?.revision === address.revision && task.spec.agent === address.agent
}

export function assignmentTitle(board: Board, address: Address) {
  const task = taskBy(board, address.id)
  if (task?.revision === address.revision && task.spec.agent === address.agent) return task.spec.title
  return board.history?.find(
    (h) => h.id === address.id && h.revision === address.revision && h.spec.agent === address.agent,
  )?.spec.title
}

function validContent(board: Board, m: Post) {
  if (!assigned(board, m.from)) return false
  if (!m.file) return true
  const file = board.files.find((f) => f.id === m.file)
  return !!file && assigned(board, file.by) && taskBy(board, file.by.id)?.output === file.id
}

// Routing accepts a reply to a worker post only if Board.liveInbox still contains
// it. Check just this quote chain, walking backwards to avoid recursion and cycles.
export function current(board: Board, m: Post) {
  if (!validContent(board, m)) return false
  if (m.kind === 'question') return isPendingQuestion(board, m)
  if (!m.from.revision || !m.quote) return true
  const owner = m.from.id
  const decision = taskBy(board, owner)?.decision
  let child = m
  for (let i = board.messages.findIndex((p) => p.id === m.id) - 1; i >= 0; i--) {
    const source = board.messages[i]
    if (source.id !== child.quote) continue
    const own = source.from.id === owner
    if (
      !validContent(board, source) ||
      (!own && !source.audience.some((a) => a.id === owner && assigned(board, a)))
    )
      return false
    if (source.kind === 'question') {
      // A worker may still refer to its own closed question, but not to a peer's.
      if (!own && source.from.revision && !isPendingQuestion(board, source)) return false
      if (decision && child.from.id === 'me' && child.kind === 'reply' && decision.questionId !== source.id)
        return false
    }
    if (!source.quote) return true
    child = source
  }
  return false
}

// Private traffic links only represent the two assignments visible on the graph.
export function activeLink(board: Board, m: Post) {
  return (
    m.to !== 'all' && assigned(board, m.from) && m.audience.some((a) => a.id === m.to && assigned(board, a))
  )
}

export function assignmentPosts(board: Board, id: string) {
  return board.messages.filter(
    (m) =>
      (m.from.id === id && assigned(board, m.from)) ||
      m.audience.some((a) => a.id === id && assigned(board, a)),
  )
}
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
  if (!source || source.output !== id || !file || !assigned(b, file.by)) return false
  if (to === 'all') return source.spec.channel === 'team'
  const dest = taskBy(b, to)
  return !dest || source === dest || canTalk(source, dest)
}

export type Draft = { text: string; kind: PostKind; file?: string }
export type Destination = { to: string; quote?: string; recipient?: Address }
export type SavedDraft = { destination: Destination; draft: Draft; audience?: Recipient[] }

// A task ID can be reused. Keep the original address even when a board update
// arrives between choosing a recipient and typing the first character.
export function destinationFor(board: Board, to: string, quote?: string): Destination {
  const task = taskBy(board, to)
  const sender = quote ? board.messages.find((m) => m.id === quote)?.from : undefined
  const recipient = sender ?? (task && { id: to, agent: task.spec.agent, revision: task.revision })
  return { to, quote, recipient }
}

export function expiredDestination(board: Board, { to, quote, recipient }: Destination) {
  if (recipient && (recipient.id !== to || !assigned(board, recipient))) return '指派已变更'
  if (quote) {
    const original = board.messages.find((m) => m.id === quote)
    if (!original || original.from.id !== to || !current(board, original)) return '原消息已无法回复'
  }
  return ''
}

export function draftKey(workspace: string, board: Board, destination: Destination) {
  const { to, quote, recipient } = destination
  const task = taskBy(board, to)
  return JSON.stringify([
    workspace,
    board.id,
    'me',
    to,
    recipient?.agent ?? task?.spec.agent ?? to,
    recipient?.revision ?? task?.revision ?? 0,
    quote ?? '',
  ])
}

export function archivedDrafts(workspace: string, board: Board, drafts: Record<string, SavedDraft>) {
  return Object.entries(drafts).filter(
    ([key, { destination, draft }]) =>
      (draft.text || draft.file) &&
      key === draftKey(workspace, board, destination) &&
      expiredDestination(board, destination),
  )
}

export function archivedOptions(
  workspace: string,
  board: Board,
  drafts: Record<string, SavedDraft>,
  selected: Destination,
) {
  const old = archivedDrafts(workspace, board, drafts).map(([id, entry]) => ({
    id,
    destination: entry.destination,
    saved: true,
  }))
  const key = draftKey(workspace, board, selected)
  if (expiredDestination(board, selected) && !old.some((item) => item.id === key)) {
    old.push({ id: key, destination: selected, saved: false })
  }
  return old.map((item, index) => ({ ...item, value: 'old-' + index }))
}
