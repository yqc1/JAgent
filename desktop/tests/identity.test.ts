import assert from 'node:assert/strict'
import test from 'node:test'
import { GitHubIdentity, cliEnvironment } from '../host/identity.ts'
import type { IdentityAction } from '../shared/identity.ts'

const id = 'ExampleLoginClient01'
const ticket = {
  device_code: 'private-device-code',
  user_code: 'WXYZ-1234',
  verification_uri: 'https://github.com/login/device',
  interval: 5,
  expires_in: 900,
}
const success = {
  access_token: 'test-access',
  refresh_token: 'test-refresh',
  scope: '',
  token_type: 'bearer',
}
function mock(...responses: object[]) {
  const requests: { url: string; init?: RequestInit }[] = []
  let time = 1000
  const transport: typeof fetch = async (input, init) => {
    requests.push({ url: String(input), init })
    return Response.json(responses.shift())
  }
  const client = new GitHubIdentity(id, 'fixture', transport, undefined, () => time)
  return {
    client,
    requests,
    advance: (n: number) => {
      time += n
    },
  }
}
test('GitHub identity requests no scopes, waits for the server, and returns only display fields', async () => {
  const { client, requests, advance } = mock(
    ticket,
    { error: 'authorization_pending' },
    { error: 'slow_down', interval: 12 },
    success,
    { id: 7, login: 'demo', email: 'redacted' },
  )
  assert.equal(requests.length, 0)
  const state = await client.run('device')
  assert.deepEqual(state.pending, { userCode: 'WXYZ-1234', expiresAt: 901000, nextPoll: 6000 })
  assert.equal(requests[0].url, 'https://github.com/login/device/code')
  assert.equal(String(requests[0].init?.body), 'client_id=' + id + '&scope=')
  let page = ''
  await client.run('open', async (url) => {
    page = url
  })
  assert.equal(page, ticket.verification_uri)
  await client.run('poll')
  assert.equal(requests.length, 1)
  advance(5000)
  await client.run('poll')
  advance(5000)
  assert.equal((await client.run('poll')).pending?.nextPoll, 23000)
  advance(11999)
  await client.run('poll')
  assert.equal(requests.length, 3)
  advance(1)
  const result = await client.run('poll')
  assert.equal(requests.length, 5)
  assert.equal(requests[4].url, 'https://api.github.com/user')
  assert.equal(new Headers(requests[4].init?.headers).get('authorization'), 'Bearer test-access')
  for (const r of requests) {
    assert.equal(r.init?.redirect, 'error')
    assert.equal(r.init?.credentials, 'omit')
    assert.doesNotMatch(String(r.init?.body), /client_secret/)
  }
  assert.deepEqual(result, { cli: true, device: true, account: { login: 'demo', id: 7, via: 'device' } })
  assert.deepEqual(await client.run('disconnect'), { cli: true, device: true })
})
test('Expired, over-scoped, denied and redirected device requests cannot establish identity', async () => {
  for (const bad of [
    { error: 'access_denied' },
    { error: 'expired_token' },
    { ...success, scope: 'repo' },
    { token_type: 'other', access_token: 'invalid' },
  ]) {
    const { client, requests, advance } = mock(ticket, bad)
    await client.run('device')
    advance(5000)
    await assert.rejects(client.run('poll'))
    assert.equal(requests.length, 2)
    assert.equal(client.current().pending, undefined)
    assert.equal(client.current().account, undefined)
  }
  const { client, requests, advance } = mock(ticket)
  await client.run('device')
  advance(900000)
  await assert.rejects(client.run('poll'), /过期/)
  assert.equal(requests.length, 1)
  await assert.rejects(mock({ ...ticket, verification_uri: 'https://other.invalid/' }).client.run('device'))
  await assert.rejects(client.run('something' as IdentityAction))
  await assert.rejects(new GitHubIdentity('').run('device'))
})
test('CLI has a restricted environment, no inherited tokens and no payload on IPC', async () => {
  const env = cliEnvironment({
    GH_TOKEN: 'token',
    GITHUB_TOKEN: 'token',
    DEEPSEEK_API_KEY: 'key',
    GH_HOST: 'elsewhere',
    GH_CONFIG_DIR: 'other',
    GH_DEBUG: 'api',
    NODE_OPTIONS: 'flags',
    HOME: 'home',
  })
  assert.equal(env.HOME, 'home')
  assert.equal(env.GH_HOST, 'github.com')
  for (const k of [
    'GITHUB_TOKEN',
    'GH_TOKEN',
    'DEEPSEEK_API_KEY',
    'GH_CONFIG_DIR',
    'GH_DEBUG',
    'NODE_OPTIONS',
  ])
    assert.equal(env[k], undefined)
  const account = new GitHubIdentity('', 'fixture', fetch, async () => ({
    login: 'demo',
    id: 78,
    other: 'secret',
  }))
  assert.deepEqual(await account.run('cli'), {
    cli: true,
    device: false,
    account: { login: 'demo', id: 78, via: 'cli' },
  })
  assert.equal((await account.run('disconnect')).account, undefined)
  const forged = new GitHubIdentity('', 'fixture', fetch, async () => ({ login: 'demo\nother', id: 1 }))
  await assert.rejects(forged.run('cli'))
})
test('Cancel wins over a late CLI response and over a pending device code', async () => {
  let release!: (who: object) => void
  const c = new GitHubIdentity(
    '',
    'fixture',
    fetch,
    () =>
      new Promise((resolve) => {
        release = resolve
      }),
  )
  const login = c.run('cli')
  await c.run('cancel')
  release({ id: 7, login: 'old' })
  assert.equal((await login).account, undefined)
  const { client, requests } = mock(ticket)
  await client.run('device')
  await client.run('cancel')
  await assert.rejects(client.run('poll'))
  assert.equal(requests.length, 1)
})
