import type { Notice } from './protocol'

// Parse complete SSE messages only. A proxy can split even a CRLF or a Unicode character.
export async function readEvents(
  body: ReadableStream<Uint8Array>,
  consume: (notice: Notice) => void,
  signal?: AbortSignal,
) {
  return readJsonEvents(body, (event) => consume(event as Notice), signal)
}

export async function readJsonEvents(
  body: ReadableStream<Uint8Array>,
  consume: (event: Record<string, unknown>) => void,
  signal?: AbortSignal,
) {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  const limit = 2 * 1024 * 1024
  let buffer = '',
    event = '',
    size = 0
  const data: string[] = []
  function line(text: string) {
    if (text === '') {
      if (data.length) {
        const value = event === 'gap' ? { gap: true } : JSON.parse(data.join('\n'))
        if (!value || typeof value !== 'object') throw Error('事件内容无效')
        consume(value)
      }
      event = ''
      size = 0
      data.length = 0
      return
    }
    if (text.startsWith(':')) return
    const i = text.indexOf(':')
    const key = i < 0 ? text : text.slice(0, i)
    const value = i < 0 ? '' : text.slice(i + 1).replace(/^ /, '')
    if (key === 'event') event = value
    if (key === 'data') {
      size += value.length + 1
      if (size > limit) throw Error('事件过长')
      data.push(value)
    }
  }
  const stop = () => {
    void reader.cancel().catch(() => {})
  }
  if (signal?.aborted) stop()
  signal?.addEventListener('abort', stop, { once: true })
  try {
    while (!signal?.aborted) {
      const { done, value } = await reader.read()
      if (done || signal?.aborted) break
      buffer += decoder.decode(value, { stream: true })
      let start = 0
      for (let i = 0; i < buffer.length; i++) {
        if (buffer[i] !== '\n' && buffer[i] !== '\r') continue
        if (buffer[i] === '\r' && i === buffer.length - 1) break
        line(buffer.slice(start, i))
        if (signal?.aborted) return
        if (buffer[i] === '\r' && buffer[i + 1] === '\n') i++
        start = i + 1
      }
      buffer = buffer.slice(start)
      if (buffer.length > limit) throw Error('事件过长')
    }
    if (!signal?.aborted && buffer.endsWith('\r')) line(buffer.slice(0, -1))
  } finally {
    signal?.removeEventListener('abort', stop)
    await reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
