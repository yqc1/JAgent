import { useEffect, useState } from 'react'
import type { ReviewProjection, ReworkPlan, Task } from '../shared/contracts'
import { api, useDesk } from './controller'
import { Button, cx, errorText, Face, Field, Hit, Icon, Modal, Notice, Pill } from './ui'

export function artifactText(raw: string, record: string) {
  try {
    const doc = JSON.parse(raw)
    if (doc.recordId !== record) return raw
    const f = doc.fact
    if (f?.source && f.excerpt) return [f.source + ' · ' + doc.revision, f.value, f.excerpt].join('\n\n')
    if (Array.isArray(doc.proposal?.changes))
      return [
        doc.recordId,
        ...doc.proposal.changes.map(
          (c: { label: string; after: string; unit?: string }) => c.label + '  ' + c.after + (c.unit || ''),
        ),
        doc.proposal.note,
      ].join('\n\n')
  } catch {
    /* Older hosts may deliver a plain document. */
  }
  return raw
}

export function ReviewSummary({ task, review }: { task: Task; review: ReviewProjection }) {
  const { board, command, busy, openFile, openRun, inspect, setModal, library, reworkable, toast } = useDesk()
  const lead = board.tasks.at(-1)!
  const final = lead.id === task.id
  const chosen = task.pendingQuestion
  const question = board.messages.find((m) => m.id === chosen?.id)
  const sources = review.sources.filter((s) => final || s.taskId === task.id)
  const file = board.files.find((f) => f.id === task.output)
  const pending = task.status === 'review' && !!file
  const done = task.status === 'done'
  const stale = review.staleTasks ?? []
  const outdated = !!stale.length
  const root = outdated ? stale[0] : task.id
  const delta = review.changes?.[0]
  const before = delta?.previous ?? delta?.before
  const finish = async () => {
    if (!pending || outdated || !file) return
    const next = await command({ type: 'review', input: { task: task.id, file: file.id, verdict: 'pass' } })
    if (next) toast('已验收 v' + file.version + '，仅记录本次复核结果')
  }
  return (
    <section className="evidence stack gap12">
      {final && (
        <div className="review-kicker split">
          <span className="mono">{review.recordId}</span>
          {file && (
            <Hit icon="file" size={13} onClick={() => openFile(file.id)}>
              交付 v{file.version}
              <Icon name="out" size={12} />
            </Hit>
          )}
        </div>
      )}
      {final && delta && (
        <div className={cx('review-result', outdated && 'obsolete')}>
          <div className="split">
            <b>{delta.label}</b>
            <Pill tone={outdated ? 'amber' : done ? 'green' : 'purple'}>
              {outdated ? '依据已变化' : done ? '已验收' : '待你验收'}
            </Pill>
          </div>
          <div className="review-delta">
            {before && before !== delta.after && (
              <>
                <span>{before}</span>
                <Icon name="forward" size={19} />
              </>
            )}
            <strong>{delta.after}</strong>
            {delta.unit && <b>{delta.unit}</b>}
          </div>
          {review.changes?.slice(1).map((change) => (
            <p key={change.field} title={change.label}>
              {change.after} {change.unit}
            </p>
          ))}
          {review.note && !outdated && <p>{review.note}</p>}
          {!!review.recomputed?.length && (
            <small className="r gap6">
              <Icon name="branch" size={14} />
              更新 {review.recomputed.length} 项 · 沿用 {review.retained?.length ?? 0} 项
            </small>
          )}
        </div>
      )}
      {final && chosen && question && (
        <div className="review-prompt">
          <span className="amber r gap6">
            <Icon name="question" />
            等待你确认
          </span>
          <b>{question.text}</b>
        </div>
      )}
      {outdated && (final || stale.includes(task.id)) && (
        <Notice icon="clock" title="业务依据已更新" tone="amber">
          先核对最新资料，再继续复核。
        </Notice>
      )}
      {outdated && (final || stale.includes(task.id)) && reworkable.includes(root) && (
        <Button
          icon="branch"
          className="primary"
          disabled={busy}
          onClick={() => setModal({ kind: 'rework', task: root })}
        >
          预览局部重做
        </Button>
      )}
      {!!sources.length && (
        <div className="stack gap6">
          <div className="split review-cap">
            <b>{final ? '核对依据' : '来源原文'}</b>
            <small>{final ? '点击查看来源任务' : task.id}</small>
          </div>
          {sources.map((s) => {
            const source = board.tasks.find((t) => t.id === s.taskId)
            const current = board.files.find((f) => f.id === source?.output)
            const changed = stale.includes(s.taskId ?? '')
            const kept = review.retained?.includes(s.taskId ?? '')
            return (
              <Hit
                className={cx('evidence-item', changed && 'outdated')}
                key={s.taskId ?? s.sourceId}
                onClick={() => (final && source ? inspect(source.id) : current && openFile(current.id))}
              >
                <span className="r gap6">
                  <Icon name="sheet" size={14} />
                  <b>{s.source}</b>
                  <small className="mono">{s.sourceId}</small>
                  <span className={cx('end', changed ? 'amber' : kept ? 'green' : 'muted')}>
                    {changed ? '已过期' : (kept ? '沿用 ' : '') + (current ? 'v' + current.version : '')}
                  </span>
                  <Icon name="right" size={13} />
                </span>
                <span>{s.excerpt}</span>
              </Hit>
            )
          })}
        </div>
      )}
      {final && chosen && !outdated && (
        <div className="stack gap6">
          {chosen.choices.map((choice) => (
            <Button
              className="tonal"
              key={choice}
              disabled={busy}
              icon="reply"
              onClick={() =>
                command({
                  type: 'post',
                  input: { kind: 'reply', to: task.id, quote: chosen.id, text: choice },
                })
              }
            >
              {choice}
            </Button>
          ))}
          <small>选择后生成意见，验收前仍可核对。{chosen.revision ? '关闭工作台后也能继续。' : ''}</small>
        </div>
      )}
      {pending && !outdated && !review.submitted && (
        <Button className="primary" icon="check" disabled={busy} onClick={finish}>
          验收本次交付
        </Button>
      )}
      {!outdated && reworkable.includes(task.id) && (
        <Button
          icon="branch"
          className="ghost"
          disabled={busy}
          onClick={() => setModal({ kind: 'rework', task: task.id })}
        >
          预览局部重做
        </Button>
      )}
      {['paused', 'failed', 'stopped', 'queued'].includes(task.status) && !outdated && (
        <>
          <Notice title={task.summary} tone="amber" />
          <Button
            className="primary"
            disabled={busy}
            onClick={() =>
              command({
                type: task.status === 'paused' ? 'resume' : task.status === 'queued' ? 'accept' : 'retry',
                input: { task: task.id },
              })
            }
          >
            继续执行
          </Button>
        </>
      )}
      {!file && !chosen && ['active', 'blocked'].includes(task.status) && (
        <Notice title={task.summary || '等待前置交付'}>{task.spec.goal}</Notice>
      )}
      {!final && (
        <Hit className="linkedTask" onClick={() => inspect(lead.id)}>
          <Face id={lead.spec.agent} roles={library.roles} size={28} />
          <span className="grow">返回{lead.spec.title}</span>
          <Icon name="right" size={14} />
        </Hit>
      )}
      {task.run && (
        <Button icon="waveform" className="ghost" onClick={() => openRun(task.run!)}>
          查看运行记录
        </Button>
      )}
    </section>
  )
}

