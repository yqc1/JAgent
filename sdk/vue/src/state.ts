import { onMounted, onScopeDispose, ref, shallowRef, watch, type WatchSource } from 'vue'
import { JAgentError } from './client.ts'
import type { Risk } from '../../shared/protocol'

export function errorText(e: unknown) {
  if (e instanceof JAgentError) return e.message
  if (e instanceof DOMException && e.name === 'AbortError') return ''
  return '未能完成操作，请检查服务连接'
}
export function useResource<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  sources: WatchSource[] = [],
  interval = 0,
  onUnavailable?: (status: number) => void,
) {
  const value = shallowRef<T>(),
    loading = ref(false),
    error = ref('')
  let current: AbortController | undefined, timer: ReturnType<typeof setInterval> | undefined
  let active = false
  async function refresh(silent = false) {
    if (!active || (silent && current)) return
    current?.abort()
    const control = (current = new AbortController())
    if (!silent) loading.value = true
    try {
      const response = await fetcher(control.signal)
      if (!control.signal.aborted) {
        value.value = response
        error.value = ''
      }
    } catch (e) {
      if (!control.signal.aborted) {
        if (e instanceof JAgentError && [401, 403, 404].includes(e.status)) {
          value.value = undefined
          // A failed return to a previously visited resource can start with an already empty value.
          onUnavailable?.(e.status)
        }
        error.value = errorText(e)
      }
    } finally {
      if (control === current) {
        current = undefined
        loading.value = false
      }
    }
  }
  onMounted(() => {
    active = true
    void refresh()
    if (interval)
      timer = setInterval(() => {
        if (!document.hidden) void refresh(true)
      }, interval)
  })
  if (sources.length)
    watch(
      sources,
      () => {
        value.value = undefined
        error.value = ''
        void refresh()
      },
      { flush: 'sync' },
    )
  onScopeDispose(() => {
    active = false
    clearInterval(timer)
    current?.abort()
  })
  return { value, loading, error, refresh }
}

export function useAction() {
  const busy = ref(false),
    failure = ref('')
  let current: AbortController | undefined
  function reset() {
    current?.abort()
    current = undefined
    busy.value = false
    failure.value = ''
  }
  onScopeDispose(reset)
  async function perform<T>(
    task: (signal: AbortSignal) => Promise<T>,
    done: (value: T) => void,
    rejected?: (error: unknown) => boolean,
  ) {
    if (current) return
    failure.value = ''
    busy.value = true
    const control = (current = new AbortController())
    try {
      const response = await task(control.signal)
      if (!control.signal.aborted) done(response)
    } catch (e) {
      if (!control.signal.aborted && !rejected?.(e)) failure.value = errorText(e)
    } finally {
      if (current === control) {
        current = undefined
        busy.value = false
      }
    }
  }
  return { busy, failure, perform, reset }
}

export const riskNames: Record<Risk, string> = {
  READ: '只读',
  DRAFT: '草稿',
  WRITE: '写入',
  EXTERNAL: '对外发送',
  EXECUTE: '执行',
  DENY: '禁用',
}
export function sensitive(risk: Risk) {
  return ['WRITE', 'EXTERNAL', 'EXECUTE'].includes(risk)
}
const labels: Record<string, string> = {
  RUNNING: '执行中',
  WAITING_APPROVAL: '待审批',
  SUCCEEDED: '已完成',
  FAILED: '失败',
  CANCELLED: '已取消',
  TIMED_OUT: '已超时',
  LIMIT_REACHED: '达到预算上限',
  queued: '待开始',
  active: '执行中',
  blocked: '等待依赖',
  waiting: '等待回复',
  paused: '已暂停',
  review: '待复核',
  done: '已交付',
  failed: '失败',
  stopped: '已停止',
}
export function statusText(status: string) {
  return labels[status] ?? status
}
export function tone(status: string) {
  if (['SUCCEEDED', 'done'].includes(status)) return 'good'
  if (['FAILED', 'failed', 'TIMED_OUT', 'LIMIT_REACHED'].includes(status)) return 'bad'
  if (['WAITING_APPROVAL', 'review', 'blocked', 'waiting'].includes(status)) return 'warn'
  if (['RUNNING', 'active'].includes(status)) return 'working'
  return 'neutral'
}
export function stamp(ts: number) {
  if (!ts) return ''
  const date = new Date(ts)
  return date.toLocaleDateString() === new Date().toLocaleDateString()
    ? date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
    : date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' })
}
export function newId(prefix: string) {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  return prefix + '-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}
export { fieldErrors } from '../../shared/fields.ts'
