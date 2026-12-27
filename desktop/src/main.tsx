import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import type { ChatNote } from './controller'
import { Brand, Button, Empty, errorText } from './ui'
import type { ConnectionKind, Runtime } from '../shared/contracts'
import { Studio } from './Studio'
import './styles/theme.css'
import './styles/base.css'
import './styles/system.css'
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

type Mode = 'light' | 'dark' | 'system'
function App() {
  const [runtime, setRuntime] = useState<Runtime>()
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Mode>((localStorage.getItem('theme') as Mode) || 'dark')
  const [dark, setDark] = useState(matchMedia('(prefers-color-scheme: dark)').matches)
  const theme = mode === 'system' ? (dark ? 'dark' : 'light') : mode
  const [generation, reload] = useState(0)
  const notes = useRef(new Map<string, Map<string, ChatNote>>()).current
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    const update = () => setDark(mq.matches)
    mq.addEventListener('change', update)
    window.jagent
      .call('runtime')
      .then(setRuntime)
      .catch((e) => setError(errorText(e)))
    return () => mq.removeEventListener('change', update)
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
    <div className="ja" id="ja-v2" data-mode={theme} data-os={runtime?.platform}>
      {runtime ? (
        <Studio key={generation} {...{ runtime, theme, mode, setMode, connect, connected, notes }} />
      ) : (
        <div className="boot">
          <Brand />
          {error ? (
            <Empty title="暂时无法连接 Java 服务" icon="triangle" hint={error}>
              <div className="r">
                <Button onClick={() => connect('config')}>加载配置</Button>
                <Button className="primary" onClick={() => connect('demo')}>
                  使用离线示例
                </Button>
              </div>
            </Empty>
          ) : (
            <small>正在连接本机 Java 服务…</small>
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
createRoot(document.getElementById('root')!).render(<App />)
