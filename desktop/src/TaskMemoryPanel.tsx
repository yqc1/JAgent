import { useLayoutEffect, useRef, useState } from 'react'
import type { Task } from '../shared/contracts'
import { useDesk } from './controller'
import { memoryKey, memoryLimit, memoryStamp, type MemoryDraft } from './memory-drafts'
import { DiscardDraft } from './DiscardDraft'
import { Button, Field, Hit, Icon, Pill } from './ui'
import { HandoffMessages } from './HandoffMessages'
import './styles/memory.css'

export function TaskMemoryPanel({ task }: { task: Task }) {
  const { board, busy, command, openFile, toast, memoryDrafts, setMemoryDrafts, review } = useDesk()
  const saved = task.memory?.revision === task.revision ? task.memory : null
  const receipt = task.handoff?.revision === task.revision ? task.handoff : null
  const key = memoryKey(board.id, task.id, task.revision)
  const local = memoryDrafts.get(key)
  const entry = local?.undo ? undefined : local
  const baseline = memoryStamp(task)
  const [forget, setForget] = useState<string>()
  const older = [...memoryDrafts.values()]
    .filter(
      (n) =>
        n.board === board.id &&
        n.task === task.id &&
        n.revision !== task.revision &&
        n.dirty &&
        n.text.trim(),
    )
    .sort((a, b) => b.revision - a.revision)
  const draft = entry?.text ?? saved?.text ?? ''
  const locked = task.status === 'active' || task.status === 'waiting'
  const included = !!saved && receipt?.memoryId === saved.id
  const changed = draft.trim() !== (saved?.text ?? '')
  const conflict = !!entry && changed && entry.saved !== baseline
  const editor = useRef<HTMLTextAreaElement>(null)
  const [addition, setAddition] = useState<{
    key: string
    id: string
    before?: MemoryDraft
    after: string
    stamp?: string
  }>()
  const activeAddition =
    addition && addition.key === key && addition.after === draft && addition.stamp === baseline && !conflict
      ? addition
      : undefined
  useLayoutEffect(() => {
    const input = editor.current
    if (!activeAddition || !input) return
    input.focus({ preventScroll: true })
    input.setSelectionRange(input.value.length, input.value.length)
    input.scrollTop = input.scrollHeight
    input.scrollIntoView({ block: 'center' })
  }, [activeAddition])
  function keep(next?: MemoryDraft) {
    setAddition(undefined)
    setMemoryDrafts((old) => {
      const copy = new Map(old)
      if (next) copy.set(key, next)
      else copy.delete(key)
      return copy
    })
    setForget(undefined)
  }
  function edit(text: string) {
    if (text === (saved?.text ?? '')) {
      keep()
      return
    }
    keep({
      board: board.id,
      task: task.id,
      title: task.spec.title,
      revision: task.revision,
      text,
      dirty: text.trim() !== (saved?.text ?? ''),
      saved: conflict ? entry?.saved : baseline,
    })
  }
  const quote =
    task.managed || locked || busy || conflict
      ? undefined
      : {
          draft,
          append(id: string, next: string) {
            edit(next)
            setAddition({ key, id, before: local, after: next, stamp: baseline })
          },
        }
  const save = async (text: string) => {
    if (locked || busy || conflict || (!text && (!saved || forget !== saved.id))) return
    const result = await command({
      type: 'taskMemory',
      input: { task: task.id, revision: task.revision, text },
    })
    if (result) {
      keep()
      toast(text ? '已保存，下一次执行时作为参考资料带入' : '已忘记，不影响历史交付')
    }
  }

  return (
    <section className="memory-panel stack gap16">
      {!task.managed && (
        <div className="stack gap10">
          <Field
            id="task-memory"
            label="任务记忆"
            hint="执行这项任务时可能发给模型。局部重做时保留，改派时清除。"
          >
            <textarea
              ref={editor}
              id="task-memory"
              className="jinput"
              maxLength={memoryLimit}
              value={draft}
              rows={3}
              disabled={busy || locked}
              placeholder="例如，注明每份回执的日期和版本"
              onChange={(e) => edit(e.target.value)}
            />
          </Field>
          <div className="split meta muted">
            {changed ? (
              <span className="amber">
                {conflict ? '草稿未保存' : saved ? '未保存，仍使用原记忆' : '未保存'}
              </span>
            ) : saved ? (
              <span title={'保存于 ' + new Date(saved.at).toLocaleString('zh-CN')}>
                <Pill tone={included ? 'green' : 'purple'}>{included ? '本次已带入' : '下次执行时带入'}</Pill>
              </span>
            ) : (
              <span>{locked ? '任务暂停或结束后可编辑' : ''}</span>
            )}
            <span>
              {draft.length} / {memoryLimit}
            </span>
          </div>
          {activeAddition && (
            <div className="memory-addition split wrap gap6">
              <small role="status">已补入 {activeAddition.id} 的原话</small>
              <Button className="textbtn" disabled={busy} onClick={() => keep(activeAddition.before)}>
                撤回本次补充
              </Button>
            </div>
          )}
          {conflict && (
            <div className="memory-conflict stack gap8">
              <div role="status" className="stack gap6">
                <b className="amber">{saved ? '任务记忆已在别处更新' : '任务记忆已在别处清除'}</b>
                {saved && <p className="wrap">{saved.text}</p>}
                <small>
                  上方是你的草稿。
                  {locked ? '任务暂停或结束后可保存。' : '保留草稿后，仍需点击「保存记忆」才会生效。'}
                </small>
              </div>
              <div className="r gap6 wrap">
                <Button disabled={busy} className="tonal" onClick={() => keep({ ...entry, saved: baseline })}>
                  保留我的草稿
                </Button>
                <Button disabled={busy} className="textbtn" onClick={() => keep({ ...entry, undo: true })}>
                  {saved ? '采用已保存版本' : '接受清除'}
                </Button>
              </div>
            </div>
          )}
          {local?.undo && (
            <Button
              disabled={busy}
              className="textbtn"
              onClick={() =>
                keep(local.text.trim() === (saved?.text ?? '') ? undefined : { ...local, undo: false })
              }
            >
              恢复我的草稿
            </Button>
          )}
          {!conflict && saved && !draft.trim() && (
            <Button className="textbtn" disabled={busy} onClick={() => keep()}>
              恢复已保存的记忆
            </Button>
          )}
          {!locked &&
            (forget && saved?.id === forget && !conflict ? (
              <div className="stack gap8">
                <p>以后不再带入这条记忆，已有记录仍会保留。{changed && '也将清除上方未保存的草稿。'}</p>
                <div className="r gap8">
                  <Button disabled={busy} className="tonal" onClick={() => setForget(undefined)}>
                    取消
                  </Button>
                  <Button disabled={busy} onClick={() => save('')}>
                    确认忘记
                  </Button>
                </div>
              </div>
            ) : (
              <div className="split">
                <Button
                  icon="pin"
                  className="tonal"
                  disabled={busy || !draft.trim() || !changed || conflict}
                  onClick={() => save(draft.trim())}
                >
                  保存记忆
                </Button>
                {saved && !conflict && (
                  <Button className="textbtn" disabled={busy} onClick={() => setForget(saved.id)}>
                    忘记这条记忆
                  </Button>
                )}
              </div>
            ))}
        </div>
      )}
      {older.map((previous) => (
        <details key={previous.revision} className="memory-draft">
          <summary>查看 v{previous.revision} 的旧草稿</summary>
          <small>{previous.title} · 只读，未带入当前指派</small>
          <p className="wrap">{previous.text}</p>
          <DiscardDraft
            name={previous.title + ' · ' + previous.task + ' v' + previous.revision + ' · 任务记忆'}
            discard={() => {
              const id = memoryKey(previous.board, previous.task, previous.revision)
              setMemoryDrafts((old) => {
                if (old.get(id) !== previous) return old
                const copy = new Map(old)
                copy.delete(id)
                return copy
              })
            }}
          />
        </details>
      ))}
      <div className="stack gap10">
        <div className="split">
          <b>执行时的交接记录</b>
          <small>
            {task.id} · v{task.revision}
          </small>
        </div>
        {!receipt ? (
          <p className="muted">
            {task.managed ? '业务托管任务没有独立的交接记录。' : '当前没有可核对的交接记录。'}
          </p>
        ) : (
          <>
            <div className="memory-budget stack gap6">
              <div className="split">
                <span>任务输入</span>
                <b>
                  {receipt.beforeChars > receipt.afterChars && <>{receipt.beforeChars.toLocaleString()} → </>}
                  {receipt.afterChars.toLocaleString()} 字符
                </b>
              </div>
              {receipt.beforeChars > receipt.afterChars && (
                <div className="r gap10">
                  <div className="memory-bar grow" aria-hidden="true">
                    <div style={{ width: (100 * receipt.afterChars) / receipt.beforeChars + '%' }} />
                  </div>
                  <small>节省 {(receipt.beforeChars - receipt.afterChars).toLocaleString()} 字符</small>
                </div>
              )}
              <small>
                原文 {receipt.messages.length} 条，摘录 {receipt.memory.length} 条，未带入 {receipt.omitted}{' '}
                条
              </small>
              {receipt.memoryId && !included && <small>执行时使用的备注已被更新或清除。</small>}
            </div>
            {receipt.dependencies.length > 0 && <b>上游交付物</b>}
            {receipt.dependencies.map((ref) => {
              const file = board.files.find(
                (f) => f.id === ref.file && f.by.id === ref.task && f.by.revision === ref.revision,
              )
              const source = board.tasks.find((t) => t.id === ref.task)
              return (
                <Hit
                  className="memory-source"
                  key={ref.file}
                  disabled={!file}
                  onClick={() => openFile(ref.file, ref.excerpt ? task : undefined)}
                >
                  <Icon name="file" />
                  <span className="grow stack">
                    <b className="clip">{file?.title ?? '原交付物已不可用'}</b>
                    <small>
                      {ref.task} · 指派 v{ref.revision} · 交付 v{file?.version ?? '–'} ·{' '}
                      {ref.excerpt ? '摘录' : '全文'}
                      {source?.output !== ref.file
                        ? ' · 历史版本'
                        : review?.staleTasks?.includes(ref.task)
                          ? ' · 依据已变化'
                          : ''}
                    </small>
                  </span>
                  {file && <Icon name="out" size={14} />}
                </Hit>
              )
            })}
            <HandoffMessages key={key + ':' + task.run} {...{ task, receipt, quote }} />
          </>
        )}
      </div>
    </section>
  )
}
