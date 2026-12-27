import { useEffect, useRef, useState } from 'react'
import type { IdentityAction, IdentityState } from '../shared/identity'
import type { Runtime } from '../shared/contracts'
import { Brand, Button, Face, Icon, errorText } from './ui'
import { ProviderSetup } from './ProviderSetup'

const api = window.jagent
type Account = NonNullable<IdentityState['account']>

function GitHubMark() {
  return (
    <svg viewBox="0 0 24 24" width="21" height="21" aria-hidden="true" fill="currentColor">
      <path d="M12 .9a11.3 11.3 0 0 0-3.57 22c.57.1.77-.25.77-.55v-2.1c-3.15.7-3.82-1.33-3.82-1.33-.51-1.32-1.26-1.67-1.26-1.67-1.02-.7.08-.69.08-.69 1.14.08 1.73 1.17 1.73 1.17 1.02 1.73 2.65 1.23 3.3.94.1-.72.4-1.22.72-1.5-2.52-.28-5.16-1.25-5.16-5.58 0-1.24.44-2.25 1.16-3.04-.11-.28-.5-1.44.12-3 0 0 .95-.3 3.11 1.16a10.9 10.9 0 0 1 5.67 0c2.15-1.46 3.1-1.16 3.1-1.16.62 1.56.24 2.72.12 3 .73.79 1.16 1.8 1.16 3.04 0 4.34-2.65 5.3-5.18 5.57.41.36.77 1.04.77 2.1v3.1c0 .31.2.66.78.55A11.3 11.3 0 0 0 12 .9Z" />
    </svg>
  )
}
function Constellation() {
  return (
    <div className="login-art" aria-hidden="true">
      <div className="login-sky">
        <div className="login-orbits">
          {[0, 1, 2].map((i) => (
            <i className={'login-track track-' + i} key={i}>
              <s />
            </i>
          ))}
          <div className="login-core">
            <Brand />
          </div>
          {['lumen', 'nova', 'echo', 'vega'].map((id) => (
            <span className={'login-satellite satellite-' + id} key={id}>
              <Face id={id} size={58} />
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}
function Login({ initial, signedIn }: { initial: IdentityState; signedIn: (account: Account) => void }) {
  const [auth, setAuth] = useState(initial)
  const [busy, work] = useState(false)
  const [error, fail] = useState('')
  const sequence = useRef(0)
  const pending = auth.pending
  async function run(action: IdentityAction) {
    if (action === 'open') {
      await api.identity('open').catch((e) => fail(errorText(e)))
      return
    }
    const id = ++sequence.current
    if (action !== 'poll') work(true)
    fail('')
    try {
      const state = await api.identity(action)
      if (id !== sequence.current) return
      if (state.account) signedIn(state.account)
      else setAuth(state)
    } catch (e) {
      if (id !== sequence.current) return
      fail(errorText(e))
      const state = await api.identity('current').catch(() => null)
      if (id === sequence.current && state) setAuth(state)
    } finally {
      if (id === sequence.current) work(false)
    }
  }
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(
      () => void run('poll'),
      Math.max(100, Math.min(pending.expiresAt, pending.nextPoll) - Date.now() + 50),
    )
    return () => clearTimeout(timer)
  }, [pending])
  return (
    <section aria-label="登录 JAgent" className="access-form login-form">
      <header>
        <h1>{pending ? '授权你的设备' : '登录 JAgent'}</h1>
        <p>
          {pending
            ? '在 GitHub 核对应用名称，然后输入此设备验证码。'
            : '使用 GitHub 账号登录，继续配置你的模型。'}
        </p>
      </header>
      {pending ? (
        <div className="access-actions">
          <code aria-label="设备验证码" className="login-code">
            {pending.userCode}
          </code>
          <Button className="primary" icon="out" onClick={() => run('open')}>
            打开 GitHub 验证页
          </Button>
          <small role="status">等待授权中，请勿向任何人分享验证码。</small>
          <Button className="ghost" onClick={() => run('cancel')}>
            取消登录
          </Button>
        </div>
      ) : (
        <>
          <div className="access-actions">
            {auth.device && (
              <Button className="github-primary" disabled={busy} onClick={() => run('device')}>
                <GitHubMark />
                使用 GitHub 登录
              </Button>
            )}
            {auth.cli && (
              <Button
                className={auth.device ? 'tonal' : 'github-primary'}
                disabled={busy}
                onClick={() => run('cli')}
              >
                {auth.device ? <Icon name="terminal" size={18} /> : <GitHubMark />}
                {busy && !auth.device ? '正在验证 GitHub 账号…' : '使用 GitHub CLI 登录'}
              </Button>
            )}
            {!auth.device && !auth.cli && (
              <Button
                icon="out"
                className="github-primary"
                onClick={() => void api.cliGuide().catch((e) => fail(errorText(e)))}
              >
                安装 GitHub CLI
              </Button>
            )}
            {busy && auth.device && <small role="status">正在核对 GitHub 身份…</small>}
          </div>
          {(!auth.device || auth.cli) && (
            <details open={!auth.cli || !!error} className="login-guide">
              <summary>{auth.cli ? '第一次使用 GitHub CLI？' : '如何登录'}</summary>
              <p>安装 GitHub CLI 后，在终端运行以下命令并按提示登录。</p>
              <code>gh auth login --hostname github.com</code>
              <p>{auth.cli ? '完成后返回这里，点击上方登录按钮。' : '完成后请重新启动 JAgent。'}</p>
            </details>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="access-error">
          {error}
        </p>
      )}
      <div className="access-note">
        <Icon name="lock" />
        仅核对 GitHub 身份。工作区和模型密钥保存在这台电脑上。
      </div>
    </section>
  )
}

export function AccessGate({
  identity,
  connected,
}: {
  identity: IdentityState
  connected: (runtime: Runtime) => void
}) {
  const [account, signedIn] = useState(identity.account)
  return (
    <main className="access-gate" data-access={account ? 'provider' : 'login'}>
      <div className="access-drag draggable">
        <Brand />
        <span>Desktop</span>
      </div>
      <Constellation />
      <div className="access-side">
        <div className="access-column">
          <div className="access-steps" aria-label="首次使用">
            <span aria-current={!account ? 'step' : undefined} className={account ? 'step-complete' : ''}>
              <i>{account ? <Icon name="check" size={13} /> : 1}</i>登录账号
            </span>
            <b />
            <span aria-current={account ? 'step' : undefined}>
              <i>2</i>连接模型
            </span>
          </div>
          {account ? (
            <ProviderSetup account={account} connected={connected} />
          ) : (
            <Login initial={identity} signedIn={signedIn} />
          )}
        </div>
      </div>
    </main>
  )
}
