import assert from 'node:assert/strict'
import test from 'node:test'
import {
  memoryQuote,
  memoryStamp,
  quotable,
  reconcileMemory,
  type MemoryDraft,
} from '../src/memory-drafts.ts'
import type { Board, Post } from '../shared/contracts.ts'

test('memory quotations preserve a draft, an exact user excerpt and its source without truncation', () => {
  const post = { id: 'M-5', from: { id: 'me' }, kind: 'broadcast', text: '核对\r\n退货 📦 存放区' } as Post
  const text = '退货 📦'
  const exact = memoryQuote('留好草稿  ', post, text).next
  assert.equal(exact, '留好草稿  \n[M-5] 退货 📦')
  assert.equal(memoryQuote('原话\n', post).next, '原话\n[M-5] 核对\n退货 📦 存放区')
  assert.equal(memoryQuote(exact!, post, text).next, undefined)
  assert.equal(memoryQuote('', post, '未出现的话').next, undefined)
  assert.equal(memoryQuote('', post, '\ud83d').next, undefined)
  const cap = memoryQuote('a', post).available + 1 - text.length
  assert.equal(memoryQuote('x'.repeat(cap), post, text).next?.length, 320)
  assert.equal(memoryQuote('x'.repeat(cap + 1), post, text).over, true)
  assert.equal(memoryQuote('x'.repeat(320), post, text).next, undefined)
  assert.ok(quotable(post))
  assert.ok(quotable({ ...post, kind: 'question' }))
  assert.ok(!quotable({ ...post, kind: 'decision' }))
  assert.equal(memoryQuote('', { ...post, from: { ...post.from, id: 'T-01' } }).next, undefined)
})

const draft: MemoryDraft = {
  board: 'retail',
  task: 'T-03',
  title: '补货建议',
  revision: 1,
  text: ' 核对交付日期 ',
  dirty: true,
}
function snapshot(memoryVersion?: number, text?: string) {
  return {
    id: draft.board,
    tasks: [
      {
        id: draft.task,
        revision: 1,
        memoryVersion,
        memory: text ? { id: 'N-' + memoryVersion, revision: 1, text } : undefined,
      },
    ],
  } as unknown as Board
}
test('clearing a note after a concurrent save is different from never having saved it', () => {
  assert.equal(memoryStamp(snapshot().tasks[0]), undefined)
  assert.equal(memoryStamp(snapshot(7, '新版').tasks[0]), 'N-7')
  assert.notEqual(memoryStamp(snapshot(8).tasks[0]), memoryStamp(snapshot().tasks[0]))
  assert.notEqual(memoryStamp(snapshot(8).tasks[0]), memoryStamp(snapshot(10).tasks[0]))
  const drafts = new Map([['active', draft]])
  assert.equal(reconcileMemory(drafts, snapshot(8)), drafts)
})
test('background updates settle only matching current drafts, including whitespace-only edits', () => {
  const drafts = new Map<string, MemoryDraft>([
    ['matched', draft],
    ['space', { ...draft, text: ' ', dirty: false }],
    ['conflict', { ...draft, text: '核对客户编号' }],
    ['undo', { ...draft, undo: true }],
    ['board', { ...draft, board: 'other' }],
    ['revision', { ...draft, revision: 2 }],
  ])
  const board = snapshot(7, draft.text.trim())
  const next = reconcileMemory(drafts, board)
  assert.equal(drafts.size, 6)
  assert.deepEqual([...next.keys()], ['conflict', 'undo', 'board', 'revision'])
  assert.equal(reconcileMemory(next, board), next)
  assert.equal(reconcileMemory(next, snapshot(8, '另一条')), next)
})
test('an empty edit stays protected until reassignment makes the old removal irrelevant', () => {
  const emptied = { ...draft, saved: 'N-7', text: '' }
  const pending = new Map([
    ['empty', emptied],
    ['text', draft],
  ])
  const board = snapshot(7, '初始记录')
  assert.equal(reconcileMemory(pending, board), pending)
  assert.equal(reconcileMemory(pending, snapshot(8, '新记录')), pending)
  const reassigned = snapshot()
  reassigned.tasks[0].revision++
  assert.deepEqual([...reconcileMemory(pending, reassigned).keys()], ['text'])
})
