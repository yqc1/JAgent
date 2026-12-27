import { useEffect, useRef, useState } from 'react'
import type { IdentityAction } from '../shared/identity'
import { api, useDesk } from './controller'
import { Button, errorText, Icon, Pill } from './ui'

export function Account() {
  const { identity, setIdentity } = useDesk()
  const [busy, work] = useState(false)
  const [error, fail] = useState('')
  const serial = useRef(0)
  const pending = identity?.pending
  const account = identity?.account
  async function run(action: IdentityAction) {
    if (action === 'open') {
      await api.identity('open').catch((e) => fail(errorText(e)))
      return
    }
    const id = ++serial.current
    if (action !== 'poll') work(true)
    fail('')
    try {
      const state = await api.identity(action)
      if (id === serial.current) setIdentity(state)
    } catch (e) {
      if (id === serial.current) {
        fail(errorText(e))
        const current = await api.identity('current')
        if (id === serial.current) setIdentity(current)
      }
    } finally {
      if (id === serial.current) work(false)
    }
  }
  useEffect(() => {
    if (!pending) return
    const timeout = setTimeout(
      () => void run('poll'),
      Math.max(100, Math.min(pending.expiresAt, pending.nextPoll) - Date.now() + 50),
    )
    return () => clearTimeout(timeout)
  }, [pending])
  useEffect(
    () => () => {
      serial.current++
      void api
        .identity('cancel')
        .then(setIdentity)
        .catch(() => {})
    },
    [setIdentity],
  )
  if (!identity) return null
  return (
    <section className="account-box stack gap10" aria-label="GitHub 身份">
      <div className="split">
        <b className="r gap6">
          <Icon name="person" />
          GitHub 身份
        </b>
        <Pill tone={account ? 'green' : 'gray'}>
          {account ? '本次会话已连接' : pending ? '等待授权' : '可选'}
        </Pill>
      </div>
      {account ? (
        <div className="split">
          <span className="stack tight">
            <b>@{account.login}</b>
            <small>
              {account.via === 'cli' ? 'GitHub CLI' : 'GitHub 设备授权'} · #{account.id}
            </small>
          </span>
          <Button onClick={() => run('disconnect')} disabled={busy}>
            断开连接
          </Button>
        </div>
      ) : pending ? (
        <div className="stack gap10">
          <small>请在 github.com/login/device 确认应用名称，再输入下方验证码。不要将验证码发给别人。</small>
          <code className="device-code">{pending.userCode}</code>
          <div className="r wrap">
            <Button className="primary" icon="out" onClick={() => run('open')}>
              打开 GitHub 验证页
            </Button>
            <Button onClick={() => run('cancel')}>取消登录</Button>
          </div>
        </div>
      ) : (
        <>
          {(identity.device || identity.cli) && (
            <div className="r wrap">
              {identity.device && (
                <Button disabled={busy} className="primary" icon="out" onClick={() => run('device')}>
                  使用 GitHub 登录
                </Button>
              )}
              {identity.cli && (
                <Button disabled={busy} className="tonal" icon="terminal" onClick={() => run('cli')}>
                  连接 GitHub CLI 账号
                </Button>
              )}
            </div>
          )}
          {!identity.device && (
            <small>
              {identity.cli
                ? '使用本机已登录的 GitHub CLI。'
                : '本机未检测到 GitHub CLI。安装并登录后重启工作台即可连接。'}
              {identity.cli && ' 如未登录，请先运行 gh auth login。'}
            </small>
          )}
        </>
      )}
      {busy && <small role="status">正在核对身份…</small>}
      {error && (
        <small className="red" role="alert">
          {error}
        </small>
      )}
      <small>仅显示账号名和编号，关闭应用后清除。工作区数据留在原处，不会同步到 GitHub。</small>
      {account && (
        <small>
          断开只会清除本次连接。
          {account.via === 'cli'
            ? 'GitHub CLI 仍保持原登录状态。'
            : '如需撤销授权，请在 GitHub 的应用设置中操作。'}
        </small>
      )}
    </section>
  )
}
