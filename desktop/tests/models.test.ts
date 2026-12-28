import assert from 'node:assert/strict'
import test from 'node:test'
import { route } from '../host/transport.ts'
import {
  emptyBook,
  endpointFor,
  modelsEndpoint,
  newEntry,
  normalizeBook,
  normalizeEntry,
  providers,
} from '../shared/models.ts'

test('model endpoints expand common bases while keeping explicitly chosen paths', () => {
  assert.equal(endpointFor('openai', 'https://api.openai.com/v1/'), providers.openai.endpoint)
  assert.equal(endpointFor('deepseek', 'https://api.deepseek.com'), providers.deepseek.endpoint)
  assert.equal(endpointFor('anthropic', 'https://api.anthropic.com'), providers.anthropic.endpoint)
  assert.equal(
    endpointFor('compatible', 'http://127.0.0.1:9000/teams/v1'),
    'http://127.0.0.1:9000/teams/v1/chat/completions',
  )
  assert.equal(endpointFor('compatible', 'https://example.com/chat/api'), 'https://example.com/chat/api')
  assert.equal(modelsEndpoint('deepseek', providers.deepseek.endpoint), 'https://api.deepseek.com/models')
  assert.equal(
    modelsEndpoint('anthropic', providers.anthropic.endpoint),
    'https://api.anthropic.com/v1/models',
  )
  for (const address of [
    'http://api.example.com',
    'https://foo:bar@api.example.com',
    'https://api.example.com/v1?key=token',
    'file:///tmp/a',
    'https://example.com/#secret',
  ]) {
    assert.throws(() => endpointFor('compatible', address))
  }
})
test('environment credentials are restricted to the corresponding provider and endpoint', () => {
  const model = { ...newEntry('deepseek', 'm_provider'), model: 'example', auth: 'env' as const }
  assert.equal(normalizeEntry(model).auth, 'env')
  assert.throws(() => normalizeEntry({ ...model, endpoint: 'https://another.example/v1' }))
  assert.throws(() => normalizeEntry({ ...model, provider: 'compatible' }))
  assert.throws(() => normalizeEntry({ ...model, id: '__proto__' }))
  assert.throws(() => normalizeEntry({ ...model, auth: 'key', apiKey: 'line\nbreak' }))
  const none = normalizeEntry({ ...model, auth: 'none', apiKey: 'unused' })
  assert(!('apiKey' in none))
})
test('old customer settings can no longer provision synthetic roles or panels', () => {
  const current = normalizeBook(emptyBook())
  const legacy = { ...current, customerExample: true, bindings: { ...current.bindings, facts: 'retired' } }
  assert.deepEqual(normalizeBook(legacy), current)
})

test('personal model book validates role references, uniqueness and generation settings', () => {
  const model = {
    ...newEntry('deepseek', 'm_one'),
    model: 'one',
    temperature: 0,
    maxTokens: 128,
    thinking: true,
  }
  const book = { ...emptyBook(), defaultId: model.id, entries: [model], bindings: { assistant: model.id } }
  const checked = normalizeBook(book)
  assert.equal(checked.entries[0].temperature, 0)
  assert.equal(checked.entries[0].thinking, true)
  assert.equal(checked.entries[0].maxTokens, 128)
  assert.throws(() => normalizeBook({ ...book, bindings: { assistant: 'ghost' } }))
  assert.throws(() => normalizeBook({ ...book, entries: [model, { ...model, id: 'm_two' }] }))
  assert.throws(() => normalizeBook({ ...book, defaultId: 'm_missing' }))
  for (const part of [
    { maxTokens: 0 },
    { maxTokens: 1.5 },
    { temperature: 2.5 },
    { temperature: Number.NaN },
    { temperature: -1 },
  ])
    assert.throws(() => normalizeEntry({ ...model, ...part }))
  assert.throws(() => normalizeEntry({ ...model, provider: 'compatible' }))
  assert.throws(() =>
    normalizeEntry({ ...model, provider: 'anthropic', thinking: undefined, temperature: 1.2 }),
  )
})
test('chat transport forwards only the authorized model identifier, never configuration or secrets', () => {
  const task = { worker: 'assistant', task: 'test', model: 'm_one', session: 's1' }
  assert.deepEqual(route('start', { ...task, autoTeam: true }), ['/runs', { ...task, autoTeam: true }])
  assert.deepEqual(route('start', { ...task, autoTeam: false }), ['/runs', task])
  assert.throws(() => route('start', { ...task, autoTeam: 'yes' }))
  assert.deepEqual(
    route('start', { ...task, key: 'ignored', endpoint: 'https://example.com', provider: 'compatible' }),
    ['/runs', task],
  )
  assert.throws(() => route('start', { ...task, model: '../wrong' }))
})
