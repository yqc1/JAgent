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
function Approval({
  pending,
  run,
  opened,
}: {
  pending: NonNullable<IdentityState['pending']>
  run: (action: IdentityAction) => void
  opened: boolean
}) {
  const [now, time] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => time(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const remaining = Math.max(0, Math.ceil((pending.expiresAt - now) / 1000))
  const duration = Math.floor(remaining / 60) + ':' + String(remaining % 60).padStart(2, '0')
  const device = pending.via !== 'web'
  return (
    <div className="access-actions">
      {device && pending.userCode ? (
        <>
          <code aria-label="设备验证码" className="login-code">
            {pending.userCode}
          </code>
          <Button className="primary" icon="out" onClick={() => run('copy-open')}>
            复制并打开 GitHub
          </Button>
          <Button className="tonal" onClick={() => run('open')}>
            只打开验证页
          </Button>
        </>
      ) : !device ? (
        <Button className="tonal" icon="out" onClick={() => run('open')}>
          重新打开 GitHub
        </Button>
      ) : null}
      <div className="login-status">
        <i />
        <span role="status">
          {device && !pending.userCode
            ? '正在向 GitHub 申请验证码…'
            : opened
              ? '请在浏览器完成授权，桌面端将自动继续'
              : '正在等待 GitHub 授权'}
        </span>
        {(!device || pending.userCode) && <time aria-label="登录剩余时间">{duration}</time>}
      </div>
      <Button className="ghost" onClick={() => run('cancel')}>
        取消登录
      </Button>
    </div>
  )
}

function Login({ initial, signedIn }: { initial: IdentityState; signedIn: (account: Account) => void }) {
  const [auth, setAuth] = useState(initial)
  const [busy, work] = useState<IdentityAction>()
  const [error, fail] = useState('')
  const [consent, showConsent] = useState(false)
  const [opened, markOpened] = useState(false)
  const sequence = useRef(0)
  const pending = auth.pending
  const codeLogin = pending && pending.via !== 'web'
  async function run(action: IdentityAction) {
    if (action === 'open' || action === 'copy-open') {
      const id = sequence.current
      fail('')
      try {
        await api.identity(action)
        if (id === sequence.current) markOpened(true)
      } catch (error) {
        if (id === sequence.current) fail(errorText(error))
      }
      return
    }
    const id = ++sequence.current
    if (action !== 'poll') {
      work(action)
      markOpened(action === 'web')
      fail('')
      showConsent(false)
    }
    try {
      const state = await api.identity(action)
      if (id !== sequence.current) return
      if (state.account) signedIn(state.account)
      else setAuth(state)
    } catch (e) {
      if (id !== sequence.current) return
      fail(errorText(e))
      const state = await api.identity('current').catch(() => null)
      if (id === sequence.current && state) {
        if (state.account) signedIn(state.account)
        else setAuth(state)
      }
    } finally {
      if (id === sequence.current) work(undefined)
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
  const start = () => {
    fail('')
    if (auth.web) void run('web')
    else if (auth.device) void run('device')
    else showConsent(true)
  }
  const note = consent
    ? 'GitHub CLI 会在本机保存登录并切换当前账号。JAgent 只读取公开用户名和编号。'
    : codeLogin
      ? '只在 github.com/login/device 输入本次验证码，请勿发给他人。'
      : pending
        ? '授权完成后可关闭浏览器标签页。'
        : '你的 API Key 由系统加密，保存在本机。'
  return (
    <section aria-label="登录 JAgent" className="access-form login-form">
      <header>
        <h1>
          {pending
            ? codeLogin
              ? '验证这台设备'
              : '在浏览器中继续'
            : consent
              ? '通过 GitHub CLI 授权'
              : '登录 JAgent'}
        </h1>
        <p>
          {pending
            ? codeLogin
              ? pending.via === 'cli-web'
                ? '粘贴下方验证码，核对应用名为 GitHub CLI。'
                : '在 GitHub 验证页输入下方验证码，并核对应用名称。'
              : '请在 GitHub 确认账号和应用名称，完成后自动连接。'
            : consent
              ? '此版本使用 GitHub 官方工具进行网页授权。无需打开终端。'
              : '使用 GitHub 账号登录，下一步连接你的模型。'}
        </p>
      </header>
      {pending ? (
        <Approval pending={pending} run={run} opened={opened} />
      ) : consent ? (
        <div className="access-actions">
          <div className="login-scope">
            <strong>先核对授权范围</strong>
            <p>
              GitHub CLI 会申请仓库读写、读取组织信息和管理 Gist 的权限。这些权限超出身份验证所需。请在 GitHub
              确认后再授权。
            </p>
          </div>
          <Button className="github-primary" onClick={() => run('cli-web')}>
            <GitHubMark />
            获取网页授权码
          </Button>
          <Button className="ghost" onClick={() => showConsent(false)}>
            返回
          </Button>
        </div>
      ) : (
        <>
          <div className="access-actions">
            {auth.web || auth.device || auth.cli ? (
              <Button className="github-primary" disabled={!!busy} onClick={start}>
                <GitHubMark />
                {busy === 'web' || busy === 'device' ? '正在连接 GitHub…' : '通过 GitHub 网页登录'}
              </Button>
            ) : (
              <Button
                icon="out"
                className="github-primary"
                onClick={() => void api.cliGuide().catch((e) => fail(errorText(e)))}
              >
                安装 GitHub CLI
              </Button>
            )}
            {auth.cli && (
              <Button
                className="github-local"
                aria-label="使用 GitHub CLI 登录"
                aria-describedby="cli-description"
                disabled={!!busy}
                onClick={() => run('cli')}
              >
                <Icon name="terminal" size={19} />
                <span>
                  {busy === 'cli' ? '正在核对账号…' : '使用 GitHub CLI 登录'}
                  <small id="cli-description">沿用这台电脑上已登录的账号</small>
                </span>
                <Icon name="right" size={16} />
              </Button>
            )}
            {auth.web && auth.device && (
              <Button className="ghost" disabled={!!busy} onClick={() => run('device')}>
                使用设备验证码
              </Button>
            )}
            {busy && busy !== 'cancel' && (
              <Button className="ghost" onClick={() => run('cancel')}>
                取消登录
              </Button>
            )}
          </div>
          {!auth.web && !auth.cli && !auth.device && (
            <p className="login-tip">
              当前安装缺少登录组件。安装 GitHub CLI 后重启 JAgent，即可在浏览器授权。
            </p>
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
        {note}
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
      <div className="access-drag draggable" aria-hidden="true" />
      <div className="access-surface">
        <div className="access-brand">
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
      </div>
    </main>
  )
}
