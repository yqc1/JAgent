import { useState } from 'react'
import { trainingSites, type PageKind } from '../../shared/web-employee'
import type { WebSession } from './session'
import { Button, Icon } from '../ui'

export const places = { source: '来源', target: '目标' }
export function WindowLink({
  session,
  kind,
  start,
  onReopen,
}: {
  session: WebSession
  kind: PageKind
  start: string
  onReopen?: () => void
}) {
  const opened = session.opened[kind] === start
  const [replacing, confirm] = useState(false)
  function reopen() {
    if (opened && start !== trainingSites[kind] && !replacing) {
      confirm(true)
      return
    }
    confirm(false)
    void session.run(async () => {
      onReopen?.()
      await session.open(kind, start)
    })
  }
  if (replacing && opened)
    return (
      <div className="web-address r gap10" role="alert">
        <span className="grow">重开将关闭原网页，未提交的内容可能丢失。</span>
        <Button className="small ghost" onClick={() => confirm(false)}>
          保留网页
        </Button>
        <Button className="small tonal" disabled={session.busy} onClick={reopen}>
          确认重开
        </Button>
      </div>
    )
  return (
    <div className="web-address r gap10">
      <Icon name="lock" />
      <div className="grow stack tight">
        <b>{places[kind]}系统</b>
        <small className="wrap">{new URL(start).host}</small>
      </div>
      {opened && (
        <Button className="small ghost" disabled={session.busy} onClick={() => session.show(kind, start)}>
          查看网页
        </Button>
      )}
      <Button className="small tonal" disabled={session.busy} onClick={reopen}>
        {opened ? '重新打开' : '打开' + places[kind] + '系统'}
      </Button>
    </div>
  )
}
