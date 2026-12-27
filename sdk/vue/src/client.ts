import type { ApiMethods, Topic, Notice } from '../../shared/protocol'
import { identifier, route } from '../../shared/routes.ts'
import { readEvents } from '../../shared/stream.ts'

export type CallArgs<K extends keyof ApiMethods> = ApiMethods[K][0] extends undefined
  ? [input?: undefined, options?: RequestOptions]
  : [input: ApiMethods[K][0], options?: RequestOptions]

export interface RequestOptions {
  signal?: AbortSignal
}
export interface JAgentClient {
  call<K extends keyof ApiMethods>(method: K, ...args: CallArgs<K>): Promise<ApiMethods[K][1]>
  watch(topic: Topic, id: string, after: number, listen: (notice: Notice) => void): () => void
}

export interface JAgentOptions {
  /** Your business gateway prefix, e.g. /api/jagent. It maps to the Java /v1 routes. */
  baseUrl?: string
  headers?: HeadersInit | (() => HeadersInit | Promise<HeadersInit>)
  fetch?: typeof fetch
  timeoutMs?: number
  credentials?: RequestCredentials
}

export class JAgentError extends Error {
  readonly status: number
  readonly field?: string
  constructor(message: string, status = 0, field?: string) {
    super(message)
    this.name = 'JAgentError'
    this.status = status
    this.field = field
  }
}
const statusText: Record<number, string> = {
  401: '登录已过期，请重新登录',
  403: '当前账号没有此权限',
  404: '找不到记录，请刷新后重试',
  409: '内容已更新，请核对最新版本后再操作',
  413: '提交内容过长，请缩短后重试',
  429: '请求频繁，请稍后再试',
}
function failure(status: number) {
  return new JAgentError(
    statusText[status] || (status >= 500 ? '服务暂时不可用，请稍后重试' : '提交失败，请检查内容和权限'),
    status,
  )
}
export function prefix(input: string) {
  const base = input.trim().replace(/\/+$/, '')
  if (!base || !/^(?:\/(?!\/)|https?:\/\/)/i.test(base) || /[?#\\\s]/.test(base))
    throw new JAgentError('请使用以 / 开头的网关路径或完整的 HTTP 地址')
  const url = new URL(base, 'https://localhost')
  if (url.username || url.password) throw new JAgentError('请勿将凭据放在地址中')
  return base
}
function abortError() {
  return new DOMException('已取消', 'AbortError')
}

export function createJAgentClient(options: JAgentOptions = {}): JAgentClient {
  const base = prefix(options.baseUrl ?? '/api/jagent')
  const timeout = options.timeoutMs ?? 20000
  if (!Number.isFinite(timeout) || timeout < 1 || timeout > 2147483647) throw new JAgentError('超时时间无效')
  async function request(path: string, signal: AbortSignal, body?: unknown, cursor?: number) {
    const headers = new Headers(
      typeof options.headers === 'function' ? await options.headers() : options.headers,
    )
    if (signal.aborted) throw abortError()
    const json = body === undefined ? undefined : JSON.stringify(body)
    if (json !== undefined) {
      if (new TextEncoder().encode(json).length > 512 * 1024) throw new JAgentError('请求超过 512 KiB')
      headers.set('Content-Type', 'application/json')
    }
    headers.set('Accept', cursor === undefined ? 'application/json' : 'text/event-stream')
    if (cursor !== undefined) headers.set('Last-Event-ID', String(cursor))
    const response = await (options.fetch ?? globalThis.fetch)(base + path, {
      method: json === undefined ? 'GET' : 'POST',
      headers,
      body: json,
      signal,
      credentials: options.credentials ?? 'same-origin',
      redirect: 'error',
      cache: 'no-store',
    })
    if (!response.ok) {
      if (path === '/plans' && [400, 409].includes(response.status)) {
        const issue = await response.json().catch(() => undefined)
        throw new JAgentError(
          typeof issue?.error === 'string' && issue.error.length <= 300 && issue.error !== 'Invalid request'
            ? issue.error
            : '当前目标无法生成分工，请核对单号、可用角色和规划方式',
          response.status,
        )
      }
      if (response.status === 422 && response.headers.get('content-type')?.includes('application/json')) {
        const issue = await response.json().catch(() => undefined)
        if (
          typeof issue?.error === 'string' &&
          issue.error.length <= 500 &&
          typeof issue.field === 'string' &&
          /^[a-zA-Z0-9_-]{1,64}$/.test(issue.field)
        ) {
          throw new JAgentError(issue.error, 422, issue.field)
        }
      }
      void response.body?.cancel().catch(() => {})
      throw failure(response.status)
    }
    return response
  }
  async function call<K extends keyof ApiMethods>(
    method: K,
    ...[input, opts]: CallArgs<K>
  ): Promise<ApiMethods[K][1]> {
    const [path, body] = route(method, input)
    const control = new AbortController()
    if (opts?.signal?.aborted) throw abortError()
    const abort = () => control.abort()
    opts?.signal?.addEventListener('abort', abort, { once: true })
    const timer = setTimeout(abort, method === 'plan' && !options.timeoutMs ? 45000 : timeout)
    let rejectAbort: () => void
    const cancelled = new Promise<never>((_, reject) => {
      rejectAbort = () => reject(abortError())
      control.signal.addEventListener('abort', rejectAbort, { once: true })
    })
    try {
      return await Promise.race([
        cancelled,
        request(path, control.signal, body).then(async (res) => {
          if (!res.headers.get('content-type')?.includes('application/json'))
            throw new JAgentError('网关未返回 JSON，请检查服务地址和登录状态')
          return await res.json()
        }),
      ])
    } catch (e) {
      if (opts?.signal?.aborted) throw abortError()
      if (control.signal.aborted)
        throw new JAgentError(
          body === undefined ? '请求超时，请重试' : '请求超时，请先核对执行记录，避免重复提交',
        )
      if (e instanceof JAgentError) throw e
      throw new JAgentError(
        body === undefined ? '无法读取服务数据，请检查连接' : '连接中断，请先核对执行记录，避免重复提交',
      )
    } finally {
      clearTimeout(timer)
      opts?.signal?.removeEventListener('abort', abort)
      control.signal.removeEventListener('abort', rejectAbort!)
    }
  }
  function watch(topic: Topic, id: string, after: number, listen: (notice: Notice) => void) {
    if (topic !== 'boards' && topic !== 'runs') throw new JAgentError('未知订阅')
    const path = '/' + topic + '/' + identifier(id) + '/events'
    if (!Number.isSafeInteger(after) || after < 0) throw new JAgentError('无效游标')
    let attempt = 0,
      cursor = after,
      finished = false
    const ctrl = new AbortController()
    let retry: ReturnType<typeof setTimeout> | undefined
    async function connect() {
      try {
        const response = await request(path, ctrl.signal, undefined, cursor)
        if (!response.body || !response.headers.get('content-type')?.includes('text/event-stream')) {
          void response.body?.cancel().catch(() => {})
          throw new JAgentError('网关未开启事件流', 415)
        }
        await readEvents(
          response.body,
          (notice) => {
            if (ctrl.signal.aborted || finished) return
            if ('gap' in notice) {
              listen(notice)
              return
            }
            const next = 'sequence' in notice ? notice.sequence : 'version' in notice ? notice.version : 0
            if (!Number.isSafeInteger(next) || next <= cursor) return
            cursor = next
            attempt = 0
            if ('type' in notice && notice.type === 'RUN_FINISHED') finished = true
            listen(notice)
          },
          ctrl.signal,
        )
        if (finished || ctrl.signal.aborted) return
        throw new Error()
      } catch (e) {
        if (ctrl.signal.aborted) return
        const permanent = e instanceof JAgentError && [400, 401, 403, 404, 415].includes(e.status)
        listen({ error: permanent ? e.message : '实时连接中断，正在重连' })
        if (!permanent && !ctrl.signal.aborted)
          retry = setTimeout(connect, Math.min(500 * 2 ** attempt++, 15000))
      }
    }
    void connect()
    return () => {
      ctrl.abort()
      clearTimeout(retry)
    }
  }
  return { call, watch }
}
