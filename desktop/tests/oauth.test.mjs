import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { GitHubIdentity } from '../host/identity.ts'
import { exchangeEndpoint } from '../host/web-oauth.ts'
import { browserArguments } from '../host/cli-login.ts'
import { createExchange } from '../../examples/github-oauth/server.mjs'
const clientId = 'TestPublicClient01'
const response = {
  access_token: 'single-use-fixture',
  refresh_token: 'private-refresh',
  scope: '',
  token_type: 'bearer',
}
const account = { login: 'test-account', id: 43 }
const target = 'https://login.example/github/oauth/exchange'
const app = (exchange = target, transport = fetch) =>
  new GitHubIdentity(clientId, 'test', transport, undefined, Date.now, { exchange })
async function authorize(client) {
  let capture
  const opened = new Promise((resolve) => {
    capture = resolve
  })
  const result = await client.run('web', async (url) => capture(new URL(url)))
  assert(result.pending)
  assert.equal(result.pending.userCode, undefined)
  const url = await opened
  const callback = new URL(url.searchParams.get('redirect_uri'))
  callback.searchParams.set('state', url.searchParams.get('state'))
  return { callback, url }
}
test('the GitHub CLI browser flow explicitly leaves the system clipboard alone', () => {
  assert.deepEqual(browserArguments, [
    'auth',
    'login',
    '--hostname',
    'github.com',
    '--web',
    '--clipboard=false',
    '--skip-ssh-key',
  ])
})

