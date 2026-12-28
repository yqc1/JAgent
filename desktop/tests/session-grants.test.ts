import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SessionGrants } from '../host/session-grants.ts'
import type { WorkspaceInfo } from '../shared/local.ts'
import { route } from '../../sdk/shared/routes.ts'
const folder: WorkspaceInfo = {
  name: 'work',
  path: '/work',
  write: true,
  repository: false,
  git: true,
  shells: ['powershell'],
}
const yes = async () => true
const no = async () => false
test('full access is bound to the confirmed conversation and connection, never the client payload', async () => {
  const grant = new SessionGrants(folder)
  assert.equal(grant.get('chat'), 'ask')
  assert.throws(() => grant.forRun('chat', 'full'))
  assert.equal(await grant.change('chat', 'full', no), 'ask')
  assert.equal(await grant.change('chat', 'full', yes), 'full')
  assert.throws(() => grant.forRun('chat', undefined))
  assert.equal(grant.forRun('chat', 'full'), 'full')
  assert.equal(grant.forRun('fork-1', undefined), 'ask')
  assert.equal(grant.forRun('chat2', 'ask'), 'ask')
  assert.equal(new SessionGrants(folder).get('chat'), 'ask')
  grant.reset()
  assert.equal(grant.get('chat'), 'ask')
  assert.throws(() => grant.forRun('chat', 'full'))
  const base = { session: 'chat', worker: 'assistant', task: 'hi', autoTeam: true }
  const forged = {
    ...base,
    webEmployees: [{ id: '0', url: 'invalid' }],
    displayedAccess: 'full',
    desktopAccess: 'full',
  }
  assert.deepEqual(route('start', forged), route('start', base))
})
test('a pending prompt suspends sending and cannot outlive the workspace', async () => {
  const grant = new SessionGrants(folder)
  let release!: (value: boolean) => void
  const first = grant.change(
    'chat',
    'full',
    () =>
      new Promise((resolve) => {
        release = resolve
      }),
  )
  assert.throws(() => grant.forRun('chat', 'ask'))
  await assert.rejects(grant.change('chat', 'workspace', yes))
  grant.reset()
  release(true)
  await assert.rejects(first)
  assert.equal(grant.get('chat'), 'ask')
})
test('revocation is immediate and elevation never overrides directory restrictions', async () => {
  const grant = new SessionGrants(folder)
  await grant.change('chat', 'full', yes)
  assert.equal(
    await grant.change('chat', 'read', async () => {
      throw Error('must not require approval')
    }),
    'read',
  )
  assert.equal(await grant.change('chat', 'ask', no), 'read')
  assert.equal(await grant.change('chat', 'ask', yes), 'ask')
  await assert.rejects(grant.change('chat', 'all' as 'read', yes))
  assert.throws(() => grant.get('bad/../chat'))
  for (const level of ['full', 'workspace'] as const)
    await assert.rejects(new SessionGrants({ ...folder, write: false }).change('x', level, yes))
  await assert.rejects(new SessionGrants({ ...folder, shells: [] }).change('x', 'full', yes))
})
