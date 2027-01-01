import { useLayoutEffect, useRef, useState } from 'react'
import type { KnowledgeResponse } from '../../../sdk/shared/knowledge'
import { useDesk } from '../controller'
import { Button, Hit, Modal, errorText } from '../ui'
import { Banner, Chip } from './common'
import type { WikiReceipt } from './receipt'

export type ReuseTarget = { session: string; model: string; blocked: string; focus: () => void }
type Preview = Extract<KnowledgeResponse['recheck'], { state: 'current' }>

export function ReuseWiki({
  receipt,
  target,
  onStale,
}: {
  receipt: WikiReceipt
  target: ReuseTarget
  onStale: (state: 'changed' | 'unavailable') => void
}) {
  const { knowledge, modelName, toast, health } = useDesk()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState('')
  const request = useRef(0)
  // Closing, changing model or leaving this session must cancel a pending confirmation.
  useLayoutEffect(
    () => () => {
      request.current++
    },
    [],
  )
  function close() {
    request.current++
    setBusy(false)
    setOpen(false)
    setPreview(undefined)
    setError('')
  }
  const model = modelName(target.model)
  const provider = health.backend?.models.find((m) => m.alias === target.model)?.provider
  async function check(reviewed?: Preview) {
    if (target.blocked) return toast(target.blocked, true)
    if (busy) return
    const id = ++request.current
    setOpen(true)
    setBusy(true)
    try {
      const result = await knowledge.call('recheck', receipt)
      if (id !== request.current) return
      if (result.state !== 'current') {
        close()
        onStale(result.state)
        return toast(
          result.state === 'changed'
            ? '词条或依据已更新，请到知识库核对现行版本。草稿已保留。'
            : '原词条或依据不可用，未添加引用。草稿已保留。',
          true,
        )
      }
      if (!reviewed) {
        setPreview(result)
        return
      }
      const { library, context } = result
      if (reviewed.library.revision !== library.revision) {
        setPreview(result)
        setError('知识库刚刚发生变化，已重新读取。请再次核对。')
        return
      }
      knowledge.attach({
        session: target.session,
        label: context.title + ' · v' + context.version,
        details: library.name + ' · ' + model,
        scope: {
          library: library.id,
          page: receipt.page,
          revision: library.revision,
          model: target.model,
          confirm: true,
        },
      })
      close()
      target.focus()
    } catch (e) {
      if (id !== request.current) return
      setPreview(undefined)
      setError(errorText(e))
    } finally {
      if (id === request.current) setBusy(false)
    }
  }
  return (
    <>
      <Hit
        icon="book"
        title={target.blocked || '核对这份 Wiki 的当前版本和用途'}
        onClick={() => void check()}
      >
        再次引用
      </Hit>
      {open && (
        <Modal
          title="再次引用 · 仅本轮"
          icon="book"
          className="kb-modal"
          close={close}
          footer={
            <>
              <Button onClick={close}>取消</Button>
              <Button className="primary" disabled={!preview || busy} onClick={() => void check(preview)}>
                {busy ? '正在核对…' : '带回会话'}
              </Button>
            </>
          }
        >
          <div className="kb-stack">
            {error && <Banner tone="warn">{error}</Banner>}
            {preview && (
              <>
                <div className="kb-row">
                  <h2>{preview.context.title}</h2>
                  <Chip color="green">v{preview.context.version}</Chip>
                </div>
                <small>
                  {preview.library.name} · {preview.context.purpose || '未限定用途'}
                </small>
                <pre>{preview.context.wiki}</pre>
                {preview.context.evidence.map((part) => (
                  <div key={part.ref} className="kb-stack">
                    <b>
                      [{part.number}] {part.path} · L{part.start}–{part.end}
                    </b>
                    <blockquote>{part.text}</blockquote>
                  </div>
                ))}
                <Banner>
                  目标模型 · {provider && provider + ' · '}
                  {model}
                  <br />
                  发送后仅主 Agent 收到本轮问题、词条和所列引文。不会带入上轮问答或人工备注。
                </Banner>
              </>
            )}
            {!preview && busy && <p role="status">正在本机核对版本和引用权限…</p>}
          </div>
        </Modal>
      )}
    </>
  )
}
