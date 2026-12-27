import test from 'node:test'
import assert from 'node:assert/strict'
import { changeAgent, exampleTeam, collaborationSample } from '../src/plan-roles.ts'

const step = {
  id: 'T-03',
  spec: {
    agent: 'facts',
    prompt: 'Initial prompt',
    model: 'A',
    title: 'Review',
    tools: ['read', 'open_skill', 'private', 'write'],
    skills: ['review', 'audit', 'legacy'],
    deps: ['T-01', 'T-02'],
    recipients: ['T-01', 'T-02'],
    reviewer: 'me',
  },
  skillVersions: { review: 'v1', audit: 'v3', legacy: 'v1' },
}
const library = {
  roles: [
    { id: 'facts', models: ['A'], prompt: 'Initial prompt' },
    {
      id: 'policy',
      models: ['B', 'A'],
      prompt: 'New prompt',
      tools: ['read', 'open_skill', 'write', 'extra'],
      skills: ['review', 'audit', 'legacy', 'extra'],
    },
    { id: 'reply', models: [], tools: [], skills: [], prompt: 'Unavailable' },
  ],
  tools: ['read', 'open_skill', 'private', 'write', 'extra'].map((id) => ({
    id,
    risk: id === 'write' ? 'WRITE' : 'READ',
  })),
  skills: [
    { id: 'review', requires: ['read'], version: 'v1' },
    { id: 'audit', requires: ['private'], version: 'v3' },
    { id: 'legacy', requires: ['read'], version: 'v2' },
    { id: 'extra', requires: [], version: 'v1' },
  ],
}
test('reassigning a preview uses the new model and only original, authorized, versioned capabilities', () => {
  const updated = changeAgent(step, library, 'policy')
  assert.equal(updated.spec.agent, 'policy')
  assert.equal(updated.spec.model, 'B')
  assert.equal(updated.spec.prompt, 'New prompt')
  assert.deepEqual(updated.spec.tools, ['read', 'open_skill'])
  assert.deepEqual(updated.spec.skills, ['review'])
  assert.deepEqual(updated.skillVersions, { review: 'v1' })
  assert.deepEqual(updated.spec.deps, step.spec.deps)
  assert.deepEqual(updated.spec.recipients, step.spec.recipients)
  assert.equal(updated.spec.reviewer, 'me')
  assert.equal(step.spec.agent, 'facts')
  const custom = { ...step, spec: { ...step.spec, prompt: 'custom', tools: ['open_skill'] } }
  assert.equal(changeAgent(custom, library, 'policy').spec.prompt, 'custom')
  assert.deepEqual(changeAgent(custom, library, 'policy').spec.tools, [])
  for (const key of ['missing', 'reply', 'facts']) assert.equal(changeAgent(step, library, key), step)
})
test('the customer exercise never replaces an edited goal or selects an unavailable role', () => {
  for (const goal of [collaborationSample, collaborationSample + ' Additional requirements']) {
    const plan = { goal, steps: [step, step, step] }
    assert.equal(exampleTeam(plan, library), plan)
  }
  const plan = { goal: 'analyze our meeting', steps: [step, step, step] }
  assert.equal(
    exampleTeam(plan, { ...library, roles: library.roles.map((role) => ({ ...role, models: ['A'] })) }),
    plan,
  )
})
