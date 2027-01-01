import { useState } from 'react'
import { audienceChanges, type Recipient } from '../../sdk/shared/broadcast'
import { useDesk } from './controller'
import { Button, Face, Hit, Modal, Pill } from './ui'

export function Broadcast({
  current,
  previous,
  remember,
}: {
  current: Recipient[]
  previous?: Recipient[]
  remember: (list: Recipient[]) => void
}) {
  const { library, label } = useDesk()
  const [view, setView] = useState<Recipient[]>()
  const { added, removed, changed } = audienceChanges(previous, current)
  const updated = audienceChanges(view, current).changed
  const close = () => setView(undefined)
  function row(member: Recipient, removed = false) {
    const fresh = added.includes(member)
    return (
      <li key={member.id + ':' + member.agent + ':' + member.revision} className="r gap12">
        <Face roles={library.roles} id={member.agent} size={30} />
        <span className="stack tight grow">
          <b className="wrap">{member.title}</b>
          <small className="wrap">
            {member.revision ? member.id + ' · v' + member.revision + ' · ' + label(member.agent) : '主协调'}
          </small>
        </span>
        {removed ? <Pill tone="gray">移出</Pill> : fresh && <Pill tone="green">新增</Pill>}
      </li>
    )
  }
  return (
    <>
      <Hit
        aria-label={changed ? '核对广播名单' : '查看广播名单'}
        className="textbtn"
        icon="users"
        size={14}
        onClick={() => {
          if (!previous) remember(current)
          setView(current)
        }}
      >
        {changed ? '核对名单' : '广播 ' + current.length}
      </Hit>
      {view && (
        <Modal
          title="广播收件人"
          icon="users"
          subtitle={current.length + ' 位'}
          close={close}
          footer={
            <>
              <Button onClick={close}>{changed ? '返回草稿' : '关闭名单'}</Button>
              {updated ? (
                <Button className="primary" onClick={() => setView(current)}>
                  重新核对
                </Button>
              ) : (
                changed && (
                  <Button
                    className="primary"
                    onClick={() => {
                      remember(current)
                      close()
                    }}
                  >
                    确认新名单
                  </Button>
                )
              )}
            </>
          }
        >
          <div className="jbody box-scroll broadcast-list">
            {updated && (
              <p role="alert" className="amber">
                核对期间名单再次变化，请重新核对。
              </p>
            )}
            <p>
              {changed ? '确认后可继续编辑，消息需要另行发送。' : '广播会发给主协调和开放团队通信的任务。'}
            </p>
            {changed && (
              <>
                <ul>
                  {added.map((item) => row(item))}
                  {removed.map((item) => row(item, true))}
                </ul>
                <h3>继续接收</h3>
              </>
            )}
            <ul>{current.filter((item) => !added.includes(item)).map((item) => row(item))}</ul>
          </div>
        </Modal>
      )}
    </>
  )
}
