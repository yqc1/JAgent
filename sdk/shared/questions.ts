import type { Board, Post } from './protocol'

/** A retry can keep the assignment revision but replace the live question. */
export function isPendingQuestion(board: Board, m: Post): boolean {
  if (m.kind !== 'question') return false
  const task = board.tasks.find((item) => item.id === m.from.id)
  if (m.from.revision && (task?.revision !== m.from.revision || task.status !== 'waiting')) return false
  if (board.data.question === m.id) return !board.data.choice
  if (board.messages.some((v) => v.quote === m.id && ['reply', 'decision'].includes(v.kind))) return false
  if (!task) return !m.from.revision
  if (task.pendingQuestion !== undefined) return task.pendingQuestion?.id === m.id
  // Older servers have no pointer. Only offer the last question, never an earlier unanswered one.
  return (
    board.messages.findLast(
      (post) => post.kind === 'question' && post.from.id === task.id && post.from.revision === task.revision,
    )?.id === m.id
  )
}
