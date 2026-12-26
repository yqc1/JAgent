import test from 'node:test'
import assert from 'node:assert/strict'
import {
  canAttach,
  canTalk,
  draftKey,
  interpolate,
  newAssignment,
  requires,
  safeTemplate,
  switchRole,
  wouldCycle,
  type Editor,
} from '../src/model.ts'
import { identifier, route } from '../host/transport.ts'
import type { Board, Library, Role, Task } from '../shared/contracts.ts'

const iris: Role = {
  id: 'iris',
  label: 'Iris',
  avatar: 'iris',
  specialty: 'review',
  models: ['local'],
  tools: ['calc', 'note', 'write'],
  skills: ['check', 'draft'],
  defaultTools: ['calc'],
  defaultSkills: ['check'],
  prompt: 'Check {{goal}}',
}
const flux: Role = {
  ...iris,
  id: 'flux',
  label: 'Flux',
  avatar: 'flux',
  prompt: 'Report {{goal}}',
  tools: ['note'],
  skills: ['draft'],
  defaultTools: ['note'],
  defaultSkills: ['draft'],
}
const library: Library = {
  roles: [iris, flux],
  contexts: {},
  tools: [
    { id: 'calc', label: 'calc', risk: 'READ', description: '' },
    { id: 'note', label: 'note', risk: 'DRAFT', description: '' },
    { id: 'write', label: 'write', risk: 'WRITE', description: '' },
  ],
  skills: [
    { id: 'check', label: 'review', version: '1', requires: ['calc'], description: '' },
    { id: 'draft', label: 'draft', version: '2', requires: ['note'], description: '' },
  ],
}
const spec = {
  ...newAssignment(iris, library),
  title: 'title',
  goal: 'objective',
  tools: ['calc', 'write'],
  deps: ['T-02'],
  context: ['document'],
}
const first = { id: 'T-01', revision: 1, spec, output: 'F-1' } as Task
const second = {
  id: 'T-02',
  revision: 2,
  spec: { ...spec, deps: [], channel: 'limited', recipients: ['T-01'] },
} as unknown as Task
const b = {
  id: 'work',
  tasks: [first, second],
  files: [{ id: 'F-1', by: { id: 'T-01', agent: 'iris', revision: 1 } }],
} as Board

test('same role is a no-op, returning restores edits, never sensitive acknowledgement', () => {
  const state: Editor = { spec: { ...spec, prompt: 'iris edited' }, memory: {}, confirmed: true }
  assert.equal(switchRole(state, iris), state)
  const next = switchRole(state, flux)
  assert.deepEqual(next.spec.tools, ['note'])
  assert.equal(next.spec.goal, 'objective')
  assert.equal(next.confirmed, false)
  const restored = switchRole({ ...next, spec: { ...next.spec, prompt: 'flux edited' } }, iris)
  assert.deepEqual(restored.spec, state.spec)
  assert.equal(restored.confirmed, false)
  assert.equal(switchRole(restored, flux).spec.prompt, 'flux edited')
  assert.deepEqual(switchRole(next, { ...iris, tools: ['calc'] }).spec.tools, ['calc'])
})

test('draft context pins workspace, board, recipient revision and quoted message', () => {
  const key = draftKey('store', b, { to: 'T-02' })
  assert.equal(key, draftKey('store', b, { to: 'T-02' }))
  const keys = [
    key,
    draftKey('store', b, { to: 'T-01' }),
    draftKey('store', b, { to: 'T-02', quote: 'M-1' }),
    draftKey('store', b, { to: 'T-02', quote: 'M-2' }),
    draftKey('store', { ...b, id: 'other' }, { to: 'T-02' }),
    draftKey('config', b, { to: 'T-02' }),
    draftKey('store', { ...b, tasks: [first, { ...second, revision: 3 }] }, { to: 'T-02' }),
  ]
  assert.equal(new Set(keys).size, keys.length)
})

test('template strips sensitive tools, files, peers and dependencies', () => {
  assert.deepEqual(safeTemplate(spec, library), {
    ...spec,
    tools: ['calc'],
    context: [],
    deps: [],
    channel: 'lead',
    recipients: [],
    reviewer: 'me',
  })
  assert.deepEqual(requires({ ...spec, tools: [] }, library), ['calc'])
})

test('only allowlisted variables are interpolated, once', () => {
  assert.deepEqual(
    interpolate(
      { ...spec, prompt: '{{ warehouse }}: {{goal}}', goal: '{{sku}}' },
      { warehouse: '华东仓', sku: 'A' },
    ),
    { preview: '华东仓: {{sku}}', missing: [] },
  )
  assert.deepEqual(interpolate({ ...spec, prompt: '{{secret}}' }, {}).missing, ['secret'])
  assert.ok(interpolate({ ...spec, prompt: '{{ a.b }}' }, {}).missing.length)
})

test('both peers must grant access and superseded attachments cannot travel', () => {
  assert.equal(canTalk(first, second), true)
  assert.equal(canAttach(b, 'F-1', 'T-02'), true)
  const locked = { ...second, spec: { ...second.spec, channel: 'lead' as const, recipients: [] } }
  assert.equal(canTalk(first, locked), false)
  assert.equal(canAttach({ ...b, tasks: [first, locked] }, 'F-1', 'T-02'), false)
  assert.equal(canAttach({ ...b, tasks: [{ ...first, revision: 2 }, second] }, 'F-1', 'atlas'), false)
  assert.equal(wouldCycle(b, 'T-02', 'T-01'), true)
  assert.equal(wouldCycle(b, 'T-01', 'T-02'), false)
})

test('IPC route construction rejects paths, arbitrary methods and extra authorization fields', () => {
  for (const id of ['a/../b', '?secret', 'a%2fb', 'x#', '', null, {}, 'x'.repeat(65)])
    assert.throws(() => identifier(id))
  assert.throws(() => route('http://remote.example' as 'runs', {}))
  assert.deepEqual(route('approve', { id: 'a', approval: 'b', allow: false, token: 'extra' }), [
    '/runs/a/approvals/b',
    { allow: false },
  ])
  assert.deepEqual(route('board', { id: 'safe_1', url: 'http://example.invalid' }), ['/boards/safe_1'])
})
