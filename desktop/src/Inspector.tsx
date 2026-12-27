import { runProblem } from '../shared/provider-errors'
import { useState } from 'react'
import type { Action, Task } from '../shared/contracts'
import { useDesk } from './controller'
import { current, failNames, formatNames, related, riskNames, taskBy, unfinishedDeps } from './model'
import { Button, Empty, Face, FileRow, Hit, IB, Icon, KV, Modal, Notice, Options, Pill, State } from './ui'
import { MessageRow } from './Feed'
import { ReviewSummary } from './Review'

export function Decision() {
  const { board, command, openFile, busy, toast, supply } = useDesk()
  const { question } = board.data
  const original = board.messages.find((m) => m.id === question)
  if (!supply)
    return (
      <Notice title="缺少补货数据" tone="amber">
        请先更新或重新连接 Java 服务。
      </Notice>
    )
  async function decide(choice: 'include' | 'exclude') {
    const next = await command({ type: 'decide', input: { choice, question } })
    if (next) toast(`已生成 ${next.board.data.quantity} 件补货草稿，尚未提交`)
  }
  return (
    <section className="decision-card">
      <div className="split">
        <span className="amber r gap6">
          <Icon name="question" size={15} />
          <b>等待你确认</b>
        </span>
        {original?.file && (
          <Hit className="sourceLink" onClick={() => openFile(original.file!)}>
            {supply.orderId} <Icon name="out" size={13} />
          </Hit>
        )}
      </div>
      <h3>这 {supply.inbound} 件要计入在途吗？</h3>
      <p className="muted">
        到货日尚未确定。
        {supply.exclude > supply.include
          ? '计入后少补 ' + (supply.exclude - supply.include) + ' 件。'
          : '两种选择补货量相同。'}
        只更新草稿，不提交采购申请。
      </p>
      <div className="decision-cols">
        {(
          [
            ['exclude', '暂不计入', supply.exclude],
            ['include', '确认计入', supply.include],
          ] as const
        ).map(([choice, text, value]) => (
          <Hit key={choice} className="decision-option" disabled={busy} onClick={() => decide(choice)}>
            <span className="r">
              <b>{text}</b>
              <Icon name="forward" size={14} />
            </span>
            <span>
              补货 <strong>{value}</strong> 件
            </span>
          </Hit>
        ))}
      </div>
    </section>
  )
}

