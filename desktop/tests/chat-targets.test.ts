import assert from 'node:assert/strict'
import test from 'node:test'
import { chatTargets } from '../src/chat-targets.ts'

const worker = (name: string, kind = 'agent') => ({ name, kind, tools: [], graph: {} })
const main = worker('assistant')
const team = worker('care', 'team')
const specialist = worker('facts')

test('personal chat never inherits a team or task specialist from a draft or session', () => {
  for (const other of [team, specialist, worker('researcher'), worker('writer')]) {
    assert.deepEqual(chatTargets([other, main], true, other.name, other.name), {
      choices: [main],
      selected: main.name,
    })
  }
  assert.equal(chatTargets([specialist, team, worker('assistant', 'team')], true).selected, '')
})
test('registered workspaces offer their own agents and teams, preserving valid selections', () => {
  const choices = [specialist, team, main]
  assert.deepEqual(chatTargets(choices, false), { choices, selected: main.name })
  assert.equal(chatTargets(choices, false, 'care', 'facts').selected, 'care')
  assert.equal(chatTargets(choices, false, 'unknown', 'facts').selected, 'facts')
  assert.equal(chatTargets([specialist], false).selected, specialist.name)
  assert.equal(chatTargets([], false).selected, '')
})
