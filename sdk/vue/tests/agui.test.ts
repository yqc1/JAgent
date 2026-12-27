import { test } from 'node:test'
import assert from 'node:assert/strict'
import { EventType } from '@ag-ui/core'
import { RunAgentInputSchema } from '@ag-ui/core/schemas'
import { EventEncoder } from '@ag-ui/encoder'
import { createAgUiClient, type AgUiClient } from '../src/agui.ts'
import type { RunView } from '../../shared/protocol.ts'
const encoder = new EventEncoder()
const {
  RUN_STARTED,
  RUN_FINISHED,
  TEXT_MESSAGE_START,
  TEXT_MESSAGE_CONTENT,
  TEXT_MESSAGE_END,
  TEXT_MESSAGE_CHUNK,
} = EventType
type Event = { type: EventType; [key: string]: unknown }
function transport(make: (ids: { threadId: string; runId: string }) => Event[]) {
  const sent: any[] = []
  const client = createAgUiClient({
    url: '/bridge/review',
    headers: () => ({ 'X-Workspace': 'warehouse' }),
    fetch: async (url, init) => {
      assert.equal(url, '/bridge/review')
      assert.equal(new Headers(init?.headers).get('Accept'), 'text/event-stream')
      assert.equal(new Headers(init?.headers).get('X-Workspace'), 'warehouse')
      const input = RunAgentInputSchema.parse(JSON.parse(String(init?.body)))
      sent.push(input)
      const wire = make({ threadId: input.threadId, runId: input.runId })
        .map((e) => encoder.encode(e))
        .join('')
      // Deliberately split UTF-8 and CRLF across frames.
      const bytes = new TextEncoder().encode(wire.replaceAll('\n', '\r\n'))
      return new Response(
        new ReadableStream({
          start(c) {
            for (let i = 0; i < bytes.length; i += 3) c.enqueue(bytes.subarray(i, i + 3))
            c.close()
          },
        }),
        { headers: { 'Content-Type': encoder.getContentType() } },
      )
    },
  })
  return { client, sent }
}
async function completed(client: AgUiClient, id: string): Promise<RunView> {
  for (let i = 0; i < 90; i++) {
    const view = await client.call('run', { id })
    if (view.result) return view
    await new Promise((f) => setTimeout(f, 10))
  }
  throw Error('Unfinished request')
}
test('official AG-UI input and event encoder, assistant text only, bounded conversation and fork', async () => {
  const { client, sent } = transport((ids) => [
    { type: RUN_STARTED, ...ids },
    { type: TEXT_MESSAGE_START, messageId: 'system', role: 'system' },
    { type: TEXT_MESSAGE_CONTENT, messageId: 'system', delta: 'private scheduling detail' },
    { type: TEXT_MESSAGE_END, messageId: 'system' },
    { type: TEXT_MESSAGE_START, messageId: 'answer', role: 'assistant' },
    { type: TEXT_MESSAGE_CONTENT, messageId: 'answer', delta: '你好，' },
    { type: TEXT_MESSAGE_CONTENT, messageId: 'answer', delta: '世界' },
    { type: TEXT_MESSAGE_END, messageId: 'answer' },
    { type: RUN_FINISHED, ...ids },
  ])
  const args = { worker: 'ag-ui', task: 'hello', session: 'desk' }
  const { id } = await client.call('start', args)
  const chunks: string[] = []
  const unsubscribe = client.watch('runs', id, 0, (e) => {
    if ('type' in e && e.type === 'TEXT_DELTA') chunks.push(String(e.data.text))
  })
  assert.equal((await completed(client, id)).result?.text, '你好，世界')
  unsubscribe()
  assert.deepEqual(chunks, ['你好，', '世界'])
  assert.equal((await client.call('session', { id: 'desk' })).messages.length, 2)
  await client.call('fork', { id: 'desk', destination: 'copy' })
  await completed(client, (await client.call('start', { ...args, task: 'next' })).id)
  assert.equal(sent[1].messages.length, 3)
  assert.deepEqual(sent[1].tools, [])
  assert.equal((await client.call('session', { id: 'copy' })).messages.length, 2)
  const record = { panelId: 'orders', recordId: 'SO-207', title: 'private description' }
  await completed(client, (await client.call('start', { ...args, record })).id)
  assert.equal(sent[2].messages.length, 1)
  assert.notEqual(sent[2].threadId, 'desk')
  assert(!JSON.stringify(sent[2]).includes('private description'))
  assert.equal((await client.call('summaries')).length, 2)
  await assert.rejects(client.call('boards'))
  client.dispose()
  await assert.rejects(client.call('run', { id }))
})
test('chunks, invalid framing, interrupted and truncated streams never masquerade as completed answers', async () => {
  for (const k of ['ok', 'incomplete', 'mismatch', 'interrupt', 'error']) {
    const { client } = transport((ids) => [
      { type: RUN_STARTED, ...ids },
      { type: TEXT_MESSAGE_CHUNK, messageId: 'answer', role: 'assistant', delta: 'A' },
      { type: TEXT_MESSAGE_CHUNK, delta: 'B' },
      ...(k === 'incomplete'
        ? []
        : k === 'error'
          ? [{ type: EventType.RUN_ERROR, message: 'internal message' }]
          : [
              {
                type: RUN_FINISHED,
                ...ids,
                ...(k === 'mismatch' ? { runId: 'another' } : {}),
                ...(k === 'interrupt' ? { outcome: { type: 'interrupt', interrupts: [{}] } } : {}),
              },
            ]),
    ])
    const { id } = await client.call('start', { session: 's', task: k, worker: 'ag-ui' })
    const { result } = await completed(client, id)
    assert.equal(result?.status, k === 'ok' ? 'SUCCEEDED' : 'FAILED')
    assert.equal(result?.text, k === 'ok' ? 'AB' : '')
    assert.equal((await client.call('sessions')).length, k === 'ok' ? 1 : 0)
    assert(!result?.error?.includes('internal message'))
    client.dispose()
  }
})
test('cancel and timeout abort a pending transport, no lost response leaks into a new request', async () => {
  for (const reason of ['stop', 'timeout', 'dispose']) {
    let signal: AbortSignal | undefined
    const client = createAgUiClient({
      url: '/agent',
      timeoutMs: reason === 'timeout' ? 40 : 2000,
      fetch: async (_, options) => {
        signal = options?.signal as AbortSignal
        return new Response(new ReadableStream({ start() {} }), {
          headers: { 'Content-Type': 'text/event-stream' },
        })
      },
    })
    const start = { worker: 'ag-ui', session: 'busy', task: 'hold' }
    const { id } = await client.call('start', start)
    await assert.rejects(client.call('start', start), /会话正在运行/)
    if (reason === 'dispose') client.dispose()
    else {
      if (reason === 'stop') await client.call('cancel', { id })
      assert.equal(
        (await completed(client, id)).result?.status,
        reason === 'stop' ? 'CANCELLED' : 'TIMED_OUT',
      )
    }
    assert.equal(signal?.aborted, true)
    client.dispose()
  }
})

test('unsupported delegation cannot silently become an AG-UI chat request', async () => {
  const { client, sent } = transport(() => [])
  const args = { worker: 'ag-ui', task: 'check', autoTeam: true }
  await assert.rejects(client.call('start', args), /不支持员工派发/)
  await assert.rejects(client.call('start', { ...args, autoTeam: false, employees: [] }), /不支持员工派发/)
  assert.equal(sent.length, 0)
})