export function ReworkDialog({ task }: { task: string }) {
  const { board, review, command, setModal, busy, inspect, toast } = useDesk()
  const [plan, setPlan] = useState<ReworkPlan>()
  const [error, setError] = useState('')
  const [revision, reload] = useState(0)
  const [feedback, edit] = useState(
    review?.staleTasks?.includes(task) ? '请核对最新回执，沿用仍有效的依据，更新建议和计算过程。' : '',
  )
  useEffect(() => {
    let live = true
    setError('')
    setPlan(undefined)
    api
      .call('impact', { id: board.id, task })
      .then((p) => {
        if (live) setPlan(p)
      })
      .catch((e) => {
        if (live) setError(errorText(e))
      })
    return () => {
      live = false
    }
  }, [board.id, task, revision])
  const outdated =
    !!plan && (plan.boardId !== board.id || plan.expectedVersion !== board.version || plan.root !== task)
  async function confirm() {
    if (!plan || outdated || busy || !feedback.trim()) return
    const next = await command(
      { type: 'rework', input: { task: plan.root, feedback: feedback.trim(), rerun: plan.rerun } },
      plan.expectedVersion,
    )
    if (!next) return
    inspect(review ? next.board.tasks.at(-1)!.id : plan.root)
    toast('已启动 ' + plan.rerun.length + ' 项，沿用 ' + plan.retained.length + ' 项交付')
  }
  return (
    <Modal
      title="局部重做"
      icon="branch"
      subtitle={task}
      close={() => setModal(null)}
      footer={
        <>
          <Button className="ghost" onClick={() => setModal(null)}>
            取消
          </Button>
          {outdated || error ? (
            <Button icon="refresh" onClick={() => reload((v) => v + 1)}>
              重新预览
            </Button>
          ) : (
            <Button
              icon="play"
              className="primary"
              disabled={busy || !plan || !feedback.trim()}
              onClick={confirm}
            >
              {plan ? '只重做 ' + plan.rerun.length + ' 项' : '读取范围中…'}
            </Button>
          )}
        </>
      }
    >
      <div className="jbody stack gap16">
        {error && (
          <Notice title="这次无法局部重做" tone="amber">
            {error}
          </Notice>
        )}
        {outdated && <Notice title="团队已有新进展，请重新预览" tone="amber" />}
        {plan && (
          <>
            <div className="r gap10 impact-heading">
              <span className="purple">
                <b>{plan.rerun.length}</b> 项重做
              </span>
              <span className="green">
                <b>{plan.retained.length}</b> 项沿用
              </span>
            </div>
            <div className="impact-list">
              {[...plan.rerun, ...plan.retained].map((d) => {
                const affected = plan.rerun.includes(d)
                return (
                  <div className="r gap10" key={d.task}>
                    <span className={affected ? 'purple' : 'green'}>
                      <Icon name={affected ? 'refresh' : 'lock'} />
                    </span>
                    <small className="mono">{d.task}</small>
                    <b className="grow clip" title={d.title}>
                      {d.title}
                    </b>
                    <small className={affected ? 'purple' : 'green'}>
                      {affected
                        ? d.version
                          ? 'v' + d.version + ' → v' + (d.version + 1)
                          : '重新确认'
                        : '沿用 v' + d.version}
                    </small>
                  </div>
                )
              })}
            </div>
            <Field id="rework-reason" label="给执行者的反馈" hint="原交付与沟通记录会保留。">
              <textarea
                className="jinput"
                id="rework-reason"
                rows={3}
                maxLength={2000}
                value={feedback}
                placeholder="说明哪里需要补充或重新核实"
                onChange={(e) => edit(e.target.value)}
              />
            </Field>
            <small>重做可能产生模型费用。请先核对外部资料是否仍然有效。 仅支持已获准的读取与草稿任务。</small>
          </>
        )}
        {!plan && !error && <small role="status">核对任务依赖和当前版本…</small>}
      </div>
    </Modal>
  )
}
