import assert from 'node:assert/strict'
import test from 'node:test'
import { checkProfile, keyed } from '../shared/access.ts'
import { emptyBook, newEntry, type ModelBook, type ModelEntry } from '../shared/models.ts'

const entry: ModelEntry = {
  ...newEntry('deepseek', 'm_first'),
  model: 'demo-model',
  name: 'First',
  hasKey: true,
}
function book(item: ModelEntry = entry): ModelBook {
  return { ...emptyBook(), entries: [item], defaultId: item.id }
}
test('only a keyed default may unlock a profile, regardless of renderer hasKey flags', () => {
  const empty = emptyBook()
  assert.throws(() => checkProfile(empty, empty, true), /服务商/)
  for (const auth of ['none', 'env', 'key'] as const)
    assert.throws(() => checkProfile(book({ ...entry, auth }), empty, true), /API Key/)
  const local = {
    ...newEntry('llama', 'local'),
    server: 'llama-server',
    weights: 'example.gguf',
    model: 'local',
  }
  assert.throws(() => checkProfile(book(local), empty, true), /API Key/)
  assert.throws(() => checkProfile(book({ ...entry, apiKey: '   ' }), empty, true), /密钥/)
  const withKey = { ...entry, apiKey: 'unit-value' }
  assert.equal(checkProfile(book(withKey), empty, true).verify, true)
  assert.equal(checkProfile(book(), book(), true).verify, true)
  assert.equal(checkProfile(book(withKey), book(), false).verify, true)
})
test('provider and endpoint changes require a new key, including for the model catalog', () => {
  const compatible = {
    ...entry,
    provider: 'compatible' as const,
    endpoint: 'https://gateway.example/v1/chat/completions',
  }
  assert.throws(() => keyed({ ...entry, endpoint: compatible.endpoint }, true), /官方地址/)
  assert.throws(() => checkProfile(book(compatible), book(), false), /API Key/)
  assert.throws(
    () => checkProfile(book({ ...compatible, endpoint: 'https://another.example' }), book(compatible), false),
    /API Key/,
  )
  assert.throws(() => keyed({ ...compatible, endpoint: 'http://gateway.example/v1' }), /HTTPS/)
  assert.throws(() => keyed({ ...compatible, apiKey: 'test-key', model: 'test-key' }), /仅在/)
  assert.equal(checkProfile(book({ ...compatible, apiKey: 'test-value' }), book(), false).verify, true)
  assert.equal(keyed({ ...compatible, model: '' }, true).model, '')
})
test('metadata and agent routing edits do not run a paid probe', () => {
  const updated = {
    ...book({ ...entry, name: 'New title' }),
    autoStart: false,
    bindings: { assistant: entry.id },
  }
  assert.equal(checkProfile(updated, book(), false).verify, false)
  assert.equal(checkProfile(book({ ...entry, model: 'different' }), book(), false).verify, true)
  assert.equal(checkProfile(book({ ...entry, stream: false }), book(), false).verify, true)
  assert.throws(() => checkProfile({ ...book(), revision: 1 }, book(), false), /配置已经变化/)
})
test('onboarding preserves existing extra models but cannot introduce additional destinations', () => {
  const extra = { ...entry, id: 'm_two', name: 'Other' }
  const previous = { ...book(), entries: [entry, extra] }
  assert.equal(checkProfile(previous, previous, true).verify, true)
  const modified = { ...previous, entries: [entry, { ...extra, apiKey: 'temporary' }] }
  assert.throws(() => checkProfile(modified, book(), true), /其他模型/)
  assert.throws(() => checkProfile(modified, previous, true), /其他模型/)
  assert.throws(
    () => checkProfile({ ...previous, entries: [entry, { ...extra, auth: 'none' }] }, previous, false),
    /API Key/,
  )
})
