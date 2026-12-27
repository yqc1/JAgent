import { useState } from 'react'
import { api, useDesk } from './controller'
import { Button, errorText, Icon, Pill } from './ui'

export function Account() {
  const { identity, working } = useDesk()
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [error, fail] = useState('')
  const account = identity?.account
  if (!account) return null
  async function signOut() {
    setBusy(true)
    try {
      await api.identity('disconnect')
    } catch (e) {
      fail(errorText(e))
      setBusy(false)
    }
  }
  return (
    <section className="account-box stack gap10" aria-label="GitHub 身份">
      <div className="split">
        <b className="r gap6">
          <Icon name="person" />@{account.login}
        </b>
        <Pill tone="green">已登录</Pill>
      </div>
      <small>
        {account.via === 'cli' ? 'GitHub CLI' : account.via === 'web' ? 'GitHub 网页授权' : 'GitHub 设备授权'}{' '}
        · #{account.id}
      </small>
      {confirm ? (
        <>
          <small>
            {working ? '退出将中断桌面端正在执行的任务。' : ''}
            未发送的草稿会被清空，已保存的模型和工作区会留在本机。确定要退出吗？
          </small>
          <div className="r gap10">
            <Button disabled={busy} onClick={() => setConfirm(false)}>
              取消
            </Button>
            <Button className="danger" disabled={busy} onClick={signOut}>
              确认退出
            </Button>
          </div>
        </>
      ) : (
        <div className="split gap10">
          <small>退出 JAgent 不会退出 GitHub。</small>
          <Button onClick={() => setConfirm(true)}>退出登录</Button>
        </div>
      )}
      {error && (
        <small className="red" role="alert">
          {error}
        </small>
      )}
    </section>
  )
}
