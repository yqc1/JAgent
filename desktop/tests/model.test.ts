import test from 'node:test'
import assert from 'node:assert/strict'
import { audienceChanges, broadcastAudience, draftAudience } from '../../sdk/shared/broadcast.ts'
import {
  activeLink,
  archivedDrafts,
  assigned,
  assignmentPosts,
  canAttach,
  canTalk,
  current,
  destinationFor,
  draftKey,
  expiredDestination,
  interpolate,
  newAssignment,
  requires,
  safeTemplate,
  switchRole,
  wouldCycle,
  type Editor,
} from '../src/model.ts'
import { identifier, route } from '../host/transport.ts'
import type { Board, Library, Post, Role, Task } from '../shared/contracts.ts'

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

test('a destination stays pinned through a reassignment and old drafts stay within their board and workspace', () => {
  const destination = destinationFor(b, 'T-02')
  const key = draftKey('store', b, destination)
  const entry = { destination, draft: { text: 'inventory only', kind: 'message' as const } }
  const drafts = { [key]: entry }
  assert.deepEqual(archivedDrafts('store', b, drafts), [])
  for (const changed of [
    { ...second, revision: 3 },
    { ...second, spec: { ...second.spec, agent: 'flux' } },
  ]) {
    const next = { ...b, tasks: [first, changed] }
    assert.equal(draftKey('store', next, destination), key)
    assert.notEqual(draftKey('store', next, destinationFor(next, 'T-02')), key)
    assert.equal(assigned(next, destination.recipient!), false)
    assert.ok(expiredDestination(next, destination))
    assert.deepEqual(archivedDrafts('store', next, drafts), [[key, entry]])
    assert.deepEqual(archivedDrafts('other', next, drafts), [])
    assert.deepEqual(archivedDrafts('store', { ...next, id: 'other' }, drafts), [])
  }
})

test('a replaced question stays readable without authorizing a reply to the next one', () => {
  const question = {
    id: 'M-1',
    kind: 'question',
    from: { id: 'T-01', agent: 'iris', revision: 1 },
    to: 'me',
  } as Post
  const start = {
    ...b,
    data: {},
    messages: [question],
    tasks: [{ ...first, status: 'waiting', pendingQuestion: { id: 'M-1' } } as Task],
  }
  const reply = destinationFor(start, 'T-01', question.id)
  assert.equal(expiredDestination(start, reply), '')
  assert.ok(expiredDestination(start, { ...reply, to: 'T-02' }))
  assert.ok(expiredDestination({ ...start, messages: [] }, reply))
  const next = { ...start, tasks: [{ ...start.tasks[0], pendingQuestion: { id: 'M-2' } } as Task] }
  assert.ok(expiredDestination(next, reply))
  assert.equal(expiredDestination(next, destinationFor(next, 'T-01')), '')
})

test('file ownership and graph endpoints are checked on different timelines', () => {
  const message = {
    id: 'M-1',
    from: b.files[0].by,
    to: 'T-02',
    kind: 'delivery',
    file: 'F-1',
    audience: [{ id: 'T-02', agent: 'iris', revision: 2 }],
  } as Post
  const board = { ...b, messages: [message] }
  assert.ok(current(board, message))
  assert.ok(activeLink(board, message))
  const newer = { ...board, tasks: [first, { ...second, revision: 3 }] }
  assert.equal(activeLink(newer, message), false)
  assert.equal(assignmentPosts(newer, 'T-02').length, 0)
  assert.equal(assignmentPosts(newer, 'T-01').length, 1)
  const replaced = { ...board, tasks: [{ ...first, output: 'F-2' }, second] }
  assert.equal(current(replaced, message), false)
  assert.ok(activeLink(replaced, message))
  const mismatched = {
    ...board,
    files: [{ ...board.files[0], by: { ...board.files[0].by, agent: 'other' } }],
  }
  assert.equal(canAttach(mismatched, 'F-1', 'T-01'), false)
  assert.equal(current(mismatched, message), false)
})

test('a quoted reply requires an intact chain in the original author’s current mailbox', () => {
  const a = b.files[0].by,
    z = { id: 'T-02', agent: 'iris', revision: 2 }
  const root = { id: 'M-1', from: a, to: z.id, audience: [z], kind: 'delivery', file: 'F-1' } as Post
  const response = { id: 'M-2', from: z, to: a.id, audience: [a], kind: 'reply', quote: root.id } as Post
  const follow = { id: 'M-3', from: a, to: z.id, audience: [z], kind: 'reply', quote: response.id } as Post
  const start = { ...b, data: {}, messages: [root, response, follow] }
  const quoted = destinationFor(start, a.id, follow.id)
  assert.ok(current(start, follow))
  assert.ok(current(start, response))
  assert.equal(expiredDestination(start, quoted), '')
  const after = { ...start, tasks: [{ ...first, output: 'F-2' }, second] }
  assert.ok(expiredDestination(after, quoted))
  assert.equal(current(after, response), false)
  assert.equal(current({ ...start, messages: [response, follow] }, follow), false)
  const closed = {
    ...start,
    messages: [{ ...root, kind: 'question' as const, file: null }, response, follow],
  }
  assert.equal(current(closed, response), false)
  assert.ok(current(closed, follow), 'a worker can refer to their own answered question')
})

test('owner broadcasts compare actual assignments and keep original recipients through edits', () => {
  const initial = broadcastAudience(b)
  assert.deepEqual(
    initial.map((a) => a.id),
    ['atlas', 'T-01'],
  )
  const open = { ...second, spec: { ...second.spec, channel: 'team' as const } }
  const larger = broadcastAudience({ ...b, tasks: [open, first] })
  assert.deepEqual(
    audienceChanges(initial, larger).added.map((a) => a.id),
    ['T-02'],
  )
  assert.deepEqual(
    audienceChanges(larger, initial).removed.map((a) => a.id),
    ['T-02'],
  )
  assert.equal(audienceChanges(initial, initial.toReversed()).changed, false)
  assert.equal(
    audienceChanges(initial, broadcastAudience({ ...b, tasks: [{ ...first, status: 'paused' }, second] }))
      .changed,
    false,
  )
  assert.ok(
    audienceChanges(initial, broadcastAudience({ ...b, tasks: [{ ...first, revision: 2 }, second] })).changed,
  )
  assert.ok(
    audienceChanges(
      initial,
      broadcastAudience({ ...b, tasks: [{ ...first, spec: { ...first.spec, agent: 'flux' } }, second] }),
    ).changed,
  )
  assert.equal(draftAudience({ text: '', file: 'F-1' }, undefined, initial), initial)
  assert.equal(draftAudience({ text: 'revised' }, initial, larger), initial)
  assert.equal(draftAudience({ text: '' }, initial, larger), initial)
  assert.equal(draftAudience({ text: '' }, undefined, larger), undefined)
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
