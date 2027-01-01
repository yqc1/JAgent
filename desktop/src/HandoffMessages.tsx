import { useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import type { Handoff, Post, Task } from '../shared/contracts'
import { useDesk } from './controller'
import { dispatchPost, excerptFor, revealStart } from './handoff'
import { memoryQuote, quotable } from './memory-drafts'
import { Button, Hit, Icon, time } from './ui'

type Source = 'original' | 'excerpt' | 'omitted'
type Quote = { draft: string; append: (id: string, next: string) => void }

function selectedText(input: HTMLTextAreaElement) {
  return input.value.slice(input.selectionStart, input.selectionEnd)
}

function QuoteAction({
  quote,
  post,
  original,
}: {
  quote: Quote
  post: Post
  original: RefObject<HTMLParagraphElement | null>
}) {
  const { toast } = useDesk()
  const [picked, setPicked] = useState<string>()
  const picker = useRef<HTMLTextAreaElement>(null)
  const picking = picked !== undefined
  useLayoutEffect(() => {
    const el = picker.current
    if (!el || !picking) return
    // Read-only selection can also change without a key or pointer event.
    const sync = () => setPicked(selectedText(el))
    el.addEventListener('select', sync)
    el.addEventListener('selectionchange', sync)
    return () => {
      el.removeEventListener('select', sync)
      el.removeEventListener('selectionchange', sync)
    }
  }, [picking])
  function add() {
    const selection = window.getSelection()
    const range =
      selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0) : undefined
    if (range && !original.current?.contains(range.commonAncestorContainer)) {
      toast('请只选中这条原消息里的文字。', true)
      return
    }
    const result = memoryQuote(quote.draft, post, range?.toString())
    if (result.next) {
      selection?.removeAllRanges()
      quote.append(post.id, result.next)
    } else if (result.over) {
      setPicked('')
    } else if (result.error) toast(result.error, true)
  }
  if (picked === undefined)
    return (
      <Hit
        className="textbtn"
        icon="pin"
        size={13}
        title="追加原消息或选中的原文，保存记忆后生效"
        onMouseDown={(e) => {
          if (!window.getSelection()?.isCollapsed) e.preventDefault()
        }}
        onClick={add}
      >
        补到记忆草稿
      </Hit>
    )
  const result = memoryQuote(quote.draft, post, picked)
  return (
    <div className="quote-picker stack gap6">
      <small>原文较长，请选取要补入的文字，最多 {result.available} 个字符。</small>
      <textarea
        ref={picker}
        className="jinput"
        rows={4}
        autoFocus
        readOnly
        aria-label={'从 ' + post.id + ' 选取原文'}
        value={post.text}
      />
      <small role="status">
        {picked && result.error ? result.error : '已选 ' + picked.trim().length + ' 个字符'}
      </small>
      {result.next && <p className="quote-preview wrap">{picked.trim()}</p>}
      <div className="r gap6 wrap">
        <Button
          className="tonal"
          disabled={!result.next}
          onClick={() => {
            const live = picker.current && selectedText(picker.current)
            if (live !== picked) {
              setPicked(live ?? '')
              return
            }
            if (result.next) {
              setPicked(undefined)
              quote.append(post.id, result.next)
            }
          }}
        >
          补入所选文字
        </Button>
        <Button className="textbtn" onClick={() => setPicked(undefined)}>
          取消选取
        </Button>
      </div>
    </div>
  )
}
function MessageSource({
  receipt,
  post,
  kind,
  task,
  quote,
}: {
  receipt: Handoff
  post: Post
  kind: Source
  task: Task
  quote?: Quote
}) {
  const { label, showPost } = useDesk()
  const excerpt = kind === 'excerpt' ? excerptFor(receipt, post) : undefined
  const missing = useRef<HTMLElement>(null)
  const original = useRef<HTMLParagraphElement>(null)
  const cut = excerpt && excerpt.left < excerpt.right ? excerpt : undefined
  const title = kind === 'excerpt' ? '查看摘录来源' : kind === 'omitted' ? '未带入' : '查看原消息'
  return (
    <details className="handoff-post">
      <summary>
        {label(post.from.agent)} · {time(post.at, true)} · {post.id} · {title}
        <span className="clip">{post.text.split('\n', 1)[0]}</span>
      </summary>
      <div className="handoff-body">
        {kind === 'excerpt' &&
          (excerpt === undefined ? (
            <small>这次交接没有记录摘录范围，仅显示原消息。</small>
          ) : !cut ? (
            <small>这条摘录保留了完整文字。</small>
          ) : (
            <div className="handoff-excerpt">
              <strong>带入任务的文字</strong>
              <p className="wrap">
                <span>{excerpt.sent}</span>
              </p>
            </div>
          ))}
        {kind === 'omitted' && <small>这条消息没有放入本次任务的启动输入。</small>}
        {cut && (
          <div className="split">
            <small>原消息</small>
            <Hit className="textbtn" onClick={() => revealStart(missing.current)}>
              定位未带入的 {cut.right - cut.left} 个字符
            </Hit>
          </div>
        )}
        <p className="wrap handoff-original" ref={original}>
          {cut ? (
            <>
              {post.text.slice(0, cut.left)}
              <mark ref={missing}>{post.text.slice(cut.left, cut.right)}</mark>
              {post.text.slice(cut.right)}
            </>
          ) : (
            <span>{post.text}</span>
          )}
        </p>
        <div className="handoff-actions r wrap gap10">
          {quote && (kind === 'omitted' || cut) && quotable(post) && (
            <QuoteAction {...{ quote, post, original }} />
          )}
          <Hit className="textbtn" icon="out" size={13} onClick={() => showPost(post.id, task.id)}>
            在通信中心查看 {post.id}
          </Hit>
        </div>
      </div>
    </details>
  )
}

export function HandoffMessages({ task, receipt, quote }: { task: Task; receipt: Handoff; quote?: Quote }) {
  const { board } = useDesk()
  const [expanded, setExpanded] = useState(false)
  const posts = useMemo(() => new Map(board.messages.map((m) => [m.id, m])), [board.messages])
  const omitted = receipt.omittedMessages ?? []
  function source(id: string, kind: Source) {
    const post = dispatchPost(posts, task, id)
    return post ? (
      <MessageSource key={id} {...{ receipt, post, kind, task, quote }} />
    ) : (
      <small key={id}>{id} · 原消息不可用</small>
    )
  }
  if (!receipt.memory.length && !receipt.messages.length && !receipt.omitted) return null
  return (
    <>
      <b>消息来源</b>
      {receipt.omitted > 0 &&
        (omitted.length ? (
          <div className="handoff-skipped stack gap8">
            <Hit className="split" aria-expanded={expanded} onClick={() => setExpanded((v) => !v)}>
              <span>
                {expanded ? '收起' : '查看'}
                {omitted.length < receipt.omitted ? '最近' : ''}未带入的 {omitted.length} 条消息
              </span>
              <Icon name={expanded ? 'down' : 'right'} size={14} />
            </Hit>
            {expanded && (
              <>
                {omitted.length < receipt.omitted && (
                  <small>
                    仅记录最近 {omitted.length} 条，另有 {receipt.omitted - omitted.length} 条未保留编号。
                  </small>
                )}
                {omitted.map((id) => source(id, 'omitted'))}
              </>
            )}
          </div>
        ) : (
          <small>当时只记录了未带入的数量，无法定位原消息。</small>
        ))}
      {receipt.memory.map((id) => source(id, 'excerpt'))}
      {receipt.messages.map((id) => source(id, 'original'))}
    </>
  )
}
