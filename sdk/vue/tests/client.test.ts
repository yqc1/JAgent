import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { createJAgentClient, JAgentError } from '../src/client.ts'
import { readEvents } from '../../shared/stream.ts'
import { labelSession } from '../../shared/sessions.ts'
import { parseAnswer } from '../../shared/text.ts'
import { fieldErrors } from '../src/state.ts'
import type { Notice, Field } from '../../shared/protocol'
import { allowed } from '../scripts/demo.mjs'

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
const sse = (text: string) =>
  new Response(text, { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } })
test('a gateway prefix and rotating host headers are applied on every request', async () => {
  const requests: any[] = []
  let n = 0
  const client = createJAgentClient({
    baseUrl: '/company/api/',
    headers: async () => ({ 'X-Host-Session': String(++n) }),
    fetch: async (url, options) => {
      requests.push([url, options])
      return json({ id: 'test' })
    },
  })
  await client.call('act', { id: 'orders', action: 'send', fields: { foo: '中文' } })
  await client.call('panel', { id: 'orders' })
  const [[path, first], [read, second]] = requests
  assert.equal(path, '/company/api/panels/orders/actions/send')
  assert.equal(read, '/company/api/panels/orders')
  assert.deepEqual(JSON.parse(first.body), { fields: { foo: '中文' } })
  assert.equal(first.method, 'POST')
  assert.equal(second.method, 'GET')
  assert.equal(second.body, undefined)
  assert.equal(first.headers.get('X-Host-Session'), '1')
  assert.equal(second.headers.get('X-Host-Session'), '2')
  assert.equal(first.credentials, 'same-origin')
  assert.equal(first.redirect, 'error')
  assert.equal(first.headers.get('authorization'), null)
})
test('invalid paths, ids and oversized UTF-8 payloads never reach fetch', async () => {
  let sent = 0
  for (const baseUrl of [
    '//other/api',
    'https://test:pwd@local/api',
    'https://local/api?token=bad',
    'javascript:alert(1)',
    '/api#x',
    '/a\\b',
  ]) {
    assert.throws(() => createJAgentClient({ baseUrl }))
  }
  const client = createJAgentClient({
    fetch: async () => {
      sent++
      return json({})
    },
  })
  await assert.rejects(client.call('panel', { id: '../admin' }))
  await assert.rejects(client.call('act', { id: 'panel', action: '%2f', fields: {} }))
  await assert.rejects(client.call('start', { worker: 'finance', task: '汉'.repeat(175000) }), /512 KiB/)
  assert.throws(() => client.watch('boards', 'foo', -1, () => {}))
  assert.equal(sent, 0)
})
test('do not expose proxy responses or replay writes after failures', async () => {
  for (const status of [400, 401, 403, 404, 409, 429, 500]) {
    let attempts = 0
    const client = createJAgentClient({
      fetch: async () => {
        attempts++
        return json({ error: 'sensitive-proxy-detail' }, status)
      },
    })
    await assert.rejects(
      client.call('cancel', { id: 'run' }),
      (e) => e instanceof JAgentError && e.status === status && !e.message.includes('sensitive-proxy-detail'),
    )
    assert.equal(attempts, 1)
  }
  const invalid = createJAgentClient({ fetch: async () => new Response('<html>Login</html>') })
  await assert.rejects(invalid.call('health'), /JSON/)
})
test('abort pending host authorization and suppress late network sends', async () => {
  let sent = 0
  const client = createJAgentClient({
    timeoutMs: 20,
    headers: async () => {
      await delay(80)
      return {}
    },
    fetch: async () => {
      sent++
      return json({})
    },
  })
  const ctrl = new AbortController()
  const p = client.call('health', undefined, { signal: ctrl.signal })
  ctrl.abort()
  await assert.rejects(p, { name: 'AbortError' })
  await assert.rejects(client.call('start', { worker: 'a', task: 'test' }), /避免重复提交/)
  await delay(100)
  assert.equal(sent, 0)
})
test('decode Unicode and CRLF split at every byte, comments, multiline data and gaps', async () => {
  const text =
    ': heartbeat\r\n\r\nevent: gap\r\ndata: {"first":19}\r\n\r\ndata: {"sequence":19,\r\ndata:"value":"差旅🗺️"}\r\n\r\ndata: {"sequence":20}\n\n' +
    'data: incomplete'
  const body = new ReadableStream({
    start(ctrl) {
      for (const b of new TextEncoder().encode(text)) ctrl.enqueue(Uint8Array.of(b))
      ctrl.close()
    },
  })
  const seen: Notice[] = []
  await readEvents(body, (n) => seen.push(n))
  assert.deepEqual(seen, [{ gap: true }, { sequence: 19, value: '差旅🗺️' }, { sequence: 20 }])
})
test('retry interrupted streams with Last-Event-ID, rotate credentials, ignore duplicates, stop at finish', async () => {
  const requests: string[][] = [],
    seen: number[] = []
  let auth = 0
  const client = createJAgentClient({
    headers: () => ({ 'X-Host': String(++auth) }),
    fetch: async (_, init) => {
      const h = new Headers(init?.headers)
      requests.push([h.get('Last-Event-ID')!, h.get('X-Host')!])
      return sse(
        'data: {"sequence":3,"type":"RUN_STARTED"}\n\n' +
          (requests.length === 2 ? 'data: {"sequence":4,"type":"RUN_FINISHED"}\n\n' : ''),
      )
    },
  })
  const stop = client.watch('runs', 'sample', 2, (n) => {
    if ('sequence' in n) seen.push(n.sequence)
  })
  try {
    for (let i = 0; i < 80 && seen.length < 2; i++) await delay(20)
    await delay(40)
    assert.deepEqual(requests, [
      ['2', '1'],
      ['3', '2'],
    ])
    assert.deepEqual(seen, [3, 4])
  } finally {
    stop()
  }
})
test('closing a subscription aborts the stream and never delivers queued notices', async () => {
  let cancelled = false
  const notices: Notice[] = []
  const client = createJAgentClient({
    fetch: async () =>
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(new TextEncoder().encode('data: {"version":1}\n\ndata: {"version":2}\n\n'))
          },
          cancel() {
            cancelled = true
          },
        }),
        { headers: { 'content-type': 'text/event-stream' } },
      ),
  })
  const stop = client.watch('boards', 'a', 0, (n) => {
    notices.push(n)
    stop()
  })
  await delay(30)
  assert.deepEqual(notices, [{ version: 1 }])
  assert.equal(cancelled, true)
})
test('session branches keep distinct names across clients', () => {
  const source = { id: 's-abc', title: '核对报销', turns: 1, revision: 1, updated: 1 }
  assert.equal(labelSession(source).title, source.title)
  assert.equal(labelSession({ ...source, id: 'fork-a1bc8d3' }).title, '分支 A1BC · 核对报销')
})
test('field validation matches required, choices, and Java signed long bounds', () => {
  const fields: Field[] = [
    { id: 'n', kind: 'INTEGER', label: '数量', required: true, hint: '', choices: [] },
    { id: 'c', kind: 'CHOICE', label: '归属', required: false, choices: ['项目', '培训'], hint: '' },
  ]
  for (const n of ['-9223372036854775808', '9223372036854775807', ' +8 ', '-0']) {
    assert.deepEqual(Object.keys(fieldErrors(fields, { n, c: '项目' })), [])
  }
  for (const n of ['-9223372036854775809', '9223372036854775808', '1.5', '2e3', 'NaN', '', ' '])
    assert.ok(fieldErrors(fields, { n }).n)
  assert.ok(fieldErrors(fields, { n: '1', c: '未知' }).c)
})
test('rich replies use only inert structure and untrusted text remains text', () => {
  const result = parseAnswer(
    '## 核对\n\n**已提交**\n\n| 单号 | 金额 |\n| --- | ---: |\n| BX-22 | 72 |\n\n<img src=x onerror=alert(1)>',
  )
  const doc = JSON.stringify(result)
  assert.ok(doc.includes('"tag":"table"'))
  assert.ok(doc.includes('"tag":"strong"'))
  assert.ok(!doc.includes('"tag":"img"'))
  assert.ok(doc.includes('<img src=x onerror=alert(1)>'))
})
test('the demo gateway forwards only allowed verbs and paths', () => {
  for (const [verb, path] of [
    ['DELETE', '/sessions/abc'],
    ['GET', '/panels/../runs'],
    ['GET', '/boards/foo?x=1'],
    ['POST', '/workers'],
    ['GET', '/health/'],
    ['GET', '/config'],
  ])
    assert.equal(allowed(verb, path), false)
  for (const [verb, path] of [
    ['GET', '/boards/sample/events'],
    ['POST', '/runs/r-2/approvals/cd'],
    ['GET', '/session-summaries'],
    ['POST', '/sessions/x/fork'],
  ])
    assert.equal(allowed(verb, path), true)
})

