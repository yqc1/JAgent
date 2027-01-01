import assert from 'node:assert/strict'
import test from 'node:test'
import type { Fields, PanelView } from '../shared/contracts'
import { amend, panelDraft, reconcile, recordChanged, type Drafts } from '../src/panels/drafts.ts'

function page(rows: Record<string, Fields>, keys = ['reason', 'note']): PanelView {
  return {
    spec: {
      id: 'support',
      title: '售后',
      description: '',
      flow: {},
      nodeLabels: {},
      actions: [],
      fields: keys.map((id) => ({ id, label: id, kind: 'TEXT', required: false, choices: [], hint: '' })),
    },
    items: Object.entries(rows).map(([id, values]) => ({
      id,
      title: id,
      values,
      metadata: {},
      indicator: '',
      subtitle: '',
      status: '',
    })),
  }
}
const updated = page({ A: { reason: '退换申请', note: '已收到照片' }, B: { reason: '商品破损' } })
const draft = amend(new Map(), 'A', 'note', '请补发照片', '已核实')

test('only a declared target is fixed. A mismatched target never supplies values', () => {
  const view = page({ A: { order: 'A', note: 'A' } }, ['order', 'note'])
  const edited = amend(amend(new Map(), 'A', 'order', 'A', 'B'), 'A', 'note', 'A', 'B')
  assert.equal(panelDraft(edited, view, 'A').values.order, 'B')
  view.spec.recordField = 'order'
  const result = panelDraft(edited, view, 'A')
  assert.equal(result.values.order, 'A')
  assert.equal(result.values.note, 'B')
  assert.equal(reconcile(edited, view).get('A')?.has('order'), false)
  view.items[0].values.order = 'B'
  assert(panelDraft(edited, view, 'A').missing)
  assert.equal(panelDraft(edited, view, 'A').values.note, '')
})
test('a different order of fields is not a change to the saved data', () => {
  const row = updated.items[0]
  assert.equal(
    recordChanged(row, { ...row, values: { note: row.values.note, reason: row.values.reason } }),
    false,
  )
  assert(recordChanged(row, { ...row, metadata: { quantity: '42' } }))
  assert(recordChanged(row, { ...row, values: { ...row.values, note: '修订后的反馈' } }))
  assert(recordChanged(row, { ...row, status: '已处理' }))
})

test('refresh updates untouched fields and keeps edits on their own record', () => {
  const patches = amend(draft, 'B', 'reason', '商品破损', '缺少配件')
  const a = panelDraft(patches, updated, 'A')
  assert.equal(a.values.reason, '退换申请')
  assert.equal(a.values.note, '已核实')
  assert.deepEqual([...a.conflicts], ['note'])
  const b = panelDraft(patches, updated, 'B')
  assert.equal(b.values.reason, '缺少配件')
  assert.equal(b.values.note, '')
  assert.equal(b.conflicts.size, 0)
})
test('editing a conflict cannot silently erase its baseline. Both explicit choices survive a refresh', () => {
  const typed = amend(draft, 'A', 'note', '已收到照片', '新增备注')
  assert(panelDraft(typed, updated, 'A').conflicts.has('note'))
  const local = amend(typed, 'A', 'note', '已收到照片', '新增备注', true)
  assert.equal(panelDraft(reconcile(local, updated), updated, 'A').conflicts.size, 0)
  const changed = page({ A: { note: '跟进中' } })
  assert(panelDraft(local, changed, 'A').conflicts.has('note'))
  const remote = amend(typed, 'A', 'note', '已收到照片', '已收到照片')
  assert.equal(remote.size, 0)
  assert.equal(panelDraft(remote, changed, 'A').values.note, '跟进中')
})
test('convergence, removed columns and missing records retire patches even when viewing a different ticket', () => {
  for (const fresh of [
    page({ A: { note: '已核实' } }),
    page({ A: {} }, ['reason']),
    page({ B: {} }),
    page({}),
  ]) {
    const clean = reconcile(draft, fresh)
    assert.equal(clean.size, 0)
    assert.equal(panelDraft(clean, updated, 'A').values.note, '已收到照片')
  }
  const missing = panelDraft(draft, page({ B: {} }), 'A')
  assert(missing.missing)
  assert.equal(missing.values.note, '')
})
test('clearing a value is an edit. Standalone forms never seed the next record', () => {
  const blank = amend(new Map(), 'A', 'note', '已收到照片', '')
  assert.equal(panelDraft(blank, updated, 'A').values.note, '')
  const form: Drafts = amend(new Map(), '', 'note', '', '未提交的表单')
  const empty = page({})
  assert.equal(panelDraft(reconcile(form, empty), empty, '').values.note, '未提交的表单')
  assert.equal(reconcile(form, updated).size, 0)
})
