import type { Artifact, Board, Task } from '../../shared/protocol'
import { assigned } from '../../shared/messages.ts'

export type ReviewFile = {
  file: Artifact
  current: boolean
  stale: boolean
  inputs: { task: Task; excerpt: boolean }[]
}

// A worker may send the same version to the coordinator and several peers.
// Only a matching input receipt can tell us which version a later run actually used.
export function reviewFiles(board: Board, stale: readonly string[]): ReviewFile[] {
  const files = new Map(board.files.map((f) => [f.id, f]))
  const delivered = new Map<string, ReviewFile>()
  // Hosts flag the changed sources. Their downstream conclusions also need
  // rechecking. Iterating the growing set visits each affected task once.
  const affected = new Set(stale)
  for (const id of affected) {
    for (const task of board.tasks) {
      if (task.status === 'review' || task.spec.deps.includes(id)) affected.add(task.id)
    }
  }
  for (const post of board.messages) {
    if (!post.file || !['delivery', 'review'].includes(post.kind) || delivered.has(post.file)) continue
    const file = files.get(post.file)
    if (
      !file ||
      file.by.id !== post.from.id ||
      file.by.agent !== post.from.agent ||
      file.by.revision !== post.from.revision
    )
      continue
    const current =
      assigned(board, file.by) &&
      board.tasks.some((task) => task.id === file.by.id && task.output === file.id)
    delivered.set(file.id, { file, current, stale: current && affected.has(file.by.id), inputs: [] })
  }
  for (const task of board.tasks) {
    const receipt = task.handoff
    if (!receipt || receipt.revision !== task.revision || !Array.isArray(receipt.dependencies)) continue
    for (const ref of receipt.dependencies) {
      const entry = delivered.get(ref.file)
      if (
        !entry?.current ||
        typeof ref.excerpt !== 'boolean' ||
        entry.file.by.id !== ref.task ||
        entry.file.by.revision !== ref.revision ||
        !task.spec.deps.includes(ref.task)
      )
        continue
      entry.inputs.push({ task, excerpt: ref.excerpt })
    }
  }
  return [...delivered.values()]
}

type Detail = { summary: string; changes: { label: string; value: string }[] }

// Interpret only the standard, record-bound format. Keep custom artifacts as
// plain text and withhold a file that explicitly belongs to another record.
export function reviewDetail(file: Artifact, recordId: string): Detail | null {
  const detail: Detail = { summary: '', changes: [] }
  if (!file.text.trimStart().startsWith('{')) return detail
  try {
    const data = JSON.parse(file.text)
    if (data.recordId == null) return detail
    if (data.recordId !== recordId || (data.taskId && data.taskId !== file.by.id)) return null
    const excerpt = data.fact?.excerpt ?? data.proposal?.note
    if (typeof excerpt === 'string') detail.summary = excerpt
    const changes = data.proposal?.changes
    if (Array.isArray(changes)) {
      for (const change of changes) {
        if (typeof change?.label !== 'string' || typeof change.after !== 'string') continue
        const unit = typeof change.unit === 'string' && change.unit && change.after ? ' ' + change.unit : ''
        detail.changes.push({ label: change.label, value: change.after + unit })
      }
    }
  } catch {
    // A host may supply plain text that simply begins with a brace.
  }
  return detail
}