test('decimal and date values are checked without converting money to floating point', () => {
  const fields: Field[] = [
    { id: 'price', label: '单价', kind: 'DECIMAL', required: true, hint: '', choices: [] },
    { id: 'date', label: '日期', kind: 'DATE', required: false, hint: '', choices: [] },
  ]
  for (const price of ['-1.1', '0.000000000001', '9'.repeat(30) + '.' + '1'.repeat(12)]) {
    assert.deepEqual(Object.keys(fieldErrors(fields, { price, date: '2028-02-29' })), [])
  }
  for (const price of ['1e-2', '1.', '-', '1'.repeat(31), '0.' + '0'.repeat(13), 'Infinity']) {
    assert.ok(fieldErrors(fields, { price }).price)
  }
  for (const date of ['2027-02-29', '0000-01-01', '2027-13-01', '2027-12-32', '2027-1-1']) {
    assert.ok(fieldErrors(fields, { price: '149.99', date }).date)
  }
})
test('chat and plan send only the record identifiers and explicit planning alias', async () => {
  const requests: any[] = []
  const client = createJAgentClient({
    baseUrl: '/api',
    fetch: async (url, options) => {
      requests.push([url, JSON.parse(String(options?.body))])
      return json({})
    },
  })
  const record = {
    panelId: 'orders',
    recordId: 'ORD-12',
    title: 'display only',
    values: { amount: 'private' },
  }
  const ref = { panelId: record.panelId, recordId: record.recordId }
  await client.call('start', { worker: 'orders', task: '核对', record })
  await client.call('plan', { goal: '核对', record })
  await client.call('plan', { goal: '核对', boardId: 'work', model: 'reviewer', record })
  assert.deepEqual(requests, [
    ['/api/runs', { worker: 'orders', task: '核对', record: ref }],
    ['/api/plans', { goal: '核对', record: ref }],
    ['/api/plans', { goal: '核对', record: ref, boardId: 'work', model: 'reviewer' }],
  ])
  for (const recordId of ['   ', 'a\nb', '\0', 'x'.repeat(257)])
    await assert.rejects(client.call('plan', { goal: '核对', record: { ...record, recordId } }))
  assert.equal(requests.length, 3)
  assert.equal(allowed('POST', '/plans'), true)
  assert.equal(allowed('GET', '/plans'), false)
})
test('panel validation associates a 422 response with a single field', async () => {
  const client = createJAgentClient({
    baseUrl: '/api',
    fetch: async () => json({ field: 'price', error: '最多两位小数' }, 422),
  })
  await assert.rejects(
    client.call('act', { id: 'purchase', action: 'purchase', fields: { price: '1.333' } }),
    (e) =>
      e instanceof JAgentError && e.field === 'price' && e.status === 422 && e.message === '最多两位小数',
  )
})
