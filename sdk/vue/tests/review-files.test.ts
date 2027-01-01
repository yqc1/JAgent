import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reviewFiles, reviewDetail } from '../src/review-files.ts'

function example() {
  const sender = { id: 'A', agent: 'supply', revision: 2 }
  const source = { id: 'A', revision: 2, output: 'F-4', spec: { agent: 'supply', deps: [] } }
  const receiver = {
    id: 'B',
    revision: 3,
    spec: { agent: 'restock', deps: ['A'] },
    handoff: { revision: 3, dependencies: [{ task: 'A', revision: 2, file: 'F-4', excerpt: false }] },
  }
  const file = { id: 'F-4', title: '回执', by: sender, version: 2, text: '原文' }
  const post = { id: 'M-1', from: sender, kind: 'delivery', file: 'F-4', to: 'B' }
  return { files: [file], messages: [post, { ...post, id: 'M-2', to: 'atlas' }], tasks: [source, receiver] }
}

test('one version sent to two recipients appears once and retains real input scope', () => {
  const b = example()
  const rows = reviewFiles(b, ['A'])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].current, true)
  assert.equal(rows[0].stale, true)
  assert.deepEqual(rows[0].inputs, [{ task: b.tasks[1], excerpt: false }])
  b.tasks[1].handoff.dependencies[0].excerpt = true
  assert.equal(reviewFiles(b, [])[0].inputs[0].excerpt, true)
})

test('delivery alone and older receipts never prove use by a new assignment', () => {
  for (const change of [
    (b) => (b.tasks[1].handoff = null),
    (b) => (b.tasks[1].handoff.dependencies = undefined),
    (b) => (b.tasks[1].handoff.dependencies[0].excerpt = undefined),
    (b) => b.tasks[1].revision++,
    (b) => (b.tasks[1].spec.deps = []),
    (b) => (b.tasks[1].handoff.dependencies[0].file = 'F-2'),
    (b) => b.tasks[1].handoff.dependencies[0].revision++,
    (b) => (b.tasks[1].handoff.dependencies[0].task = 'C'),
    (b) => (b.tasks[0].spec.agent = 'replacement'),
    (b) => (b.tasks[0].output = 'F-5'),
  ]) {
    const b = example()
    change(b)
    assert.equal(reviewFiles(b, [])[0].inputs.length, 0)
  }
})

test('a changed source invalidates dependent decisions, leaving independent work available', () => {
  const b = example()
  const by = { id: 'B', agent: 'restock', revision: 3 }
  b.tasks[1].output = 'F-5'
  b.files.push({ id: 'F-5', by, version: 3, title: '建议', text: 'hold' })
  b.messages.push({ id: 'M-3', from: by, kind: 'review', file: 'F-5', to: 'me' })
  assert.deepEqual(
    reviewFiles(b, ['A']).map((row) => row.stale),
    [true, true],
  )
  assert.deepEqual(
    reviewFiles(b, ['B']).map((row) => row.stale),
    [false, true],
  )
  assert.deepEqual(
    reviewFiles(b, []).map((row) => row.stale),
    [false, false],
  )
})

test('keep older artifacts separate and refuse unrelated file pointers', () => {
  const b = example()
  b.tasks[0].output = 'F-5'
  assert.equal(reviewFiles(b, [])[0].current, false)
  b.files[0].by = { ...b.files[0].by, revision: 1 }
  assert.equal(reviewFiles(b, []).length, 0)
  b.files = []
  assert.equal(reviewFiles(b, []).length, 0)
})

test('readable excerpts require the matching record, owner and a string value', () => {
  const first = example().files[0]
  const detail = (data) => reviewDetail({ ...first, text: JSON.stringify(data) }, 'sku')
  const summary = (data) => detail(data)?.summary
  assert.equal(reviewDetail(first, 'sku').summary, '')
  assert.equal(reviewDetail({ ...first, text: '{bad' }, 'sku').summary, '')
  assert.equal(summary({ recordId: 'sku', taskId: 'A', fact: { excerpt: '24 件' } }), '24 件')
  assert.equal(summary({ recordId: 'sku', proposal: { note: '请复核' } }), '请复核')
  assert.equal(detail({ recordId: 'other', fact: { excerpt: '24 件' } }), null)
  assert.equal(detail({ recordId: 'sku', taskId: 'B', fact: { excerpt: '24 件' } }), null)
  assert.equal(summary({ recordId: 'sku', proposal: { note: 1 } }), '')
  assert.deepEqual(
    detail({
      recordId: 'sku',
      proposal: { changes: [null, { label: '建议补货', after: '0', unit: '件' }, { label: 3, after: '1' }] },
    }).changes,
    [{ label: '建议补货', value: '0 件' }],
  )
})