test('browser OAuth uses state, PKCE and an ephemeral loopback port, and completes through the real exchange service', async () => {
  let exchanged = 0,
    identities = 0,
    fields
  const broker = createExchange({
    clientId,
    secret: 'broker-only',
    transport: async (url, init) => {
      assert.equal(url, 'https://github.com/login/oauth/access_token')
      assert.equal(init.redirect, 'error')
      fields = init.body
      exchanged++
      return Response.json(response)
    },
  })
  await new Promise((resolve) => broker.listen(0, '127.0.0.1', resolve))
  const endpoint = 'http://127.0.0.1:' + broker.address().port + '/github/oauth/exchange'
  const client = app(endpoint, async (url, init) => {
    if (url === endpoint) {
      assert.equal(init.body.has('client_secret'), false)
      const result = await fetch(url, init)
      const body = await result.clone().json()
      assert.equal(body.refresh_token, undefined)
      return result
    }
    assert.equal(url, 'https://api.github.com/user')
    assert.equal(new Headers(init.headers).get('authorization'), 'Bearer ' + response.access_token)
    identities++
    return Response.json({ ...account, extra: 'sensitive' })
  })
  try {
    const { url, callback } = await authorize(client)
    assert.equal(url.origin + url.pathname, 'https://github.com/login/oauth/authorize')
    assert.equal(url.searchParams.get('scope'), '')
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    assert.equal(url.searchParams.get('prompt'), 'select_account')
    assert.equal(callback.hostname, '127.0.0.1')
    assert.equal(callback.pathname, '/oauth/github/callback')
    assert.equal(url.searchParams.has('client_secret'), false)
    for (const duplicate of [true, false]) {
      const incorrect = new URL(callback)
      if (duplicate) incorrect.searchParams.append('state', 'wrong')
      else incorrect.searchParams.set('state', 'wrong')
      incorrect.searchParams.set('code', 'invalid')
      assert.equal((await fetch(incorrect)).status, 400)
    }
    assert.equal((await fetch(callback)).status, 400)
    assert.equal(exchanged, 0)
    const approval = 'test-authorization-code'
    callback.searchParams.set('code', approval)
    const page = await fetch(callback)
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('cache-control'), 'no-store')
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer')
    const content = await page.text()
    for (const sensitive of [
      approval,
      response.access_token,
      url.searchParams.get('state'),
      'broker-only',
      account.login,
    ]) {
      assert(!content.includes(sensitive))
      assert(!JSON.stringify(client.current()).includes(sensitive))
    }
    assert.equal(fields.get('client_secret'), 'broker-only')
    assert.equal(fields.get('code'), approval)
    assert.equal(fields.get('redirect_uri'), url.searchParams.get('redirect_uri'))
    assert.equal(
      createHash('sha256').update(fields.get('code_verifier')).digest('base64url'),
      url.searchParams.get('code_challenge'),
    )
    const signedIn = await client.run('poll')
    assert.deepEqual(signedIn.account, { ...account, via: 'web' })
    assert.equal(signedIn.pending, undefined)
    await assert.rejects(fetch(callback))
    assert.equal(exchanged, 1)
    assert.equal(identities, 1)
  } finally {
    await client.run('disconnect')
    broker.closeAllConnections()
    await new Promise((done) => broker.close(done))
  }
})
test('cancel, access_denied, over-scoped reply and failure to open browser leave login locked', async () => {
  for (const kind of ['cancel', 'denied', 'scope', 'open']) {
    const client = app(target, async () => Response.json({ ...response, scope: 'repo' }))
    try {
      if (kind === 'open') {
        await client.run('web', async () => {
          throw Error('not-disclosed')
        })
        await delay(30)
        await assert.rejects(client.run('poll'), /浏览器/)
      } else {
        const { callback } = await authorize(client)
        if (kind === 'cancel') {
          await client.run('cancel')
          await assert.rejects(fetch(callback))
        } else {
          callback.searchParams.set(
            kind === 'denied' ? 'error' : 'code',
            kind === 'denied' ? 'access_denied' : 'valid',
          )
          const page = await fetch(callback)
          assert.equal(page.status, kind === 'denied' ? 403 : 502)
          await assert.rejects(client.run('poll'))
        }
      }
      assert.equal(client.current().account, undefined)
      assert.equal(client.current().pending, undefined)
    } finally {
      await client.run('disconnect')
    }
  }
})
test('the CLI flow releases a pending login, never displays a late code or accepts a late account', async () => {
  let issue,
    complete,
    read = 0,
    time = 100
  const client = new GitHubIdentity(
    '',
    'fixture',
    fetch,
    async () => {
      read++
      return account
    },
    () => time,
    {
      startCli: (_path, _signal, onCode) =>
        new Promise((r) => {
          issue = onCode
          complete = r
        }),
    },
  )
  const open = async (url) => assert.equal(url, 'https://github.com/login/device')
  await client.run('cli-web', open)
  await assert.rejects(client.run('open', open))
  issue('ABCD-1234')
  let copied
  await client.run('copy-open', open, (code) => {
    copied = code
  })
  assert.equal(copied, 'ABCD-1234')
  await client.run('cancel')
  issue('DEFG-2345')
  complete()
  await delay(0)
  assert.equal(read, 0)
  assert(!client.current().pending)
  await client.run('cli-web', open)
  time += 901000
  await assert.rejects(client.run('poll'), /过期/)
  assert.equal(client.current().account, undefined)
})
test('reject uncertain exchange endpoints and malformed grants without reaching GitHub', async () => {
  for (const url of [
    'http://github.example/github/oauth/exchange',
    'https://user@example.com/github/oauth/exchange',
    target + '?q=1',
    target + '#anchor',
    target + '/other',
  ]) {
    assert.equal(exchangeEndpoint(url), undefined)
  }
  let count = 0
  const broker = createExchange({
    clientId,
    secret: 'separate',
    transport: async () => {
      count++
      return Response.json({ ...response, scope: 'repo' })
    },
  })
  await new Promise((resolve) => broker.listen(0, '127.0.0.1', resolve))
  const endpoint = 'http://127.0.0.1:' + broker.address().port + '/github/oauth/exchange'
  const grant = {
    client_id: clientId,
    code: 'example',
    code_verifier: 'x'.repeat(64),
    redirect_uri: 'http://127.0.0.1:12345/oauth/github/callback',
  }
  try {
    for (const broken of [
      { redirect_uri: 'https://other.example/login' },
      { code_verifier: 'bad' },
      { client_id: 'other' },
      { extra: 'injected' },
      { code: '' },
    ]) {
      const res = await fetch(endpoint, {
        method: 'POST',
        body: new URLSearchParams({ ...grant, ...broken }),
      })
      assert.equal(res.status, 400)
    }
    assert.equal(count, 0)
    const res = await fetch(endpoint, { method: 'POST', body: new URLSearchParams(grant) })
    assert.equal(res.status, 403)
    assert(!(await res.text()).includes(response.access_token))
    assert.equal(count, 1)
  } finally {
    broker.closeAllConnections()
    broker.close()
  }
})
