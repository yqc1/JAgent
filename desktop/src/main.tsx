import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import type { ChatNote } from './controller'
import { hasBoardEdits, type DraftBook } from './board-drafts'
import { Brand, Button, Empty, errorText } from './ui'
import type { ConnectionKind, Runtime } from '../shared/contracts'
import { Studio } from './Studio'
import { AccessGate } from './AccessGate'
import type { AccessState } from '../shared/access'
import './styles/theme.css'
import './styles/base.css'
import './styles/system.css'
import '../../sdk/shared/choice-menu.css'
import './styles/shell.css'
import './styles/canvas.css'
import './styles/inbox.css'
import './styles/panels.css'
import './styles/sheets.css'
import './styles/extras.css'
import './styles/responsive.css'
import './styles/app.css'
import './styles/layout.css'
import './styles/models.css'
import './styles/local.css'
import './styles/plan.css'
import './styles/review.css'
import './styles/account.css'
import './styles/access.css'
import './styles/chat.css'
import './web/web.css'
import './knowledge/knowledge.css'

type Mode = 'light' | 'dark' | 'system'
function App() {
  // Logging out must discard all transient drafts and callbacks from the old profile.
  const [session, reset] = useState(0)
  useEffect(() => window.jagent.onLock(() => reset((n) => n + 1)), [])
  return <Session key={session} />
}
function Session() {
  const [access, setAccess] = useState<AccessState>()
  const [runtime, setRuntime] = useState<Runtime>()
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Mode>((localStorage.getItem('theme') as Mode) || 'dark')
  const [dark, setDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches)
  const theme = mode === 'system' ? (dark ? 'dark' : 'light') : mode
  const [generation, reload] = useState(0)
  const notes = useRef(new Map<string, Map<string, ChatNote>>()).current
  const boardDrafts = useRef<DraftBook>(new Map()).current
  // Stay on guard while Studio is reloading and if the new connection fails.
  useEffect(() => {
    const guard = (event: BeforeUnloadEvent) => {
      if (!notes.size && !hasBoardEdits(boardDrafts)) return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [notes, boardDrafts])
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const update = () => setDark(mq.matches)
    mq.addEventListener('change', update)
    let active = true
    window.jagent
      .access()
      .then(async (state) => {
        if (!active) return
        setAccess(state)
        if (state.stage === 'ready') {
          const value = await window.jagent.call('runtime')
          if (active) setRuntime(value)
        }
      })
      .catch((e) => {
        if (active) setError(errorText(e))
      })
    return () => {
      active = false
      mq.removeEventListener('change', update)
    }
  }, [])
  useEffect(() => {
    localStorage.setItem('theme', mode)
    window.jagent.appearance(theme)
  }, [mode, theme])
  useEffect(() => {
    if (!runtime || !error) return
    const timer = setTimeout(() => setError(''), 5500)
    return () => clearTimeout(timer)
  }, [runtime, error])
  function connected(value: Runtime) {
    setRuntime(value)
    reload((n) => n + 1)
    setError('')
  }
  async function connect(kind: ConnectionKind) {
    setError('')
    try {
      const result = await window.jagent.connect(kind)
      if (result) {
        connected(result)
      } else if (!runtime) setError('请选择连接方式')
    } catch (e) {
      setError(errorText(e))
    }
  }
  return (
    <div className="ja" id="ja-v2" data-mode={theme} data-os={runtime?.platform ?? access?.platform}>
      {runtime ? (
        <Studio
          key={generation}
          {...{ runtime, theme, mode, setMode, connect, connected, notes, boardDrafts }}
        />
      ) : access && access.stage !== 'ready' ? (
        <AccessGate identity={access.identity} connected={connected} />
      ) : (
        <div className="boot">
          <Brand />
          {error ? (
            <Empty title="暂时无法打开工作台" icon="triangle" hint={error}>
              <div className="r">
                <Button className="primary" onClick={() => window.location.reload()}>
                  重新连接
                </Button>
                {access?.identity.account && (
                  <Button onClick={() => void window.jagent.identity('disconnect')}>退出登录</Button>
                )}
              </div>
            </Empty>
          ) : (
            <small>{access?.stage === 'ready' ? '正在连接本机 Java 服务…' : '正在打开 JAgent…'}</small>
          )}
        </div>
      )}
      <div id="overlays" />
      {runtime && error && (
        <div role="alert" className="toaster error" onClick={() => setError('')}>
          {error}
        </div>
      )}
    </div>
  )
}
// Radix listens on document capture. Let Chromium dismiss an open picker first.
window.addEventListener(
  'keydown',
  (event) => {
    if (event.key === 'Escape' && document.querySelector('select.ja-picker:open')) event.stopPropagation()
  },
  true,
)
createRoot(document.getElementById('root')!).render(<App />)
