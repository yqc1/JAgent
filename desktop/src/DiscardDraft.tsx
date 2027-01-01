import { useState } from 'react'
import { Button, Hit, Modal } from './ui'

export function DiscardDraft({ name, discard }: { name: string; discard: () => void }) {
  const [confirm, setConfirm] = useState(false)
  return (
    <>
      <Hit className="textbtn" onClick={() => setConfirm(true)}>
        丢弃旧草稿
      </Hit>
      {confirm && (
        <Modal
          title="丢弃这份旧草稿？"
          icon="triangle"
          close={() => setConfirm(false)}
          footer={
            <>
              <Button data-initial-focus onClick={() => setConfirm(false)}>
                取消
              </Button>
              <Button
                className="primary"
                onClick={() => {
                  setConfirm(false)
                  discard()
                }}
              >
                确认丢弃
              </Button>
            </>
          }
        >
          <div className="jbody stack gap10">
            <b className="wrap">{name}</b>
            <p>仅丢弃当前窗口中的这份草稿。已发送的消息、原始文件和已保存的记忆都会保留。</p>
          </div>
        </Modal>
      )}
    </>
  )
}
