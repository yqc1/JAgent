import { readEvents } from '../../sdk/shared/stream.ts'
import type { Notice, Topic } from '../shared/contracts'
import { identifier, type Route } from '../../sdk/shared/routes.ts'
export { identifier, route } from '../../sdk/shared/routes.ts'

export async function request(root: string, token: string, [path, body]: Route, authority?: string) {
  const json = body === undefined ? undefined : JSON.stringify(body)
  if (json && Buffer.byteLength(json) > 512 * 1024) throw Error('请求超过 512 KiB')
  const result = await fetch(root + path, {
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/json',
      ...(authority ? { 'X-JAgent-Desktop-Grant': authority } : {}),
    },
    method: json === undefined ? 'GET' : 'POST',
    redirect: 'error',
    body: json,
    signal: AbortSignal.timeout(
      path.startsWith('/knowledge/') ? 300_000 : path === '/plans' ? 45_000 : 20_000,
    ),
  })
  const value = (await result.json()) as { error?: string; field?: string }
  // IPC serializes only Error.message. Forward typed field errors as data for the panel renderer.
  if (
    result.status === 422 &&
    path.startsWith('/panels/') &&
    typeof value.field === 'string' &&
    typeof value.error === 'string'
  )
    return { field: value.field, error: value.error }
  if (!result.ok) throw Error(value.error || '请求失败')
  return value
}

export async function stream(
  root: string,
  token: string,
  topic: Topic,
  id: string,
  after: number,
  signal: AbortSignal,
  send: (notice: Notice) => void,
) {
  if (topic !== 'boards' && topic !== 'runs') throw Error('未知订阅')
  if (!Number.isSafeInteger(after) || after < 0) throw Error('无效游标')
  const response = await fetch(`${root}/${topic}/${identifier(id)}/events`, {
    headers: { Authorization: 'Bearer ' + token, 'Last-Event-ID': String(after) },
    redirect: 'error',
    signal,
  })
  if (!response.ok || !response.body) throw Error('无法订阅工作区')
  await readEvents(response.body, send, signal)
  if (topic === 'boards' && !signal.aborted) throw Error('连接已中断')
}
