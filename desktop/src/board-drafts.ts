import { draftKey, type Destination, type SavedDraft } from '../../sdk/shared/messages.ts'
import type { Board } from '../shared/contracts'
import type { MemoryDraft } from './memory-drafts'

interface Place {
  board: string
  full: boolean
  memoryTask?: string
  destination?: Destination
}

// Owned by one signed-in window, above Studio's connection lifetime.
// Keep addresses and edits only, never an operation, approval or server snapshot.
export interface BoardDrafts {
  memory: Map<string, MemoryDraft>
  messages: Record<string, SavedDraft>
  place?: Place
}
export type DraftBook = Map<string, BoardDrafts>

const unsent = ({ draft }: SavedDraft) => !!(draft.text.trim() || draft.file)
export function hasBoardEdits(book: DraftBook) {
  for (const { memory, messages } of book.values()) {
    if ([...memory.values()].some((note) => note.dirty && !note.undo) || Object.values(messages).some(unsent))
      return true
  }
  return false
}
export function rememberBoard(book: DraftBook, workspace: string, board: Board, edits: BoardDrafts) {
  // A reviewed broadcast list remains the comparison baseline even before
  // typing or after clearing the text. It isn't itself an unsent message.
  if (!edits.memory.size && !Object.values(edits.messages).some((m) => unsent(m) || m.audience)) {
    book.delete(workspace)
    return
  }
  const { memory, messages, place } = edits
  if (!place) {
    book.set(workspace, { memory, messages })
    return
  }
  const message = place.destination && messages[draftKey(workspace, board, place.destination)]
  const destination = message && unsent(message) ? message.destination : undefined
  const memoryTask =
    place.memoryTask &&
    [...memory.values()].some(
      (note) => note.board === board.id && note.task === place.memoryTask && (note.dirty || note.undo),
    )
      ? place.memoryTask
      : undefined
  book.set(workspace, {
    memory,
    messages,
    place:
      destination || memoryTask ? { board: board.id, full: place.full, memoryTask, destination } : undefined,
  })
}
export function resumePlace(book: DraftBook, workspace: string, board: Board) {
  const place = book.get(workspace)?.place
  if (place?.board !== board.id) return
  const memoryTask = board.tasks.some((t) => t.id === place.memoryTask) ? place.memoryTask : undefined
  return { ...place, memoryTask }
}
