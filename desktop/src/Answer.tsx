import { createElement, useMemo, useState, type ReactNode } from 'react'
import { parseAnswer, type Fragment } from '../../sdk/shared/text'
import { useDesk } from './controller'
import { IB } from './ui'
import { AgentArt } from './AgentArt'
import { SaveMessage, type CitationRenderer } from './knowledge/ChatKnowledge'
import '../../sdk/shared/prose.css'

function render(part: Fragment, index: number, cite?: CitationRenderer): ReactNode {
  if (typeof part === 'string') return cite ? cite(part) : part
  const annotate = part.tag === 'pre' || part.tag === 'code' ? undefined : cite
  return createElement(
    part.tag,
    { key: index, start: part.tag === 'ol' ? part.start : undefined },
    part.children.map((child, i) => render(child, i, annotate)),
  )
}

export function FormattedAnswer({ text, cite }: { text: string; cite?: CitationRenderer }) {
  const formatted = useMemo(() => parseAnswer(text).map((part, i) => render(part, i, cite)), [text, cite])
  return <div className="result-copy jagent-prose">{formatted}</div>
}

export function Answer({
  text,
  author = 'JAgent',
  cite,
}: {
  text: string
  author?: string
  cite?: CitationRenderer
}) {
  const { toast } = useDesk()
  const [raw, setRaw] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      toast('已复制回答')
    } catch {
      toast('无法写入剪贴板，请选中回答复制', true)
    }
  }
  return (
    <div className="agent-chat">
      <div className="r gap8 answer-actions">
        <AgentArt />
        <b>{author}</b>
        <span className="grow" />
        <IB
          icon={raw ? 'eye' : 'code'}
          className="small"
          label={raw ? '查看排版' : '查看原文'}
          aria-pressed={raw}
          onClick={() => setRaw(!raw)}
        />
        <IB icon="copy" className="small" label="复制回答" onClick={copy} />
        <SaveMessage text={text} answer />
      </div>
      {raw ? <pre className="wrap result-copy">{text}</pre> : <FormattedAnswer text={text} cite={cite} />}
    </div>
  )
}
