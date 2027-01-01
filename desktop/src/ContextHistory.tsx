import { useRef, useState } from 'react'
import type { HistoryReduction, Session, TurnReceipt } from '../shared/contracts'
import {
  historySummary,
  questionLabel,
  restoreQuestion,
  retainedAnswer,
  verifiedReduction,
  type PriorQuestion,
} from './compaction'
import { Button, Hit, Icon, Modal, Options, Select } from './ui'
import { ExcerptComparison } from './ExcerptComparison'

type Props = {
  questions: PriorQuestion[]
  draft: string
  blocked?: string
  append: (text: string) => string | undefined
}

export function ContextHistory({
  receipt,
  messages,
  ...props
}: Props & { receipt: TurnReceipt; messages: Session['messages'] }) {
  const [open, setOpen] = useState(false)
  const change = verifiedReduction(props.questions, receipt)
  if (!change) return null
  return (
    <>
      <Hit
        className="history-notice"
        icon="clock"
        size={14}
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        <span>本轮上下文 · {historySummary(change, props.questions[change.availableTurns - 1].turn)}</span>
        <Icon name="right" size={14} />
      </Hit>
      {open && (
        <HistoryReview
          {...props}
          change={change}
          answer={retainedAnswer(messages, props.questions, receipt)}
          close={() => setOpen(false)}
        />
      )}
    </>
  )
}

function HistoryReview({
  questions,
  change,
  answer,
  draft,
  blocked,
  append,
  close,
}: Props & {
  change: HistoryReduction
  answer: ReturnType<typeof retainedAnswer>
  close: () => void
}) {
  const { availableTurns: before, retainedTurns: kept, omittedToolResults: tools, lastAnswerExcerpt } = change
  const omitted = before - kept
  const [selected, select] = useState(answer || !omitted ? before - 1 : omitted - 1)
  const [view, setView] = useState<'excerpt' | 'original'>('excerpt')
  const [part, setPart] = useState('')
  const [edits, edit] = useState<Record<number, string>>({})
  const field = useRef<HTMLTextAreaElement>(null)
  const [error, setError] = useState<string>()
  const item = questions[selected]
  const missing = selected < omitted
  const copy = edits[item.first] ?? item.text
  const proposal = restoreQuestion(draft, part || copy)
  const problem = blocked || proposal.error || error
  function update(value: string) {
    edit((previous) => ({ ...previous, [item.first]: value }))
    setPart('')
    setError(undefined)
  }
  function selection() {
    const el = field.current
    return el?.value.slice(el.selectionStart, el.selectionEnd) ?? ''
  }
  function insert() {
    if (!missing || problem || !proposal.text) return
    // Never append a whole question if the live selection changed before
    // the browser's selection event reached React.
    const actual = selection()
    if (part !== actual) {
      setPart(actual)
      return
    }
    const reason = append(proposal.text)
    if (reason) setError(reason)
    else close()
  }
  return (
    <Modal
      title="本轮上下文"
      icon="clock"
      close={close}
      className={answer ? 'history-review wide-dialog' : 'history-review'}
      footer={
        <>
          <Button className="ghost" onClick={close}>
            返回会话
          </Button>
          {missing && (
            <Button icon="add" className="primary" disabled={!!problem} onClick={insert}>
              {part ? '将所选文字补到草稿' : '补到草稿'}
            </Button>
          )}
        </>
      }
    >
      <div className="jbody box-scroll stack gap12">
        <div className="history-totals">
          <b>{kept ? '带入最近 ' + kept + ' 轮可用对话' : '未带入历史对话'}</b>
          {!!omitted && <span>较早的 {omitted} 轮未带入</span>}
        </div>
        <div className="history-notes">
          {lastAnswerExcerpt && (
            <div>第 {questions[before - 1].turn} 轮的提问完整保留，回答只带入开头和结尾。</div>
          )}
          {lastAnswerExcerpt && !answer && <div>这次记录缺少可核对的截取位置。</div>}
          {!!tools && <div>共省略 {tools} 条历史工具结果。</div>}
          <div>会话原文仍在。仅授权一次的资料和相关问答不计入这里。</div>
        </div>
        <div className="history-picker stack gap8">
          <div className="split">
            <b>之前的提问</b>
            {missing && copy !== item.text && (
              <Button className="textbtn small" onClick={() => update(item.text)}>
                恢复原文
              </Button>
            )}
          </div>
          <Select
            label="查看历史提问"
            value={String(selected)}
            items={questions
              .slice(0, before)
              .map(
                (q, i) =>
                  [
                    String(i),
                    '第 ' +
                      q.turn +
                      ' 轮 · ' +
                      (i < omitted
                        ? '未带入'
                        : lastAnswerExcerpt && i === before - 1
                          ? '提问已带入，回答为摘录'
                          : '已带入') +
                      ' · ' +
                      questionLabel(q.text),
                  ] as const,
              )}
            change={(value) => {
              select(Number(value))
              setView('excerpt')
              setPart('')
              setError(undefined)
            }}
          />
          <textarea
            ref={field}
            key={item.first}
            className="jinput"
            readOnly={!missing}
            maxLength={128000}
            value={copy}
            aria-label={missing ? '待补入的文字' : '提问原文'}
            onChange={(e) => update(e.currentTarget.value)}
            onSelect={() => {
              setPart(selection())
              setError(undefined)
            }}
          />
          {missing && (
            <div className="history-hint" role="status">
              {problem || '可编辑副本或选中部分文字。原对话不变，不会自动发送。'}
            </div>
          )}
        </div>
        {answer && selected === before - 1 && (
          <div className="history-answer stack gap8">
            <div className="split wrap gap8">
              <Options
                label="回答对照"
                items={[
                  ['excerpt', '带入的回答'],
                  ['original', '完整回答'],
                ]}
                value={view}
                change={setView}
              />
              <small>
                第 {questions[before - 1].turn} 轮 · 省略 {(answer.right - answer.left).toLocaleString()} 字符
              </small>
            </div>
            <ExcerptComparison {...answer} original={view === 'original'} context="本轮上下文" />
          </div>
        )}
      </div>
    </Modal>
  )
}
