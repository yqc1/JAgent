import type { Artifact, Board, Handoff, Post, Task } from '../shared/contracts'

export function dispatchPost(posts: Map<string, Post>, task: Task, id: string) {
  const post = posts.get(id)
  return post?.audience.some(
    (to) => to.id === task.id && to.agent === task.spec.agent && to.revision === task.revision,
  )
    ? post
    : undefined
}

export function boundary(text: string, n: number) {
  return (
    Number.isInteger(n) &&
    n >= 0 &&
    n <= text.length &&
    !(n > 0 && n < text.length && /[\uD800-\uDBFF]/.test(text[n - 1]) && /[\uDC00-\uDFFF]/.test(text[n]))
  )
}

// Only reconstruct the text when this dispatch recorded the exact cut.
// Older receipts contain IDs, but can't prove which characters reached the input.
export function excerptFor(receipt: Handoff, post: Post) {
  const range = receipt.excerpts?.find((e) => e.message === post.id)
  if (!range || !receipt.memory.includes(post.id)) return
  const { prefixEnd: left, suffixStart: right } = range
  const text = post.text
  if (!boundary(text, left) || !boundary(text, right) || left > right) return
  if (left === right && left !== text.length) return
  const sent = left === right ? text : text.slice(0, left) + ' … ' + text.slice(right)
  return { left, right, sent }
}
export type FileUse = Pick<Task, 'id' | 'revision' | 'run'>

// A changed source also invalidates the pending decision, even when another input can be reused.
export function evidenceChanged(task: Task | undefined, stale: readonly string[] = []) {
  return !!task && stale.length > 0 && (stale.includes(task.id) || task.status === 'review')
}

export function dependencyRef(task: Task, file: Artifact) {
  const receipt = task.handoff
  if (!receipt || receipt.revision !== task.revision) return
  return receipt.dependencies.find(
    (d) =>
      d.file === file.id &&
      d.task === file.by.id &&
      d.revision === file.by.revision &&
      typeof d.excerpt === 'boolean',
  )
}

// One file can be shortened differently for two downstream tasks, or on a later run.
export function dependencyUse(board: Board, file: Artifact, use: FileUse) {
  const task = board.tasks.find((t) => t.id === use.id && t.revision === use.revision && t.run === use.run)
  const ref = task && dependencyRef(task, file)
  if (!ref) return
  if (!ref.excerpt) return { status: 'full' as const }
  const range = ref.cut
  if (!range) return { status: 'legacy' as const }
  const { prefixEnd: left, suffixStart: right, marker } = range
  if (
    !boundary(file.text, left) ||
    !boundary(file.text, right) ||
    left >= right ||
    typeof marker !== 'string' ||
    !marker
  )
    return
  return { status: 'ready' as const, left, right, marker }
}

export function revealStart(mark: HTMLElement | null, padding = 8) {
  const body = mark?.parentElement
  if (!mark || !body) return
  // Use the first line in local coordinates, independent of the dialog's entrance scale.
  body.scrollTop = mark.offsetTop - padding
  body.scrollIntoView({ block: 'nearest' })
}
