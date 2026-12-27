import { JAgentError, prefix, type JAgentClient, type JAgentOptions, type RequestOptions } from './client.ts'
import { newId } from './state.ts'
import { readJsonEvents } from '../../shared/stream.ts'
import type { ApiMethods, Notice, RunEvent, RunView, Usage } from '../../shared/protocol'

export interface AgUiOptions extends Omit<JAgentOptions, 'baseUrl'> {
  /** A trusted AG-UI HTTP endpoint. Use your business gateway for browser authentication. */
  url: string
  worker?: string
}
export interface AgUiClient extends JAgentClient {
  /** Call on account changes or when the host is detached. */
  dispose(): void
}

type Input = ApiMethods['start'][0]
type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string }
type Thread = { updated: number; revision: number; messages: ChatMessage[] }
type Stream = {
  view: RunView
  started: number
  controller: AbortController
  events: RunEvent[]
  listeners: Set<(event: Notice) => void>
  sequence: number
  timer?: ReturnType<typeof setTimeout>
}
const unavailable = () => new JAgentError('该 AG-UI 接口只支持文本会话', 405)
const unknownRun = () => new JAgentError('本次会话已结束，请重新打开', 404)
const usage: Usage = { modelCalls: 0, toolCalls: 0, inputTokens: 0, outputTokens: 0, measured: false }

/** Read the assistant channel only. Ignore backend tool, state, reasoning and raw events. */
function textChannel(runId: string, threadId: string, append: (delta: string) => void, finish: () => void) {
  let started = false,
    active = '',
    role = '',
    length = 0,
    hasText = false,
    compact = false
  const invalid = () => new JAgentError('AG-UI 消息顺序或标识不匹配')
  function begin(id: unknown, sender: unknown, chunk: boolean) {
    if (typeof id !== 'string' || !id || id.length > 512 || (active && !compact)) throw invalid()
    active = id
    role = typeof sender === 'string' ? sender : 'assistant'
    compact = chunk
  }
  function delta(value: unknown) {
    if (!active || typeof value !== 'string') throw invalid()
    if (role !== 'assistant' || !value) return
    if ((length += value.length) > 256000) throw new JAgentError('外部回复过长')
    append(value)
    hasText = true
  }
  return (event: Record<string, unknown>) => {
    if (event.type === 'RUN_ERROR') throw new JAgentError('AG-UI 服务未完成本次请求')
    if (event.type === 'RUN_STARTED') {
      if (started || event.runId !== runId || event.threadId !== threadId) throw invalid()
      started = true
      return
    }
    if (!started) throw invalid()
    switch (event.type) {
      case 'TEXT_MESSAGE_START':
        begin(event.messageId, event.role, false)
        break
      case 'TEXT_MESSAGE_CONTENT':
        if (event.messageId !== active) throw invalid()
        delta(event.delta)
        break
      case 'TEXT_MESSAGE_END':
        if (!active || event.messageId !== active) throw invalid()
        active = ''
        break
      case 'TEXT_MESSAGE_CHUNK':
        if (!active || (event.messageId && event.messageId !== active))
          begin(event.messageId, event.role, true)
        if (!compact || (event.role && event.role !== role)) throw invalid()
        if (event.delta !== undefined) delta(event.delta)
        break
      case 'RUN_FINISHED': {
        if (event.runId !== runId || event.threadId !== threadId || (active && !compact)) throw invalid()
        const outcome = event.outcome as { type?: string } | undefined
        if (outcome !== undefined && outcome?.type !== 'success')
          throw new JAgentError('该会话需要在原应用继续处理，未执行任何前端操作')
        if (!hasText) throw new JAgentError('本次没有收到可显示的文本')
        finish()
      }
    }
  }
}

/**
 * AG-UI over POST + SSE for JAgentChat and JAgentWidget. In-memory history is private to this
 * client. The adapter advertises no client tools and does not handle business approvals.
 */
