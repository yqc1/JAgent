import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useDesk } from '../controller'
import { IB, Button, Modal, Hit, errorText } from '../ui'
import { Quote, Banner } from './common'
import type { Evidence } from '../../../sdk/shared/knowledge'
import type { ChatSource } from './desk'
import { wikiReceipt } from './receipt'
import { ReuseWiki, type ReuseTarget } from './Reuse'

const selectionWarning = '请只选中这条消息的正文，或取消选择后收录整条。'

// A rendered range can span several Markdown nodes and need not be a
// substring of the source. Never widen a non-empty selection to a full turn.
function selectedMessage(button: HTMLButtonElement, text: string, answer: boolean): ChatSource | undefined {
  const selection = button.ownerDocument.getSelection()
  if (!selection) return
  if (selection.isCollapsed) return { text, answer, excerpt: false }
  const body = button
    .closest(answer ? '.agent-chat' : '.kb-user-row')
    ?.querySelector(answer ? '.result-copy' : '.user-bubble')
  if (
    selection.rangeCount !== 1 ||
    !body?.contains(selection.anchorNode) ||
    !body.contains(selection.focusNode)
  )
    return
  const excerpt = selection.toString()
  if (excerpt.trim()) return { text: excerpt, answer, excerpt: true }
}

export function SaveMessage({ text, answer }: { text: string; answer: boolean }) {
  const { runtime, knowledge, toast, dismissToast } = useDesk()
  if (!runtime.personal || !text.trim()) return null
  return (
    <IB
      icon="book"
      label={answer ? '将回答保存为知识笔记' : '将消息存入知识库'}
      title="选中文字后可单独收录。没有选中文字时预览整条内容。"
      className="small kb-message-save"
      onPointerDown={(e) => {
        // Keep the range intact when the button would otherwise take focus.
        if (e.button === 0 && e.currentTarget.ownerDocument.getSelection()?.isCollapsed === false)
          e.preventDefault()
      }}
      onClick={(e) => {
        const message = selectedMessage(e.currentTarget, text, answer)
        if (!message) return toast(selectionWarning, true)
        dismissToast(selectionWarning)
        knowledge.open({ message })
      }}
    />
  )
}

export type CitationRenderer = (text: string) => ReactNode
export function MessageCitations({
  values,
  reuse,
  children,
}: {
  values?: string[]
  reuse?: ReuseTarget
  children: (cite?: CitationRenderer) => ReactNode
}) {
  const { knowledge, report } = useDesk()
  const row = useRef<HTMLDivElement>(null)
  const restore = useRef(false)
  useLayoutEffect(() => {
    if (!restore.current || !knowledge.attachment) return
    restore.current = false
    // Wait for the attachment to actually resize the reader. Keep the chosen
    // reply in view, even when it is far above the newest message.
    reuse?.focus()
    row.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
  }, [knowledge.attachment, reuse])
  const [hit, setHit] = useState<Evidence>()
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const key = values?.join('\n') ?? ''
  const entries = useMemo(() => key.split('\n').map((value) => value.split(':')), [key])
  const refs = entries.filter((parts) => parts[0] === 'knowledge')
  const article = entries.find((parts) => parts[0] === 'wiki')
  const summary = entries.find((parts) => parts[0] === 'summary')
  const receipt = reuse && wikiReceipt(values)
  useEffect(() => {
    let live = true
    setStatus('')
    setHit(undefined)
    setError('')
    if (!key) return
    const full = entries.filter((parts) => parts[0] === 'knowledge')
    const library = summary?.[1] ?? full[0]?.[1]
    if (!library) return
    void knowledge
      .call('status', {
        library,
        grant: summary?.[2],
        refs: full.map((parts) => parts[2]),
        page: article?.[2],
        version: article ? Number(article[3]) : undefined,
        activeVersion: article?.[4] ? Number(article[4]) : undefined,
      })
      .then((result) => {
        if (live) setStatus(result.state)
      })
      .catch(() => {
        if (live) setStatus('unavailable')
      })
    return () => {
      live = false
    }
  }, [key, entries, summary, article, knowledge.call])
  async function inspect(library: string, ref: string) {
    setError('')
    try {
      setHit(await knowledge.call('read', { library, ref }))
    } catch (e) {
      setError(errorText(e))
      report(e)
    }
  }
  if (!key) return children()
  if (!refs.length)
    return (
      <>
        {children()}
        <div className="kb-references">
          仅本轮 · 员工使用已授权摘要{status === 'unavailable' ? ' · 授权已失效' : ''}
        </div>
      </>
    )
  const annotate: CitationRenderer = (text) =>
    text.split(/(\[\d{1,3}\])/g).map((chunk, i) => {
      if (i % 2 === 0) return chunk
      const number = Number(chunk.slice(1, -1))
      const ref = refs[number - 1]
      if (!ref)
        return (
          <span key={i} className="kb-unknown" title="编号未匹配本轮资料">
            {chunk} 待核实
          </span>
        )
      return (
        <button
          key={i}
          type="button"
          className="kb-inline-ref"
          aria-label={'核对引用 ' + number}
          onClick={() => void inspect(ref[1], ref[2])}
        >
          {chunk}
        </button>
      )
    })
  return (
    <>
      {children(annotate)}
      <div className="kb-references" ref={row}>
        <span>本轮依据{article ? (article[4] ? ' · 按规则 v' : ' · Wiki v') + article[3] : ''}</span>
        {status === 'changed' && <small>依据已更新 · 保留原答复</small>}
        {status === 'unavailable' && <small>部分依据已失效或不可用</small>}
        {refs.map(([, library, ref], i) => (
          <Hit
            key={ref}
            onClick={() => void inspect(library, ref)}
            icon="link"
            aria-label={'查看原文 ' + (i + 1)}
          >
            {i + 1}
          </Hit>
        ))}
        {receipt && reuse && status !== 'unavailable' && status !== 'changed' && (
          <ReuseWiki
            key={JSON.stringify([key, reuse.session, reuse.model, reuse.blocked])}
            receipt={receipt}
            target={{
              ...reuse,
              focus: () => {
                restore.current = true
              },
            }}
            onStale={setStatus}
          />
        )}
        {error && <small>{error}</small>}
        {hit && (
          <Modal
            className="kb-modal"
            side="right"
            title="引用原文"
            close={() => setHit(undefined)}
            footer={<Button onClick={() => setHit(undefined)}>回到会话</Button>}
          >
            <div className="kb-stack">
              <h2>本轮依据</h2>
              {!hit.current && <Banner tone="warn">依据已更新，历史答复保持不变。</Banner>}
              <Quote hit={hit} />
              <small>
                {new Date(hit.collected).toLocaleString()} · {hit.pin}
              </small>
            </div>
          </Modal>
        )}
      </div>
    </>
  )
}
