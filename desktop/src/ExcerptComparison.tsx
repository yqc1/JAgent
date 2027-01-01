import { useLayoutEffect, useRef } from 'react'
import { revealStart } from './handoff'
import { Hit } from './ui'
import './styles/memory.css'

export function ExcerptComparison({
  text,
  left,
  right,
  marker,
  original,
  context = '启动输入',
}: {
  text: string
  left: number
  right: number
  marker: string
  original: boolean
  context?: string
}) {
  const mark = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    revealStart(mark.current, 72)
  }, [original, left, right, text])
  return (
    <div className="stack gap8 file-comparison">
      <div className="split">
        <small>{original ? '高亮部分已从' + context + '中省略' : '分隔标记取自' + context}</small>
        <Hit className="textbtn" icon="search" size={14} onClick={() => revealStart(mark.current, 72)}>
          定位省略处
        </Hit>
      </div>
      <pre className="wrap code-card" tabIndex={0}>
        {text.slice(0, left)}
        <mark ref={mark}>{original ? text.slice(left, right) : marker}</mark>
        {text.slice(right)}
      </pre>
    </div>
  )
}
