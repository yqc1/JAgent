import type { Board, Post, Task } from '../shared/contracts'

export const memoryLimit = 320

// Only explicit human messages can be promoted. A review result or an approval
// must never become an instruction for a later execution.
export function quotable(post: Post) {
  return (
    post.from.id === 'me' &&
    ['message', 'reply', 'question', 'broadcast'].includes(post.kind) &&
    !!post.text.trim()
  )
}

export function memoryQuote(draft: string, post: Post, selection = post.text) {
  const source = '[' + post.id + '] '
  const prefix = draft && !draft.endsWith('\n') ? draft + '\n' : draft
  const available = Math.max(0, memoryLimit - prefix.length - source.length)
  const text = selection.trim()
  if (
    !quotable(post) ||
    !text ||
    !post.text.replace(/\r\n?/g, '\n').includes(text.replace(/\r\n?/g, '\n')) ||
    /[\uD800-\uDFFF]/u.test(text)
  )
    return { available, error: '请从这条原消息中选取文字。' }
  const quote = source + text.replace(/\r\n?/g, '\n')
  if (draft.includes(quote)) return { available, error: '草稿中已有这段原话。' }
  if (!available) return { available, error: '记忆草稿已放不下引用，请先精简草稿。' }
  if (prefix.length + quote.length > memoryLimit)
    return { available, error: '请选取不超过 ' + available + ' 个字符的原文。', over: true }
  return { available, next: prefix + quote }
}

export type MemoryDraft = {
  board: string
  task: string
  title: string
  revision: number
  saved?: string
  text: string
  dirty: boolean
  undo?: boolean
}

export function memoryStamp(t: Task) {
  if (t.memory?.revision === t.revision) return t.memory.id
  return t.memoryVersion ? 'cleared-' + t.memoryVersion : undefined
}

export function memoryKey(board: string, task: string, revision: number) {
  return JSON.stringify([board, task, revision])
}

// A save from another window can match my text while the inspector isn't mounted.
// Remove that draft once, so later versions don't look like a new conflict.
export function reconcileMemory(drafts: Map<string, MemoryDraft>, board: Board) {
  let result = drafts
  for (const [key, note] of drafts) {
    if (note.board !== board.id) continue
    const task = board.tasks.find((t) => t.id === note.task)
    if (!task) continue
    if (task.revision !== note.revision) {
      // An unconfirmed deletion belongs to the old note and has nothing to archive.
      if (note.dirty && note.text.trim()) continue
    } else {
      if (note.undo || memoryStamp(task) === note.saved) continue
      if (note.dirty && note.text.trim() !== (task.memory?.text ?? '')) continue
    }
    if (result === drafts) result = new Map(drafts)
    result.delete(key)
  }
  return result
}