function Links({ title, tasks }: { title: string; tasks: Task[] }) {
  const { inspect, library } = useDesk()
  if (!tasks.length) return null
  return (
    <>
      <div className="split groupCap">
        <b>{title}</b>
        <span className="badge">{tasks.length}</span>
      </div>
      {tasks.map((t) => (
        <Hit key={t.id} className="linkedTask" onClick={() => inspect(t.id)}>
          <Face id={t.spec.agent} size={27} roles={library.roles} />
          <span className="grow stack tight">
            <b className="clip">{t.spec.title}</b>
            <small>{t.id}</small>
          </span>
          <State value={t.status} />
          <Icon name="right" size={14} />
        </Hit>
      ))}
    </>
  )
}
export function Capabilities({ task }: { task: Task }) {
  const { library } = useDesk()
  return (
    <div className="stack">
      <div className="r capLine">
        <small className="muted">工具</small>
        <div className="r gap6 wrap">
          {task.spec.tools.length ? (
            task.spec.tools.map((id) => {
              const item = library.tools.find((t) => t.id === id)
              return (
                <Pill
                  key={id}
                  tone={item && riskNames[item.risk][1] === 'amber' ? 'amber' : 'blue'}
                  icon="tool"
                >
                  {item?.label ?? id}
                </Pill>
              )
            })
          ) : (
            <small>无</small>
          )}
        </div>
      </div>
      <div className="r capLine">
        <small className="muted">技能</small>
        <div className="r gap6 wrap">
          {task.spec.skills.length ? (
            task.spec.skills.map((id) => (
              <Pill key={id} tone="purple" icon="bolt">
                {library.skills.find((t) => t.id === id)?.label ?? id}
              </Pill>
            ))
          ) : (
            <small>无</small>
          )}
        </div>
      </div>
    </div>
  )
}
function Configuration({ task }: { task: Task }) {
  const { library, addr, board, modelName } = useDesk()
  const { spec } = task
  return (
    <div className="stack gap10">
      <KV label="指派版本">
        {task.id} · v{task.revision}
      </KV>
      <KV label="模型">{modelName(spec.model)}</KV>
      <KV label="交付格式">{formatNames[spec.format]}</KV>
      <KV label="执行上限">
        {spec.maxCalls} 次工具 · {spec.deadline} 分钟
      </KV>
      <KV label="失败处理">{failNames[spec.onError]}</KV>
      <KV label="通信范围">
        {spec.channel === 'team'
          ? '全体开放成员'
          : spec.channel === 'lead'
            ? '仅主协调与我'
            : spec.recipients.map(addr).join('、')}
      </KV>
      <KV label="复核路由">{spec.reviewer === 'none' ? '无需复核' : addr(spec.reviewer)}</KV>
      <div className="divider" />
      <b>能力快照</b>
      <Capabilities task={task} />
      {spec.skills.map((id) => (
        <KV key={id} label={library.skills.find((s) => s.id === id)?.label ?? id}>
          <span title={task.skillVersions[id]}>v{task.skillVersions[id]?.slice(0, 8)}</span>
        </KV>
      ))}
      <b>实际提示词</b>
      <div className="prompt-preview wrap">{task.resolved}</div>
      <b>上下文</b>
      <small>{spec.context.map((id) => library.contexts[id] ?? id).join('、') || '未加载额外资料'}</small>
      {board.history
        .filter((h) => h.id === task.id && h.revision !== task.revision)
        .toReversed()
        .map((h) => (
          <details key={h.revision}>
            <summary>
              v{h.revision} · {h.spec.agent} · {h.spec.title}
            </summary>
            <div className="prompt-preview wrap">{h.resolved}</div>
          </details>
        ))}
    </div>
  )
}

