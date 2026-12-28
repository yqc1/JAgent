import { createElement, useMemo, useState, type ReactNode } from 'react'
import { parseAnswer, type Fragment } from '../../sdk/shared/text'
import { useDesk } from './controller'
import { IB } from './ui'
import { AgentArt } from './AgentArt'
import '../../sdk/shared/prose.css'

function render(part: Fragment, index: number): ReactNode {
  return typeof part === 'string' ? part : createElement(part.tag, { key: index }, part.children.map(render))
}

export function FormattedAnswer({ text }: { text: string }) {
  const formatted = useMemo(() => parseAnswer(text).map(render), [text])
  return <div className="result-copy jagent-prose">{formatted}</div>
}

export function Answer({ text, author = 'JAgent' }: { text: string; author?: string }) {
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
      </div>
      {raw ? <pre className="wrap result-copy">{text}</pre> : <FormattedAnswer text={text} />}
    </div>
  )
}
