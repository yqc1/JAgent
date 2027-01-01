import assert from 'node:assert/strict'
import test from 'node:test'
import type { Board } from '../shared/contracts.ts'
import { draftKey } from '../../sdk/shared/messages.ts'
import {
  type DraftBook,
  type BoardDrafts,
  rememberBoard,
  resumePlace,
  hasBoardEdits,
} from '../src/board-drafts.ts'
const board = {
  id: 'shop',
  tasks: [{ id: 'T-01', spec: { agent: 'lumen' }, revision: 1 }],
} as unknown as Board
const destination = { to: 'T-01', recipient: { id: 'T-01', agent: 'lumen', revision: 1 } }
const key = draftKey('team', board, destination)
function edits(): BoardDrafts {
  return {
    memory: new Map(),
    messages: { [key]: { destination, draft: { kind: 'message', text: '', file: 'F-1' } } },
    place: { board: board.id, full: true, destination },
  }
}
test('reconnecting restores a file-only edit only in the original workspace and board', () => {
  const book: DraftBook = new Map()
  rememberBoard(book, 'team', board, edits())
  assert.ok(hasBoardEdits(book))
  assert.deepEqual(resumePlace(book, 'team', board)?.destination, destination)
  assert.equal(resumePlace(book, 'personal', board), undefined)
  assert.equal(resumePlace(book, 'team', { ...board, id: 'other' }), undefined)
  const changed = { ...board, tasks: board.tasks.map((t) => ({ ...t, revision: 2 })) }
  assert.equal(resumePlace(book, 'team', changed)?.destination?.recipient?.revision, 1)
  rememberBoard(book, 'personal', board, { memory: new Map(), messages: {} })
  assert.ok(hasBoardEdits(book))
  rememberBoard(book, 'team', board, { memory: new Map(), messages: {} })
  assert.equal(hasBoardEdits(book), false)
  assert.equal(book.size, 0)
})
test('undo can be recovered but does not trigger the close guard or restore an unrelated recipient', () => {
  const book: DraftBook = new Map()
  const current = edits()
  current.memory.set('m', {
    board: 'shop',
    task: 'T-01',
    revision: 1,
    title: '库存',
    text: '我的备注',
    dirty: true,
    undo: true,
  })
  current.place = { ...current.place!, full: false, memoryTask: 'T-01' }
  current.messages[key].draft = { kind: 'message', text: '  ' }
  rememberBoard(book, 'team', board, current)
  assert.equal(hasBoardEdits(book), false)
  assert.equal(resumePlace(book, 'team', board)?.destination, undefined)
  assert.equal(resumePlace(book, 'team', board)?.memoryTask, 'T-01')
  assert.equal(resumePlace(book, 'team', { ...board, tasks: [] })?.memoryTask, undefined)
})
test('the last reviewed broadcast list survives reconnect with no other text or files', () => {
  const book: DraftBook = new Map()
  const all = { to: 'all' }
  const id = draftKey('team', board, all)
  const audience = [{ ...destination.recipient, title: '库存' }]
  const messages: BoardDrafts['messages'] = {
    [id]: { destination: all, draft: { text: '', kind: 'broadcast' }, audience },
  }
  rememberBoard(book, 'team', board, {
    messages,
    memory: new Map(),
    place: { board: board.id, full: false, destination: all },
  })
  assert.equal(book.get('team')?.messages[id].audience, audience)
  assert.equal(hasBoardEdits(book), false)
  assert.equal(resumePlace(book, 'team', board), undefined)
})