export function createAgUiClient(options: AgUiOptions): AgUiClient {
  const url = prefix(options.url)
  const worker = options.worker || 'ag-ui'
  const timeout = options.timeoutMs ?? 120000
  if (!Number.isSafeInteger(timeout) || timeout <= 0 || timeout > 2147483647)
    throw new JAgentError('请求超时时间无效')
  const runs = new Map<string, Stream>()
  const threads = new Map<string, Thread>()
  let closed = false
  function find(id: string) {
    const stream = runs.get(id)
    if (!stream) throw unknownRun()
    return stream
  }
  function emit(s: Stream, type: string, data: Record<string, unknown> = {}) {
    const event = {
      sequence: ++s.sequence,
      timestamp: Date.now(),
      runId: s.view.run.id,
      path: worker,
      type,
      data,
    }
    s.events.push(event)
    if (s.events.length > 512) s.events.shift()
    for (const listener of s.listeners) listener(event)
  }
  function finish(s: Stream, status: string, text = '', error: string | null = null) {
    if (s.view.result) return
    clearTimeout(s.timer)
    const run = { ...s.view.run, status }
    s.view = {
      run,
      result: {
        id: run.id,
        status,
        text,
        error,
        elapsedMillis: Date.now() - s.started,
        usage: { ...usage },
        outputs: [],
      },
    }
    s.controller.abort()
    emit(s, 'RUN_FINISHED', { status })
    s.listeners.clear()
  }
  function save(id: string, thread: Thread) {
    threads.delete(id)
    threads.set(id, thread)
    if (threads.size > 40) threads.delete(threads.keys().next().value!)
  }
  async function receive(s: Stream, input: Input) {
    const { id: runId, session } = s.view.run
    const threadId = session ?? newId('record')
    const past = session ? threads.get(session) : undefined
    const messages: ChatMessage[] = [
      ...(past?.messages ?? []),
      { id: newId('user'), role: 'user', content: input.task },
    ]
    const { signal } = s.controller
    try {
      const headers = new Headers(
        typeof options.headers === 'function' ? await options.headers() : options.headers,
      )
      if (signal.aborted) return
      headers.set('Accept', 'text/event-stream')
      headers.set('Content-Type', 'application/json')
      const body = JSON.stringify({
        threadId,
        runId,
        state: {},
        messages,
        tools: [],
        context: input.record
          ? [
              {
                description: 'Current record reference',
                value: JSON.stringify({
                  panelId: input.record.panelId,
                  recordId: input.record.recordId,
                }),
              },
            ]
          : [],
        forwardedProps: input.model ? { model: input.model } : {},
      })
      if (new TextEncoder().encode(body).byteLength > 1024 * 1024)
        throw new JAgentError('历史消息过长，请新建会话')
      const response = await (options.fetch ?? globalThis.fetch)(url, {
        method: 'POST',
        body,
        headers,
        signal,
        credentials: options.credentials ?? 'same-origin',
        redirect: 'error',
        cache: 'no-store',
      })
      if (
        !response.ok ||
        !response.body ||
        !response.headers.get('content-type')?.toLowerCase().startsWith('text/event-stream')
      ) {
        await response.body?.cancel().catch(() => {})
        throw new JAgentError('AG-UI 服务未提供有效事件流')
      }
      let text = ''
      const consume = textChannel(
        runId,
        threadId,
        (delta) => {
          text += delta
          emit(s, 'TEXT_DELTA', { text: delta })
        },
        () => {
          if (session)
            save(session, {
              revision: (past?.revision ?? 0) + 1,
              updated: Date.now(),
              messages: [
                ...messages.slice(-79),
                { id: newId('assistant'), role: 'assistant', content: text },
              ],
            })
          finish(s, 'SUCCEEDED', text)
        },
      )
      await readJsonEvents(
        response.body,
        (event) => {
          if (!signal.aborted) consume(event)
        },
        signal,
      )
      if (!signal.aborted) throw new JAgentError('事件流提前结束，未保存不完整的回答')
    } catch (e) {
      if (!signal.aborted)
        finish(s, 'FAILED', '', e instanceof JAgentError ? e.message : '连接外部 Agent 失败')
    }
  }
  function start(input: Input) {
    if (input.employees !== undefined || input.autoTeam)
      throw new JAgentError('此 AG-UI 连接不支持员工派发，请使用 JAgent 后端')
    if (input.worker !== worker || !input.task.trim() || input.task.length > 128000)
      throw new JAgentError('请检查角色和消息')
    const session = input.record ? null : input.session || null
    if (session && [...runs.values()].some((s) => !s.view.result && s.view.run.session === session))
      throw new JAgentError('会话正在运行', 409)
    while (runs.size >= 64) {
      const old = [...runs.values()].find((s) => s.view.result)
      if (!old) throw new JAgentError('正在运行的会话过多', 429)
      runs.delete(old.view.run.id)
    }
    const id = newId('run')
    const s: Stream = {
      started: Date.now(),
      sequence: 0,
      controller: new AbortController(),
      events: [],
      listeners: new Set(),
      view: {
        result: null,
        run: {
          worker,
          id,
          session,
          status: 'RUNNING',
          usage: { ...usage },
          approvals: [],
          model: input.model,
        },
      },
    }
    runs.set(id, s)
    s.timer = setTimeout(() => finish(s, 'TIMED_OUT', '', 'AG-UI 请求超时'), timeout)
    emit(s, 'RUN_STARTED')
    void receive(s, input)
    return { id }
  }
  async function call(method: keyof ApiMethods, raw?: unknown, request?: RequestOptions) {
    if (closed) throw unknownRun()
    if (request?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    const id = (raw as { id: string } | undefined)?.id ?? ''
    switch (method) {
      case 'workers':
        return [{ name: worker, kind: 'agent', tools: [], graph: {} }]
      case 'start':
        return start(raw as Input)
      case 'run':
        return structuredClone(find(id).view)
      case 'runs':
        return [...runs.values()].map((s) => structuredClone(s.view.run))
      case 'cancel': {
        const s = find(id)
        const cancelled = !s.view.result
        if (cancelled) finish(s, 'CANCELLED')
        return { cancelled }
      }
      case 'sessions':
        return [...threads.keys()]
      case 'summaries':
        return [...threads].reverse().map(([key, t]) => ({
          id: key,
          revision: t.revision,
          updated: t.updated,
          title: t.messages[0]?.content.slice(0, 60) ?? '',
          turns: t.messages.length / 2,
        }))
      case 'session': {
        const t = threads.get(id)
        return {
          id,
          revision: t?.revision ?? 0,
          messages: (t?.messages ?? []).map((m) => ({ role: m.role.toUpperCase(), text: m.content })),
        }
      }
      case 'fork': {
        const t = threads.get(id)
        const { destination } = raw as { destination: string }
        if (!t || !destination || threads.has(destination)) throw new JAgentError('无法创建会话分支', 409)
        save(destination, { ...structuredClone(t), updated: Date.now() })
        return { session: destination }
      }
      default:
        throw unavailable()
    }
  }
  return {
    call: call as AgUiClient['call'],
    watch(topic, id, after, listen) {
      if (topic !== 'runs') throw unavailable()
      const s = find(id)
      if ((s.events[0]?.sequence ?? 0) > after + 1) listen({ gap: true })
      for (const e of s.events) if (e.sequence > after) listen(e)
      if (!s.view.result) s.listeners.add(listen)
      return () => s.listeners.delete(listen)
    },
    dispose() {
      closed = true
      for (const r of runs.values()) finish(r, 'CANCELLED')
      runs.clear()
      threads.clear()
    },
  }
}