function Summary({ task: t }: { task: Task }) {
  const {
    board,
    inspect,
    command,
    openFile,
    openRun,
    setTab,
    busy,
    message,
    showPanel,
    setModal,
    approvals,
    runs,
    supply,
    reworkable,
    addr,
  } = useDesk()
  const file = board.files.find((f) => f.id === t.output)
  const q = board.messages.findLast((m) => m.kind === 'question' && m.from.id === t.id && current(board, m))
  const approval = approvals.find((a) => a.run.id === t.run)
  // A decision belongs to the rendered board revision, never to the next item with the same task ID.
  const [pendingAction, setConfirm] = useState<{ type: 'stop' | 'reopen'; version: number } | null>(null)
  const confirm = pendingAction?.version === board.version ? pendingAction.type : null
  const waitingOn =
    t.status === 'queued' || t.status === 'paused'
      ? unfinishedDeps(board, t)
      : t.status === 'blocked'
        ? t.waitingFor
        : []
  const problem = t.status === 'failed' ? runProblem(t.summary) : undefined
  const waitsOnAccept = t.status === 'queued' && waitingOn.length > 0
  const waitsOnResume = t.status === 'paused' && waitingOn.length > 0
  const actions: Partial<Record<Action, string>> = t.managed
    ? {}
    : {
        ...(t.status === 'queued' ? { accept: waitsOnAccept ? '接收并等待' : '接收并执行' } : {}),
        ...(['active', 'waiting', 'blocked'].includes(t.status) ? { pause: '暂停' } : {}),
        ...(['stopped', 'failed'].includes(t.status) ? { retry: '重新执行' } : {}),
        ...(t.status === 'paused' ? { resume: waitsOnResume ? '恢复等待' : '恢复执行' } : {}),
        ...(!['done', 'stopped'].includes(t.status) ? { stop: '停止' } : {}),
      }
  const runAction = async (type: Action) => {
    if (type === 'stop') {
      setConfirm({ type: 'stop', version: board.version })
      return
    }
    await command({ type, input: { task: t.id } })
  }
  const incoming =
    t.managed &&
    t.id === (supply?.sources.purchase ?? board.messages.find((m) => m.id === board.data.question)?.from.id)
  return (
    <>
      <div className="goalBlock">
        <div className="split groupCap">
          <b>任务目标</b>
        </div>
        <p className="wrap">{t.spec.goal}</p>
      </div>
      {incoming && t.status === 'waiting' ? (
        <Decision />
      ) : (
        <div className="stack gap10 sp12">
          <Notice
            title={
              waitsOnResume
                ? '已暂停，前置任务尚未完成'
                : waitsOnAccept
                  ? `还需完成 ${waitingOn.length} 项前置任务`
                  : problem?.detail || t.summary || '等待执行'
            }
            icon={t.status === 'failed' ? 'triangle' : 'info'}
            tone={t.status === 'failed' ? 'red' : 'purple'}
          >
            {problem ? (
              <>
                {problem.hint} 重试前请核对已完成的操作。
                {t.feedback && (
                  <>
                    <br />
                    {t.feedback}
                  </>
                )}
              </>
            ) : waitsOnResume ? (
              `请先核对已完成的操作。恢复后等待 ${waitingOn.join('、')}，全部完成后才执行。${t.feedback || ''}`
            ) : waitsOnAccept ? (
              `接收后先等待 ${waitingOn.join('、')}，前置任务全部完成后自动执行。`
            ) : t.status === 'review' ? (
              `复核请求已发给 ${addr(t.spec.reviewer)}。由工作区负责人核准。`
            ) : (
              t.feedback || t.waitingFor.join(' · ')
            )}
          </Notice>
          {approval && (
            <Button icon="shield" className="primary" onClick={() => openRun(approval.run.id)}>
              处理工具审批
            </Button>
          )}
          {t.status === 'waiting' &&
            q &&
            (q.to === 'me' ? (
              t.pendingQuestion?.choices.length ? (
                <div className="stack gap6">
                  {t.pendingQuestion.choices.map((choice) => (
                    <Button
                      key={choice}
                      className="ghost"
                      disabled={busy}
                      onClick={() =>
                        command({
                          type: 'post',
                          input: { kind: 'reply', to: t.id, quote: q.id, text: choice },
                        })
                      }
                    >
                      {choice}
                    </Button>
                  ))}
                </div>
              ) : (
                <Button className="primary" icon="reply" onClick={() => message(t.id, q.id, true)}>
                  回复问题
                </Button>
              )
            ) : (
              <Button icon="msg" onClick={() => inspect(q.to)}>
                等待 {addr(q.to)} · 查看收件任务
              </Button>
            ))}
          {reworkable.includes(t.id) && (
            <Button icon="branch" onClick={() => setModal({ kind: 'rework', task: t.id })}>
              预览局部重做
            </Button>
          )}
          {t.status === 'review' && (
            <Button className="primary" icon="eye" onClick={() => setModal({ kind: 'review', task: t.id })}>
              复核交付
            </Button>
          )}
          {incoming && board.data.approval !== 'approved' && (
            <Button icon="refresh" onClick={() => setConfirm({ type: 'reopen', version: board.version })}>
              重新确认在途
            </Button>
          )}
          {t.managed && board.data.quantity && (
            <Button icon="panel" className="tonal" onClick={() => showPanel('plan')}>
              查看补货面板
            </Button>
          )}
          {waitingOn.length > 0 && (
            <Button icon="branch" onClick={() => inspect(waitingOn[0])}>
              查看待完成的前置任务
            </Button>
          )}
          {Object.keys(actions).length > 0 && (
            <div className="r wrap">
              {(Object.keys(actions) as Action[]).map((k) => (
                <Button
                  key={k}
                  className={k === 'stop' ? 'ghost' : 'primary'}
                  disabled={busy}
                  onClick={() => runAction(k)}
                >
                  {actions[k]}
                </Button>
              ))}
            </div>
          )}
          {confirm && (
            <div className="stack">
              <Notice title={confirm === 'stop' ? '停止这次执行？' : '重新确认在途？'} tone="amber">
                {confirm === 'stop'
                  ? '已经发生的外部操作不会撤销。'
                  : '下游草稿和待确认申请会失效，相关任务需重新执行。'}
              </Notice>
              <div className="r">
                <Button onClick={() => setConfirm(null)}>取消</Button>
                <Button
                  className="primary"
                  disabled={busy}
                  onClick={async () => {
                    const ok = await command(
                      confirm === 'stop'
                        ? { type: 'stop', input: { task: t.id } }
                        : { type: 'reopen', input: {} },
                      pendingAction?.version,
                    )
                    if (ok) setConfirm(null)
                  }}
                >
                  确认{confirm === 'stop' ? '停止' : '重开'}
                </Button>
              </div>
            </div>
          )}
          {file && (
            <FileRow title={file.title} meta={`${t.id} · v${file.version}`} open={() => openFile(file.id)} />
          )}
          {t.run && runs.some((run) => run.id === t.run) && (
            <Button className="ghost" icon="waveform" onClick={() => openRun(t.run!)}>
              查看执行记录
            </Button>
          )}
        </div>
      )}
      <Links title="前置任务" tasks={t.spec.deps.map((id) => taskBy(board, id)!)} />
      <Links title="后续任务" tasks={board.tasks.filter((other) => other.spec.deps.includes(t.id))} />
      <div className="split groupCap">
        <b>工具与技能</b>
        <Button icon="tune" className="textbtn" onClick={() => setTab('config')}>
          查看配置
        </Button>
      </div>
      <Capabilities task={t} />
    </>
  )
}
export function Inspector() {
  const {
    board,
    focus: t,
    review,
    setModal,
    exercises,
    library,
    label,
    tab,
    setTab,
    narrow,
    setDraw,
    setInspector,
    assignment,
    message,
    origin,
  } = useDesk()
  if (!t) return null
  const posts = related(board, t.id).toReversed()
  const close = () => (narrow ? setDraw(false) : setInspector(false))
  const content = (
    <aside className="inspector" aria-label="任务详情">
      <div className="split panel-header">
        <b>任务详情</b>
        <IB icon="close" label="关闭任务详情" onClick={close} />
      </div>
      <div className="r taskBanner gap12">
        <Face id={t.spec.agent} roles={library.roles} size={50} />
        <div className="stack grow tight">
          <h2 className="clip">{t.spec.title}</h2>
          <small>
            {t.id} · {label(t.spec.agent)}
          </small>
        </div>
        <State value={t.status} className="" />
      </div>
      <div className="infotabs">
        <Options
          label="任务详情"
          className="tabs"
          value={tab}
          change={setTab}
          items={[
            ['summary', '概览'],
            ['config', '配置'],
            ['messages', '消息', '', posts.length],
          ]}
        />
      </div>
      <div className="infoBody box-scroll" key={JSON.stringify([board.id, t.id, t.run, t.revision, tab])}>
        {tab === 'config' ? (
          <Configuration task={t} />
        ) : tab === 'messages' ? (
          posts.length ? (
            posts.map((m) => <MessageRow key={m.id} m={m} mini />)
          ) : (
            <Empty title="还没有消息" />
          )
        ) : review ? (
          <ReviewSummary task={t} review={review} />
        ) : (
          <Summary task={t} />
        )}
      </div>
      <div className="infofoot r gap10">
        {review ? (
          exercises ? (
            <Button icon="spark" onClick={() => setModal({ kind: 'examples' })}>
              切换演练
            </Button>
          ) : (
            <Button icon="tune" onClick={() => setTab('config')}>
              查看配置
            </Button>
          )
        ) : t.managed ? (
          <Button icon="userplus" onClick={() => assignment(undefined, t.spec.agent)}>
            追加任务
          </Button>
        ) : (
          <Button
            icon="swap"
            disabled={['active', 'waiting'].includes(t.status)}
            title="执行中的任务请先暂停"
            onClick={() => assignment(t)}
          >
            重新指派
          </Button>
        )}
        <Button icon="msg" className="tonal" onClick={() => message(t.id)}>
          发消息
        </Button>
      </div>
    </aside>
  )
  return narrow ? (
    <Modal title="任务详情" side="right" close={close} origin={origin.current}>
      {content}
    </Modal>
  ) : (
    content
  )
}
