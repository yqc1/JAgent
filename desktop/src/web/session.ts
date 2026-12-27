import { useEffect, useRef, useState } from 'react'
import { type PageKind, type WebPage, checkFields } from '../../shared/web-employee'
import { api } from '../controller'
import { errorText } from '../ui'

type Handle = { id: string; start: string }
export function useWebSession() {
  const [busy, setBusy] = useState(false)
  const [error, fail] = useState('')
  const [opened, setOpened] = useState<Partial<Record<PageKind, string>>>({})
  const lock = useRef(false)
  const alive = useRef(true)
  const handles = useRef<Partial<Record<PageKind, Handle>>>({})
  const close = (handle: string) => void api.web('close', { handle }).catch(() => {})
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      for (const entry of Object.values(handles.current)) if (entry) close(entry.id)
      handles.current = {}
    }
  }, [])
  async function run(action: () => Promise<void>) {
    if (lock.current || !alive.current) return
    lock.current = true
    setBusy(true)
    fail('')
    try {
      await action()
    } catch (e) {
      if (alive.current) fail(errorText(e))
    } finally {
      lock.current = false
      if (alive.current) setBusy(false)
    }
  }
  async function open(kind: PageKind, start: string) {
    delete handles.current[kind]
    setOpened((prev) => ({ ...prev, [kind]: undefined }))
    const id = await api.web('open', { kind, start })
    if (!alive.current) {
      close(id)
      throw Error('已停止')
    }
    handles.current[kind] = { id, start }
    setOpened((prev) => ({ ...prev, [kind]: start }))
    return id
  }
  function handle(kind: PageKind, start: string) {
    const entry = handles.current[kind]
    if (!alive.current || !entry || entry.start !== start) throw Error('请先打开业务窗口。')
    return entry.id
  }
  async function scan(kind: PageKind, start: string, expected?: WebPage) {
    const id = handle(kind, start)
    const result = await api.web('scan', { handle: id })
    if (expected) {
      if (result.fingerprint !== expected.fingerprint)
        throw Error('页面与示范时不同。请打开原页面，若系统已改版，请重新示范。')
      checkFields(expected.fields, result.fields)
    }
    return { ...result, handle: id }
  }
  return {
    run,
    id: (kind: PageKind) => handles.current[kind]?.id,
    reset: () => {
      for (const entry of Object.values(handles.current)) if (entry) close(entry.id)
      handles.current = {}
      setOpened({})
      fail('')
    },
    busy,
    error,
    fail,
    opened,
    open,
    handle,
    scan,
    show: (kind: PageKind, start: string) => run(() => api.web('show', { handle: handle(kind, start) })),
    active: () => alive.current,
  }
}
export type WebSession = ReturnType<typeof useWebSession>
