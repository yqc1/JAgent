import assert from 'node:assert/strict'
import test from 'node:test'
import type { Board, Artifact, Handoff, Post, Task } from '../shared/contracts.ts'
import { dependencyUse, dispatchPost, excerptFor } from '../src/handoff.ts'

const post = {
  id: 'M-1',
  text: '甲😀乙丙🤝丁',
  audience: [{ id: 'T-2', revision: 2, agent: 'echo' }],
} as Post
const receipt = { memory: ['M-1'] } as Handoff
const cut = (prefixEnd: number, suffixStart: number) => ({
  ...receipt,
  excerpts: [{ message: 'M-1', prefixEnd, suffixStart }],
})
test('uses the range at dispatch, including whole short messages, and never guesses a legacy cut', () => {
  assert.deepEqual(excerptFor(cut(3, 5), post), { left: 3, right: 5, sent: '甲😀 … 🤝丁' })
  assert.equal(excerptFor(cut(8, 8), post)?.sent, post.text)
  assert.equal(excerptFor(receipt, post), undefined)
  assert.equal(excerptFor({ ...cut(3, 5), memory: [] }, post), undefined)
  for (const [start, end] of [
    [2, 5],
    [3, 6],
    [8, 9],
    [-1, 5],
    [1.5, 4],
    [5, 3],
    [0, 0],
  ]) {
    assert.equal(excerptFor(cut(start, end), post), undefined)
  }
})
test('a source belongs to its exact assignment and original audience', () => {
  const posts = new Map([[post.id, post]])
  const task = { id: 'T-2', revision: 2, spec: { agent: 'echo' } } as Task
  assert.equal(dispatchPost(posts, task, post.id), post)
  assert.equal(dispatchPost(posts, { ...task, revision: 3 }, post.id), undefined)
  assert.equal(dispatchPost(posts, { ...task, spec: { ...task.spec, agent: 'iris' } }, post.id), undefined)
  assert.equal(dispatchPost(posts, { ...task, id: 'T-3' }, post.id), undefined)
  assert.equal(dispatchPost(posts, task, 'M-2'), undefined)
})
test('each file excerpt stays pinned to its original file, upstream assignment and downstream run', () => {
  const file = { id: 'F-1', by: { id: 'T-01', revision: 2 }, text: post.text } as Artifact
  const source = { id: 'T-03', revision: 1, run: 'r-1' }
  const ref = { task: 'T-01', revision: 2, file: file.id, excerpt: true }
  const range = { prefixEnd: 3, suffixStart: 5, marker: ' … F-1 … ' }
  const board = (refValue: unknown) =>
    ({ tasks: [{ ...source, handoff: { revision: 1, dependencies: [refValue] } }] }) as unknown as Board
  const current = board({ ...ref, cut: range })
  assert.deepEqual(dependencyUse(current, file, source), {
    status: 'ready',
    left: 3,
    right: 5,
    marker: range.marker,
  })
  assert.deepEqual(dependencyUse(board(ref), file, source), { status: 'legacy' })
  assert.deepEqual(dependencyUse(board({ ...ref, excerpt: false }), file, source), { status: 'full' })
  assert.equal(dependencyUse(board({ ...ref, excerpt: undefined }), file, source), undefined)
  assert.equal(dependencyUse(board({ ...ref, cut: { ...range, prefixEnd: 2 } }), file, source), undefined)
  assert.equal(dependencyUse(current, { ...file, id: 'F-2' }, source), undefined)
  assert.equal(dependencyUse(current, { ...file, by: { ...file.by, revision: 3 } }, source), undefined)
  assert.equal(dependencyUse(current, file, { ...source, run: 'r-2' }), undefined)
  assert.equal(dependencyUse(current, file, { ...source, revision: 2 }), undefined)
  assert.equal(dependencyUse(current, file, { ...source, id: 'T-04' }), undefined)
})
