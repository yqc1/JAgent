import { formatApproval } from '../../sdk/shared/approval'
import { runProblem } from '../shared/provider-errors'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { localTool } from './local-capabilities'
import { AutoProgress, type CrewView, type WorkPanel } from './AutoProgress'
import {
  chatWindow,
  leadAwaiting,
  liveSteps,
  retainTeamEvents,
  savedRun,
  transcript,
  sessionReady,
  type CompletedTurn,
} from './auto-team'
import { employeeRoute, staffingHint } from '../shared/employee-route'
import { useEmployeeMentions } from './EmployeeMentions'
import { assignmentFor } from '../shared/employees'
import { AgentArt } from './AgentArt'
import { AccessPicker, useSessionAccess } from './SessionAccess'
import { webProfiles } from '../shared/web-employee'
import { permissions } from '../shared/permissions'
import { chatTargets } from './chat-targets'
import { assignments } from '../shared/models'
import type { Approval, RunEvent, RunInfo, RunView, Session } from '../shared/contracts'
import { api, useDesk } from './controller'
import { Answer, FormattedAnswer } from './Answer'
import { MessageCitations, SaveMessage } from './knowledge/ChatKnowledge'
import { Button, Hit, IB, Icon, Modal, Notice, Pill, Select, time, errorText } from './ui'
import { riskNames } from './model'
import { compactSummary, eligibleQuestions } from './compaction'
import { ContextHistory } from './ContextHistory'
import { activityFor, type Activity } from './panels/activity'

export const running = (run: RunInfo) => run.status === 'RUNNING' || run.status === 'WAITING_APPROVAL'
const labels: Record<string, string> = {
  RUNNING: '执行中',
  WAITING_APPROVAL: '待审批',
  SUCCEEDED: '已完成',
  FAILED: '失败',
  CANCELLED: '已取消',
  TIMED_OUT: '已超时',
  LIMIT_REACHED: '达到预算上限',
}
const events: Record<string, string> = {
  RUN_STARTED: '开始执行',
  TEAM_PLANNED: '主 Agent 分派子任务',
  WORKER_STARTED: '角色开始',
  WORKER_FINISHED: '角色交付',
  WORKER_FAILED: '角色失败',
  CONTEXT_COMPACTED: '压缩上下文',
  MODEL_STARTED: '调用模型',
  MODEL_FINISHED: '模型返回',
  TOOL_REQUESTED: '请求工具',
  APPROVAL_REQUESTED: '等待授权',
  APPROVAL_RESOLVED: '审批完成',
  TOOL_FINISHED: '工具完成',
  NODE_SKIPPED: '跳过节点',
  RUN_FINISHED: '执行结束',
}
export function RunStatus({ run }: { run: RunInfo }) {
  return (
    <Pill
      icon="dot"
      tone={
        run.status === 'SUCCEEDED'
          ? 'green'
          : run.status === 'WAITING_APPROVAL'
            ? 'amber'
            : running(run)
              ? 'purple'
              : 'red'
      }
    >
      {labels[run.status] ?? run.status}
    </Pill>
  )
}
function FilePreview({ request, raw }: { request: Approval; raw: string }) {
  if (request.risk === 'WRITE' && ['write_file', 'edit_file'].includes(request.tool)) {
    let args
    try {
      args = JSON.parse(raw)
    } catch {
      /* Show unrecognized payloads in full below. */
    }
    const create = request.tool === 'write_file'
    const keys = create ? ['path', 'content'] : ['path', 'before', 'after']
    if (
      args &&
      Object.keys(args).length === keys.length &&
      keys.every((key) => typeof args[key] === 'string')
    ) {
      return (
        <div className="stack gap10">
          <div className="r">
            <Icon name="file" />
            <b className="wrap">
              {create ? '新建' : '修改'} · {args.path}
            </b>
          </div>
          <div className="file-preview box-scroll">
            {create ? (
              <pre className="wrap">{args.content || '（空文件）'}</pre>
            ) : (
              <>
                <div className="stack gap4">
                  <small className="red">替换前</small>
                  <pre className="wrap">{args.before}</pre>
                </div>
                <div className="stack gap4">
                  <small className="green">替换后</small>
                  <pre className="wrap">{args.after || '（删除以上内容）'}</pre>
                </div>
              </>
            )}
          </div>
          <details className="transcript">
            <summary>原始参数</summary>
            <pre className="wrap code-card">{raw}</pre>
          </details>
        </div>
      )
    }
  }
  return <pre className="wrap code-card">{raw}</pre>
}
function ApprovalCard({
  anchor,
  request,
  caller,
  act,
  disabled,
}: {
  anchor: string
  request: Approval
  caller?: string
  act: (ok: boolean) => void
  disabled: boolean
}) {
  const { runtime, panels, roster } = useDesk()
  const hire = !!runtime.workspace && request.tool === 'create_employee'
  const shell = !!runtime.workspace && ['bash', 'powershell'].includes(request.tool)
  let command = ''
  let blocked = ''
  if (hire || shell) {
    try {
      const args = JSON.parse(request.arguments)
      if (hire) {
        roster.checkNew({
          rules: '',
          ...args,
          automatic: true,
          id: '00000000-0000-0000-0000-000000000000',
          active: true,
        })
      } else {
        if (typeof args.command !== 'string' || !args.command.trim() || !request.preview)
          throw Error('无法核对终端命令。')
        command = args.command
      }
    } catch (e) {
      blocked = errorText(e)
    }
  }
  const operation = panels
    .find((panel) => panel.id === request.path)
    ?.actions.find((action) => action.id === request.tool)
  const region = useRef<HTMLElement>(null)
  useEffect(() => {
    region.current?.scrollIntoView({ block: 'nearest' })
  }, [request.id])
  const text = formatApproval(request.arguments)
  return (
    <section
      ref={region}
      id={anchor}
      tabIndex={-1}
      className={'stack gap12 approval-card' + (hire ? ' hire-review' : '')}
      aria-label="单次工具审批"
    >
      <div className="r">
        <Icon name={hire ? 'userplus' : 'shield'} />
        <b>
          {operation?.label ??
            (hire
              ? '主 Agent 提议创建员工'
              : runtime.workspace
                ? localTool(request.tool)?.label
                : undefined) ??
            '请求调用 ' + request.tool}
        </b>
        <Pill tone="amber">
          {runtime.localTasks && request.risk === 'EXTERNAL'
            ? 'MCP 调用'
            : hire
              ? '待你确认'
              : riskNames[request.risk][0]}
        </Pill>
      </div>
      {hire ? (
        <small className="wrap">
          确认后加入「我的员工」。受派时共用主 Agent 的工作目录和当次权限。不会开启定时任务。
        </small>
      ) : (
        <small className="break">
          {operation?.id ?? caller ?? request.path} · 仅对以下参数生效一次
          {runtime.workspace && ['write_file', 'edit_file'].includes(request.tool)
            ? ' · ' + runtime.workspace.path
            : ''}
        </small>
      )}
      {request.preview && (
        <div className="stack change-review" aria-label="变更预览">
          {!hire && !shell && <b>{request.preview.summary}</b>}
          {request.preview.changes.map((item, i) => (
            <div className="change-pair" key={i}>
              <small className="break">{item.label}</small>
              <span className="break">
                {item.before && item.before !== item.after && (
                  <>
                    <span className="change-before">{item.before}</span> →{' '}
                  </>
                )}
                {item.after || '—'}
              </span>
            </div>
          ))}
          {!hire && !shell && (request.preview.evidence.length > 0 || request.preview.revision) && (
            <details>
              <summary>核对依据{request.preview.revision ? ' · ' + request.preview.revision : ''}</summary>
              {request.preview.evidence.map((item, i) => (
                <div key={i} className="break sm">
                  {item}
                </div>
              ))}
            </details>
          )}
        </div>
      )}
      {shell && (
        <>
          <pre className="terminal-script box-scroll" aria-label="待执行命令" dir="ltr">
            {command}
          </pre>
          <small className="wrap terminal-warning">
            将使用你的系统账号执行。命令可能联网或访问工作目录之外的文件，输出将返回所选模型。请先核对完整命令。
          </small>
        </>
      )}
      {blocked && (
        <small className="red" role="alert">
          {blocked}
        </small>
      )}
      {runtime.workspace && !hire && !shell ? (
        <FilePreview request={request} raw={text} />
      ) : request.preview ? (
        <details className="approval-raw">
          <summary>查看原始参数 · {request.tool}</summary>
          <pre className="wrap code-card">{text}</pre>
        </details>
      ) : (
        <pre className="wrap code-card">{text}</pre>
      )}
      <div className="r">
        <Button disabled={disabled} className="danger" icon="close" onClick={() => act(false)}>
          {hire ? '暂不创建' : '拒绝'}
        </Button>
        <Button disabled={disabled || !!blocked} className="primary" icon="check" onClick={() => act(true)}>
          {hire ? '确认创建员工' : shell ? '允许执行一次' : '允许本次调用'}
        </Button>
      </div>
    </section>
  )
}

interface Tracking {
  view?: RunView
  timeline: RunEvent[]
  deltas: Record<string, string>
  gap: boolean
  error: string
}
const empty: Tracking = { timeline: [], deltas: {}, gap: false, error: '' }
function useTracking(id: string) {
  const [state, set] = useState<Tracking>(empty)
  const {
    refreshRuns,
    roster: { refresh: refreshRoster },
  } = useDesk()
  useEffect(() => {
    let active = true,
      sequence = 0,
      done = false,
      pending = false,
      queued = false
    let stop: () => void = () => {}
    let retry: ReturnType<typeof setTimeout>
    let flush: ReturnType<typeof setTimeout> | undefined
    const chunks: RunEvent[] = []
    function render() {
      flush = undefined
      if (!active || !chunks.length) return
      const batch = chunks.splice(0)
      set((s) => {
        const timeline = [...s.timeline],
          deltas = { ...s.deltas }
        for (const event of batch) {
          if (event.type === 'TEXT_DELTA')
            deltas[event.path] = ((deltas[event.path] ?? '') + String(event.data.text ?? '')).slice(-48000)
          else timeline.push(event)
        }
        return { ...s, timeline: retainTeamEvents(timeline), deltas }
      })
    }
    async function sync() {
      if (pending) {
        queued = true
        return
      }
      pending = true
      try {
        const view = await api.call('run', { id })
        if (!active) return
        done = !!view.result
        set((s) => ({ ...s, view, error: '' }))
        if (done || view.run.approvals.length) void refreshRuns().catch(() => {})
      } catch (e) {
        if (active) set((s) => ({ ...s, error: errorText(e) }))
      } finally {
        pending = false
        if (queued && active) {
          queued = false
          void sync()
        }
      }
    }
    function subscribe() {
      stop = api.watch('runs', id, sequence, (notice) => {
        if (!active) return
        if ('error' in notice) {
          void sync()
          if (!done)
            retry = setTimeout(() => {
              if (active && !done) subscribe()
            }, 1700)
        } else if ('gap' in notice) set((s) => ({ ...s, gap: true }))
        else if ('sequence' in notice && notice.sequence > sequence) {
          sequence = notice.sequence
          chunks.push(notice)
          if (
            notice.type === 'TOOL_FINISHED' &&
            notice.data.tool === 'create_employee' &&
            notice.data.status === 'ok'
          )
            void refreshRoster()
          if (!flush) flush = setTimeout(render, 48)
          if (['APPROVAL_REQUESTED', 'APPROVAL_RESOLVED', 'RUN_FINISHED'].includes(notice.type)) void sync()
        }
      })
    }
    set(empty)
    void sync()
    subscribe()
    const timer = setInterval(() => {
      if (!done) void sync()
    }, 1800)
    return () => {
      active = false
      stop()
      clearInterval(timer)
      clearTimeout(retry)
      clearTimeout(flush)
    }
  }, [id, refreshRuns, refreshRoster])
  return state
}
export function RunPane({
  id,
  onFinish,
  onActivity,
  takeover,
  workPanel,
  label,
  compact = false,
}: {
  id: string
  onFinish?: (value: RunView) => void
  onActivity?: (value: Activity) => void
  takeover?: { pending: boolean; take: () => void }
  workPanel?: WorkPanel
  label?: string
  compact?: boolean
}) {
  const { report, toast, refreshRuns, modelName, runtime, label: roleLabel } = useDesk()
  const { view, timeline, deltas, error, gap } = useTracking(id)
  const approvalPrefix = useId()
  useEffect(() => {
    if (onActivity && view && view.run.id === id) onActivity(activityFor(view, timeline))
  }, [id, view, timeline, onActivity])
  const notified = useRef('')
  const [pending, setPending] = useState(false)
  useEffect(() => {
    if (view?.result && notified.current !== view.run.id) {
      notified.current = view.run.id
      onFinish?.(view)
    }
  }, [view, onFinish])
  async function action(approval?: string, allow = false) {
    if (pending) return
    setPending(true)
    try {
      if (approval) {
        const result = await api.call('approve', { id, approval, allow })
        if (!result.accepted) throw Error('这次审批已结束，请查看最新结果。')
      } else await api.call('cancel', { id })
      toast(approval ? (allow ? '已允许本次调用' : '已拒绝本次调用') : '已请求取消')
      await refreshRuns()
    } catch (e) {
      report(e)
    } finally {
      setPending(false)
    }
  }
  if (error && !view)
    return (
      <Notice title="无法载入运行记录" tone="amber">
        服务重启后不保留活动运行。已保存的会话和交付物仍可查看。
      </Notice>
    )
  if (!view) return <small>正在连接执行记录…</small>
  const { run, result } = view
  const problem = result?.status === 'FAILED' ? runProblem(result.error) : undefined
  const summary = result?.usage ?? run.usage
  const tasks = liveSteps(timeline, !!result, deltas, result?.outputs, run.approvals)
  const lastTool =
    runtime.workspace && timeline.findLast((e) => e.type === 'TOOL_REQUESTED' || e.type === 'TOOL_FINISHED')
  const lastName = lastTool ? localTool(String(lastTool.data.tool))?.label : undefined
  const focused = compact && tasks.length > 0 && !result
  return (
    <div className="stack gap12 run-pane">
      <div className="split">
        <div className="r">
          {compact ? <AgentArt /> : <Icon name="waveform" />}
          <b className="clip">{label ?? (runtime.personal ? roleLabel(run.worker) : run.worker)}</b>
          <RunStatus run={run} />
        </div>
        {running(run) && !focused && (
          <div className="r gap8">
            {takeover && (
              <Button
                className="small tonal"
                icon="person"
                disabled={pending || takeover.pending}
                onClick={takeover.take}
              >
                接手编辑
              </Button>
            )}
            <Button
              className="small danger"
              icon="stop"
              disabled={pending || takeover?.pending}
              onClick={() => action()}
            >
              取消执行
            </Button>
          </div>
        )}
      </div>
      {!focused && run.model && run.model !== 'offline' && run.model !== 'registered' && (
        <small className="wrap">本次模型 · {modelName(run.model)}</small>
      )}
      {lastTool && lastName && !run.approvals.length && !result && (
        <small className="r gap6 tool-status" role="status">
          <Icon name="tool" size={14} />
          {lastName} ·{' '}
          {lastTool.type === 'TOOL_REQUESTED'
            ? '请求中'
            : lastTool.data.status === 'ok'
              ? '已完成'
              : lastTool.data.status === 'denied'
                ? '已拒绝'
                : '未完成'}
        </small>
      )}
      {run.approvals.map((a) => (
        <ApprovalCard
          anchor={approvalPrefix + a.id}
          key={a.id}
          request={a}
          caller={
            runtime.workspace
              ? a.path === 'assistant'
                ? assignments.assistant
                : a.path.startsWith('assistant/auto/')
                  ? (tasks.find((t) => a.path === 'assistant/auto/' + t.id)?.title ?? '协作员工')
                  : undefined
              : undefined
          }
          disabled={pending}
          act={(allow) => action(a.id, allow)}
        />
      ))}
      <AutoProgress
        tasks={tasks}
        live={!result}
        leadWaiting={!result && leadAwaiting(timeline, run.worker, run.approvals)}
        interrupted={!!result && result.status !== 'SUCCEEDED'}
        panel={workPanel}
        actions={
          focused
            ? {
                busy: pending || !!takeover?.pending,
                stop: () => void action(),
                take: takeover?.take,
                approvalFor: run.approvals.length
                  ? (step) => {
                      const target = run.approvals.find((a) => a.path === run.worker + '/auto/' + step)
                      return approvalPrefix + (target ?? run.approvals[0]).id
                    }
                  : undefined,
              }
            : undefined
        }
      />
      {gap && <small className="amber">早期事件超出缓存窗口，最终结果以服务端记录为准。</small>}
      {result ? (
        <div>
          {result.status === 'SUCCEEDED' ? (
            compact ? (
              <FormattedAnswer text={result.text || '任务已完成。'} />
            ) : (
              <pre className="wrap result-copy">{result.text || '任务已完成。'}</pre>
            )
          ) : (
            <Notice
              title={problem?.detail ?? labels[result.status] ?? result.status}
              tone="red"
              icon="triangle"
            >
              {problem?.hint || result.error || '执行未完成'}
            </Notice>
          )}
        </div>
      ) : (
        Object.entries(deltas)
          .filter(([path]) => !/\/(plan|auto\/t[1-4])$/.test(path))
          .map(([path, value]) => (
            <div className="stack" key={path}>
              {!compact && <small>{path}</small>}
              <pre className="wrap result-copy">{value}</pre>
            </div>
          ))
      )}
      {!focused && (
        <>
          <small>
            模型 {summary.modelCalls} 次 · 工具 {summary.toolCalls} 次 · 输入 {summary.inputTokens} / 输出{' '}
            {summary.outputTokens} tokens
            {result ? ' · ' + (result.elapsedMillis / 1000).toFixed(2) + ' 秒' : ''}
          </small>
          <details className="transcript" open={!compact && !result}>
            <summary>执行过程 · {timeline.length} 个事件</summary>
            <div className="stack tight run-log box-scroll">
              {timeline.map((event) => (
                <div key={event.sequence} className="r event-row">
                  <time>{time(event.timestamp, true)}</time>
                  <b className="clip">{events[event.type] ?? event.type}</b>
                  <small className="clip grow">{event.path}</small>
                  {event.type === 'CONTEXT_COMPACTED' ? (
                    <span
                      className="clip"
                      title="已选历史的消息正文与工具参数，不含本轮输入。原会话保持完整。"
                    >
                      {compactSummary(event.data)}
                    </span>
                  ) : (
                    <span className="clip">{String(event.data.tool ?? event.data.status ?? '')}</span>
                  )}
                </div>
              ))}
            </div>
          </details>
        </>
      )}
      {!!result?.outputs.length && (
        <details className="transcript">
          <summary>角色输出 · {result.outputs.length}</summary>
          {result.outputs.map((o, i) => (
            <div className="stack sp12" key={i}>
              <small>{o.path}</small>
              <pre className="wrap result-copy">{o.text}</pre>
            </div>
          ))}
        </details>
      )}
    </div>
  )
}
export function RunDialog({ id }: { id: string }) {
  const { setModal } = useDesk()
  return (
    <Modal title="运行详情" icon="waveform" className="wide-dialog" close={() => setModal(null)}>
      <div className="jbody">
        <RunPane id={id} />
      </div>
    </Modal>
  )
}

function FirstActions({
  draft,
  chatKey,
  create,
  hint,
}: {
  draft: string
  chatKey: string
  create: () => void
  hint: string
}) {
  const { setModal, roster, go } = useDesk()
  const typed = !!draft.trim()
  const empty = !roster.damaged && !roster.people.length && !roster.entries.length
  return (
    <div className="welcome-actions" aria-label="会话快捷操作">
      {(typed || empty) && (
        <small className="auto-advice" role="status">
          {hint}
          {typed && '。读取内容可能发送给当前模型。'}
        </small>
      )}
      {(empty || !typed) && (
        <button type="button" onClick={empty ? create : () => go('employees')}>
          <Icon name="users" size={16} />
          <b>{empty ? '创建第一位员工' : '查看我的员工'}</b>
        </button>
      )}
      <button type="button" onClick={() => setModal({ kind: 'officePreview' })}>
        <Icon name="cube" size={16} />
        <b>体验办公室</b>
      </button>
      <button type="button" aria-label="本地任务" onClick={() => setModal({ kind: 'local', chatKey })}>
        <Icon name="folder" size={19} />
        <b>本地任务</b>
      </button>
    </div>
  )
}

export function Chat() {
  const {
    go,
    roster,
    workers,
    runtime,
    health,
    library,
    modelName,
    modelDetails,
    refreshRuns,
    report,
    session,
    setSession,
    autoTeam,
    setAutoTeam,
    chatKey,
    setModal,
    chatDrafts,
    sent,
    markSent,
    keepSolo,
    clearSent,
    editDraft,
    openChat,
    openRun,
    runs,
    toast,
  } = useDesk()
  const local = runtime.localTasks
  const { knowledge } = useDesk()
  const attached = knowledge.attachment
  const choiceKey = 'chat-model:' + runtime.namespace + ':' + chatKey
  const welcome = runtime.personal && !local && !session
  const note = chatDrafts.get(chatKey)
  const draft = note?.text ?? ''
  const solo = !!note?.solo
  function resumeCollaboration() {
    if (note?.solo) editDraft(chatKey, { ...note, solo: false }, note)
    setAutoTeam(true)
  }
  const [approved, allowModel] = useState<typeof note>()
  const directory = runtime.personal ? roster : undefined
  const redirect = employeeRoute(directory, draft, {
    localOnly: note?.localOnly,
    employees: note?.employees,
    auto: autoTeam,
    solo,
    allowModel: !!note && note === approved,
  })
  const localHint = redirect.kind === 'model' ? '' : redirect.hint
  const eligible = redirect.kind === 'model' ? redirect.staff : []
  const independent = solo || (redirect.kind === 'model' && redirect.solo)
  const setDraft = (text: string, who = worker, model = override, source = note) => {
    editDraft(chatKey, {
      text,
      worker: who,
      model,
      solo: source?.solo,
      localOnly: source?.localOnly,
      employees: source?.employees,
    })
  }
  const { choices, selected } = chatTargets(
    workers,
    !!runtime.personal,
    note?.worker,
    session ? runs.find((r) => r.session === session)?.worker : undefined,
  )
  const [worker, setWorker] = useState(selected)
  const [captured, setCaptured] = useState<Session>()
  const flight = sent.get(chatKey)
  const current = flight?.run
  const submitting = !!flight && !current
  const submitted = current ? (flight?.request.text ?? '') : ''
  const [recover, setRecover] = useState(false)
  const [offset, setOffset] = useState(0)
  const input = useRef<HTMLTextAreaElement>(null)
  const reader = useRef<HTMLDivElement>(null)
  const sessionId = session ?? chatKey
  const access = useSessionAccess(sessionId)
  const webStaff = roster.entries.filter((e) => e.automatic)
  const tooManyWeb = webStaff.length > 100
  const collaborate = !!(
    !attached &&
    runtime.workspace &&
    directory &&
    !directory.damaged &&
    autoTeam &&
    !independent
  )
  const [rail, attachRail] = useState<HTMLDivElement | null>(null)
  const [split, show] = useState<number>()
  // A live run and its saved report use the same turn index. Mount at most one scene in this chat.
  const [office, setOffice] = useState<{ turn: number; view: CrewView }>()
  // Keep a just-finished collaboration visible. Restoring an old chat stays compact.
  const [revealTeam, reveal] = useState<number>()
  const active = runs.find((r) => r.session === sessionId && running(r))
  const tracked = current ?? active?.id
  const changed = redirect.kind === 'check' && redirect.changed
  const mentions = useEmployeeMentions(
    runtime.workspace && !attached && !tracked && !submitting && !changed ? directory : undefined,
    note ?? { text: '' },
    input,
    (text) => {
      setDraft(text)
      allowModel(undefined)
    },
    () => toast('请先检查开头的点名和草稿长度，一次最多选 4 位本地员工。', true),
  )
  const needsTask = redirect.kind === 'check' && redirect.reason === 'task'
  const choosing = !!mentions.list && redirect.kind === 'check' && redirect.reason === 'mention'
  const pendingMention =
    !!changed ||
    !!mentions.list ||
    (redirect.kind === 'check' &&
      (redirect.reason === 'task' || redirect.reason === 'mention' || redirect.reason === 'capacity'))
  const runningLevel = active && active.id === flight?.run ? flight.access : undefined
  const pendingChange = runningLevel && access.level && runningLevel !== access.level
  const retryable =
    recover || (!!current && runs.some((r) => r.id === current && !running(r) && r.status !== 'SUCCEEDED'))
  const reading = useRef(0)
  const revision = useRef(0)
  const [readback, setReadback] = useState<{
    completed?: CompletedTurn
    state: 'loading' | 'failed' | 'stale'
  }>()
  // A cancelled or failed turn keeps its ID for the report and re-editing.
  const waitingForTurn = !!(submitting || active || (current && !retryable) || readback)
  const loadSession = useCallback(
    async (completed?: CompletedTurn) => {
      const ticket = ++reading.current
      setReadback({ completed, state: 'loading' })
      try {
        const next = await api.call('session', { id: sessionId })
        if (ticket !== reading.current || !reader.current?.isConnected) return
        if (!sessionReady(next, sessionId, revision.current, completed)) {
          setReadback({ completed, state: 'stale' })
          return
        }
        revision.current = next.revision
        setCaptured(next)
        setReadback(undefined)
        if (completed) clearSent(chatKey, completed.run)
        else if (current && savedRun(next, current)) clearSent(chatKey, current)
      } catch {
        if (ticket === reading.current) setReadback({ completed, state: 'failed' })
      }
    },
    [sessionId, chatKey, clearSent, current],
  )
  useEffect(() => {
    if (session && !reading.current) void loadSession()
  }, [session, loadSession])
  const messages = useMemo(
    () => transcript(captured?.messages ?? [], !!runtime.workspace, captured?.receipts),
    [captured, runtime.workspace],
  )
  const questions = useMemo(
    () => (captured?.receipts?.some((r) => r?.historyReduction) ? eligibleQuestions(captured.messages) : []),
    [captured],
  )
  function appendHistory(text: string) {
    const next = employeeRoute(directory, text, {
      auto: autoTeam,
      solo,
      allowModel: false,
      employees: note?.employees,
      localOnly: note?.localOnly,
    })
    if (
      next.kind !== 'model' ||
      redirect.kind !== 'model' ||
      next.solo !== redirect.solo ||
      next.staff.length !== eligible.length ||
      next.staff.some((person, i) => person.id !== eligible[i].id)
    )
      return '这段文字会改变当前的发送范围，请只选中要求正文。'
    const view = reader.current
    const atEnd = view && view.scrollHeight - view.scrollTop - view.clientHeight < 32
    setDraft(text)
    allowModel(undefined)
    requestAnimationFrame(() => {
      const field = input.current
      if (field?.value !== text) return
      field.focus()
      field.setSelectionRange(text.length, text.length)
      field.scrollTop = field.scrollHeight
      if (atEnd && view.isConnected) view.scrollTop = view.scrollHeight
    })
  }
  // A read error shrinks the viewport and keeps the live result mounted.
  // Reveal that result once, then leave scrolling under the reader's control.
  const interruptedTurn = readback?.state !== 'loading' ? readback?.completed?.run : undefined
  useEffect(() => {
    const node = reader.current
    if (!node || offset !== 0) return
    node.scrollTop = node.scrollHeight
    if (!tracked || !node.firstElementChild) return
    // Keep a live plan in view as rows arrive, but allow the user to read earlier messages.
    let follow = true
    const moved = () => {
      follow = node.scrollHeight - node.scrollTop - node.clientHeight < 32
    }
    const resize = new ResizeObserver(() => {
      if (follow) node.scrollTop = node.scrollHeight
    })
    resize.observe(node)
    resize.observe(node.firstElementChild)
    node.addEventListener('scroll', moved)
    return () => {
      node.removeEventListener('scroll', moved)
      resize.disconnect()
    }
  }, [tracked, captured, offset, interruptedTurn])
  useEffect(() => {
    if (split === undefined) return
    const dismiss = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !document.querySelector('[role="dialog"]:not([popover]),:popover-open')
      )
        show(undefined)
    }
    document.addEventListener('keydown', dismiss)
    return () => document.removeEventListener('keydown', dismiss)
  }, [split])
  const { rows, teamCount, hasMore } = useMemo(() => chatWindow(messages, offset), [messages, offset])
  const panelFor = (id: number): WorkPanel => ({
    target: split === id ? rail : null,
    toggle: () => show(split === id ? undefined : id),
    office: office?.turn === id ? office.view : undefined,
    setOffice: (view) => setOffice(view && { turn: id, view }),
  })
  async function submit() {
    if (!draft.trim() || submitting || !worker || pendingMention || readback) return
    if (active) return toast('上一轮还未结束，已保留当前草稿。')
    if (!access.ready) return toast('正在核对当前会话权限，草稿已保留。')
    if (attached && (attached.scope.model !== selectedModel || !runtime.personal || worker !== 'assistant'))
      return toast('会话或模型已改变，请重新选择引用范围。', true)
    if (attached && (redirect.kind === 'web' || eligible.length))
      return toast('当前知识只用于获准的任务。请先移除点名或取消本轮引用。', true)
    if (redirect.kind === 'web') {
      if (access.level === 'read') return toast('只读会话不允许启动网页操作，请先切换权限。', true)
      setModal({ kind: 'web', ...redirect.setup, employee: redirect.employee, text: draft, chatKey })
      return
    }
    if (redirect.kind === 'check') {
      toast(redirect.hint, true)
      return
    }
    if (!note) return
    show(undefined)
    setOffice(undefined)
    markSent(chatKey, { request: note })
    try {
      const result = await api.call('start', {
        task: draft,
        worker,
        session: sessionId,
        ...(attached ? { knowledge: { ...attached.scope, namespace: runtime.namespace } } : {}),
        ...(access.enabled ? { displayedAccess: access.level } : {}),
        ...(collaborate
          ? {
              autoTeam: true,
              ...(eligible.length
                ? { employees: eligible.map(assignmentFor) }
                : access.level !== 'read' && !tooManyWeb
                  ? { webEmployees: webProfiles(webStaff) }
                  : {}),
            }
          : {}),
        ...(role && role.models.length > 1 && selectedModel ? { model: selectedModel } : {}),
      })
      if (attached) knowledge.clear()
      allowModel(undefined)
      setRecover(false)
      editDraft(chatKey, { ...note, text: '' }, note)
      reveal(teamCount)
      markSent(chatKey, {
        request: note,
        run: result.id,
        access: access.level,
        before: captured?.revision ?? 0,
        usedKnowledge: !!attached,
      })
      if (runtime.personal && selectedModel && role && role.models.length > 1)
        try {
          localStorage.setItem(choiceKey, selectedModel)
        } catch {
          toast('消息已发送，但无法在本机记住会话模型。', true)
        }
      setOffset(0)
      await refreshRuns()
    } catch (e) {
      clearSent(chatKey)
      report(e)
    }
  }
  const [taking, setTaking] = useState(false)
  async function stopTurn(edit: boolean) {
    if (!active || (edit && !submitted) || taking) return
    setTaking(true)
    try {
      const reply = await api.call('cancel', { id: active.id })
      if (reply.cancelled && !edit) toast('已请求停止后续执行。已完成的操作会保留。')
      else if (reply.cancelled) {
        keepSolo(chatKey, active.id)
        if (flight) editDraft(chatKey, { ...flight.request, solo: true }, null)
        toast(
          draft
            ? '已请求停止，保留了下一条草稿。清空草稿后可重新编辑原问题，由主 Agent 独立处理。'
            : '已请求停止后续执行，已产生的用量仍可能计费。请核对草稿再发送。',
        )
      } else toast('这次协作已结束，请先查看结果。')
      await refreshRuns()
    } catch (e) {
      report(e)
    } finally {
      setTaking(false)
    }
  }
  async function fork() {
    try {
      const destination = 'fork-' + crypto.randomUUID()
      await api.call('fork', { id: sessionId, destination })
      // A new search or navigation takes precedence over a late fork response.
      if (
        reader.current?.isConnected &&
        !document.querySelector('[role="dialog"]:not([popover]),:popover-open')
      )
        openChat(destination)
      toast('已创建会话分支')
      await refreshRuns()
    } catch (e) {
      report(e)
    }
  }
  const finished = useCallback(
    (value: RunView) => {
      if (value.result && value.result.status !== 'SUCCEEDED') setRecover(true)
      if (value.result?.status === 'SUCCEEDED') {
        if (!session && reader.current?.isConnected) setSession(sessionId)
        void loadSession({ run: value.run.id, before: flight?.before })
      }
    },
    [loadSession, sessionId, setSession, session, flight?.before],
  )
  const latest = runs.find((r) => r.session === sessionId)
  const role = library.roles.find((r) => r.id === worker)
  const [override, setOverride] = useState(
    () => attached?.scope.model || note?.model || (runtime.personal && localStorage.getItem(choiceKey)) || '',
  )
  const home = welcome && !messages.length && !tracked && !submitted
  const preferred = override || (latest?.worker === worker && latest.model) || ''
  const selectedModel = role?.models.includes(preferred) ? preferred : role?.models[0]
  const fullSource = selectedModel
    ? modelName(selectedModel)
    : health.backend?.models.length === 1
      ? health.backend.models[0].model
      : runtime.name
  const caption = selectedModel && runtime.modelLabels?.[selectedModel]
  const reuse =
    runtime.personal && worker === 'assistant' && selectedModel
      ? {
          session: sessionId,
          model: selectedModel,
          blocked: attached
            ? '请先移除当前引用，草稿会保留。'
            : waitingForTurn || !access.ready
              ? '请等本轮结束并读取会话后再引用。'
              : redirect.kind !== 'model' || eligible.length || pendingMention
                ? '知识仅供主 Agent 核对。请先检查点名或本地任务。'
                : '',
          focus: () => input.current?.focus({ preventScroll: true }),
        }
      : undefined
  const source =
    caption && !role?.models.some((id) => id !== selectedModel && runtime.modelLabels?.[id] === caption)
      ? caption
      : fullSource
  return (
    <div className="conversation-space">
      <div
        className={home ? 'conversation chat-home' : 'conversation'}
        data-worker={worker}
        role="region"
        aria-label={runtime.personal ? '与主 Agent 对话' : '会话'}
      >
        <div className="chat-reader box-scroll" ref={reader} hidden={home}>
          <div className="chat-limit stack gap20">
            <div className="split local-toolbar">
              <div className="r">
                {local && (
                  <Button
                    aria-label="本地任务"
                    className="tonal small"
                    icon="folder"
                    title={local.path}
                    onClick={() => setModal({ kind: 'local', chatKey })}
                  >
                    <span className="clip">本地任务 · {runtime.name}</span>
                  </Button>
                )}
                {!runtime.personal && <small>{sessionId}</small>}
              </div>
              <div className="r">
                {latest && (
                  <Button className="textbtn" icon="waveform" onClick={() => openRun(latest.id)}>
                    {teamCount ? '最近工作记录' : '工作记录'}
                  </Button>
                )}
                {captured && (
                  <Button
                    icon="branch"
                    disabled={!!active || !!readback}
                    className="ghost small"
                    onClick={fork}
                  >
                    分支
                  </Button>
                )}
              </div>
            </div>
            {!home && !messages.length && !tracked && !readback && (
              <div className="chat-intro">
                <AgentArt size={76} />
                <h1>{local ? '一起处理本地文件' : '开始一段新会话'}</h1>
                <p className="local-intro">
                  {local
                    ? '可以查找文件、整理纪要和复核表格。' +
                      (local.write ? '请在输入框查看本次访问权限。' : '当前目录只读。')
                    : '选择已注册的 Agent 或团队。模型与工具权限由当前工作区提供。'}
                </p>
              </div>
            )}
            {hasMore && (
              <Button className="ghost" onClick={() => setOffset(offset + 60)}>
                显示更早的消息
              </Button>
            )}
            {rows.map(({ message: m, index, teamIndex }) =>
              m.team ? (
                <AutoProgress
                  key={index}
                  tasks={m.team}
                  saved={{ session: sessionId, receipt: m.receipt }}
                  reveal={
                    revealTeam === teamIndex &&
                    m.team.every((t) => t.status === 'done') &&
                    teamIndex === teamCount - 1
                  }
                  panel={panelFor(teamIndex)}
                />
              ) : m.web ? (
                <WebHandoff key={index} receipt={m.web} enabled={access.ready && access.level !== 'read'} />
              ) : m.hired ? (
                <div className="r gap8 hiring-receipt" key={index}>
                  <Icon name="check" size={16} />
                  <span className="wrap">已创建员工 · {m.hired}</span>
                  <Button className="small ghost" onClick={() => go('employees')}>
                    查看名册
                  </Button>
                </div>
              ) : m.role === 'USER' ? (
                <div key={index} className="kb-user-row">
                  {runtime.personal && <SaveMessage text={m.text} answer={false} />}
                  <pre className="user-bubble wrap">{m.text}</pre>
                </div>
              ) : (
                <div className="kb-answer" key={index}>
                  <MessageCitations values={m.localReferences} reuse={reuse}>
                    {(cite) => (
                      <Answer
                        cite={cite}
                        text={m.text}
                        author={
                          runtime.personal && m.receipt?.worker === 'assistant'
                            ? assignments.assistant
                            : undefined
                        }
                      />
                    )}
                  </MessageCitations>
                  {m.final && m.receipt?.historyReduction && (
                    <ContextHistory
                      key={m.receipt.runId}
                      receipt={m.receipt}
                      messages={captured?.messages ?? []}
                      questions={questions}
                      draft={draft}
                      blocked={
                        attached
                          ? '请先移除本轮引用，再补入此前的要求。'
                          : waitingForTurn
                            ? '请等当前任务与会话读取完成。'
                            : redirect.kind !== 'model' || note?.localOnly
                              ? '请先核对当前草稿的发送范围。'
                              : undefined
                      }
                      append={appendHistory}
                    />
                  )}
                </div>
              ),
            )}
            {!!submitted && <pre className="user-bubble wrap">{submitted}</pre>}
            {tracked && (
              <div className="chat-step" data-live={!!active}>
                <RunPane
                  id={tracked}
                  key={tracked}
                  workPanel={panelFor(teamCount)}
                  onFinish={finished}
                  compact
                  takeover={
                    active && submitted && runtime.personal
                      ? { pending: taking, take: () => void stopTurn(true) }
                      : undefined
                  }
                />
                {retryable && submitted && !draft && (
                  <Button
                    icon="back"
                    className="tonal small"
                    onClick={() => {
                      setDraft(submitted, worker, override, flight?.request)
                      input.current?.focus()
                    }}
                  >
                    重新编辑问题
                  </Button>
                )}
              </div>
            )}
          </div>
        </div>
        <div className="chat-dock">
          <div className="chat-limit stack gap12">
            {readback && readback.state !== 'loading' && (
              <div className="chat-readback" role="alert">
                <Icon name="triangle" size={16} />
                <span className="grow">
                  {readback.completed && '本轮已完成。'}
                  {readback.state === 'stale' ? '会话尚未更新。' : '暂时无法读取会话。'}
                  重新读取不会再次执行任务。
                </span>
                <Button className="tonal small" onClick={() => void loadSession(readback.completed)}>
                  重新读取会话
                </Button>
              </div>
            )}
            {home && (
              <div className="chat-greeting">
                <div className="chat-identity" data-worker={worker}>
                  <AgentArt size={63} />
                  <span>{worker ? assignments.assistant : '主 Agent 不可用'}</span>
                </div>
                <h1>想先处理什么？</h1>
              </div>
            )}
            <div className="prompt-box">
              {mentions.list}
              {attached && (
                <div className="kb-attached">
                  <Icon name="book" />
                  <b className="clip">{attached.label}</b>
                  <small className="clip">{attached.details} · 仅本轮</small>
                  <IB label="移除本轮引用" icon="close" onClick={knowledge.clear} />
                </div>
              )}
              <textarea
                ref={input}
                {...mentions.props}
                autoFocus={needsTask || eligible.length > 0}
                className="jinput"
                aria-label="会话输入"
                value={draft}
                maxLength={128000}
                rows={2}
                placeholder={
                  local
                    ? '描述需要处理的文件或任务…'
                    : runtime.personal
                      ? autoTeam
                        ? roster.people.length + roster.entries.length
                          ? '告诉我你的目标，或用 @员工名称 开头点名…'
                          : '告诉主 Agent 你想完成什么…'
                        : '给主 Agent 发消息…'
                      : '输入目标或继续当前任务…'
                }
                onChange={(e) => {
                  setDraft(e.target.value)
                  allowModel(undefined)
                  mentions.typed(e.target)
                }}
                onKeyDown={(e) => {
                  mentions.keyDown(e)
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault()
                    void submit()
                  }
                }}
              />
              <div className="prompt-tools">
                {runtime.personal ? (
                  <>
                    <IB
                      label="添加本地任务"
                      icon="add"
                      size={21}
                      className="chat-add"
                      onClick={() => setModal({ kind: 'local', chatKey })}
                    />
                    <AccessPicker access={access} disabled={submitting} />
                    <IB
                      icon="book"
                      label="引用知识库"
                      title="为本轮选择知识库资料"
                      disabled={!!active || submitting}
                      onClick={() => knowledge.open({ pick: true, model: selectedModel })}
                    />
                    {mentions.button}
                  </>
                ) : (
                  <Select
                    label="运行角色"
                    className="chat-target"
                    describe={(id) => ({
                      icon: choices.find((w) => w.name === id)?.kind === 'team' ? 'users' : 'person',
                    })}
                    value={worker}
                    disabled={!!active || submitting}
                    items={choices.map((w) => [w.name, w.name + (w.kind === 'team' ? ' · 团队' : '')])}
                    change={(next) => {
                      setWorker(next)
                      setOverride('')
                      if (draft) setDraft(draft, next, '')
                    }}
                  />
                )}
                {localHint && !needsTask && !choosing && !changed ? (
                  <span className="web-route-chip clip" role="status">
                    <Icon name="lock" size={14} />
                    {localHint}
                  </span>
                ) : (
                  <>
                    {runtime.personal && (
                      <Hit
                        className="auto-mode"
                        icon="flow"
                        size={15}
                        aria-label="自动协作"
                        aria-pressed={!attached && autoTeam && !solo}
                        disabled={!!attached || !!active || submitting}
                        title={
                          attached
                            ? '本轮按知识引用范围执行'
                            : autoTeam && !solo
                              ? '主 Agent 根据本轮目标、上下文和已启用员工的职责决定是否分工。点击关闭'
                              : '当前由主 Agent 独立处理。点击启用自动协作'
                        }
                        onClick={() => {
                          if (autoTeam && !solo) setAutoTeam(false)
                          else resumeCollaboration()
                        }}
                      >
                        {attached
                          ? attached.scope.grant
                            ? '授权员工'
                            : '仅主 Agent'
                          : autoTeam && !solo
                            ? '自动协作'
                            : '独立处理'}
                      </Hit>
                    )}
                    <span className="grow" />
                    {role && role.models.length > 1 ? (
                      <Select
                        label="会话模型"
                        className="chat-model"
                        caption={source}
                        describe={(id) => ({
                          ...modelDetails(id),
                          badge: id === role.models[0] ? '默认' : undefined,
                        })}
                        value={selectedModel ?? ''}
                        disabled={!!attached || !!active || submitting}
                        items={role.models.map((id) => [id, modelName(id)])}
                        change={(next) => {
                          setOverride(next)
                          if (draft) setDraft(draft, worker, next)
                        }}
                      />
                    ) : (
                      <Hit
                        className="chat-source"
                        aria-label="配置会话模型"
                        title={fullSource + ' · 配置会话模型'}
                        onClick={() => setModal({ kind: 'models' })}
                      >
                        <span className="clip">{source}</span>
                        <Icon name="tune" size={14} />
                      </Hit>
                    )}
                    {role && role.models.length > 1 && (
                      <IB
                        label="配置会话模型"
                        icon="tune"
                        className="small"
                        onClick={() => setModal({ kind: 'models' })}
                      />
                    )}
                  </>
                )}
                {localHint && !needsTask && !choosing && !changed && <span className="grow" />}
                {runtime.workspace && (
                  <Hit
                    className="chat-folder"
                    aria-label="切换工作目录"
                    icon="folder"
                    size={15}
                    title={
                      runtime.workspace.path +
                      ' · ' +
                      (runtime.workspace.write && access.level ? permissions[access.level].name : '只读') +
                      ' · 点击切换'
                    }
                    onClick={() => setModal({ kind: 'local', chatKey })}
                  >
                    <span className="clip">{runtime.workspace.name}</span>
                    <Icon name="down" size={12} />
                  </Hit>
                )}
                {active ? (
                  <IB
                    label="停止本轮任务"
                    title="停止主 Agent 和受派员工的后续执行"
                    className="chat-send chat-stop"
                    icon="stop"
                    size={17}
                    disabled={taking}
                    onClick={() => void stopTurn(false)}
                  />
                ) : (
                  <>
                    <small className="chat-shortcut">
                      {runtime.platform === 'darwin' ? '⌘' : 'Ctrl'} + Enter
                    </small>
                    <IB
                      label="运行"
                      title={runtime.platform === 'darwin' ? '发送 (⌘ + Enter)' : '发送 (Ctrl + Enter)'}
                      className="primary chat-send"
                      size={19}
                      icon="up"
                      disabled={
                        !!active ||
                        submitting ||
                        !draft.trim() ||
                        !worker ||
                        !access.ready ||
                        pendingMention ||
                        !!readback
                      }
                      onClick={submit}
                    />
                  </>
                )}
              </div>
            </div>
            {tooManyWeb && collaborate && (
              <small className="turn-grant" role="status">
                超过 100 位网页员工已开启自动协作。暂停网页派工，请在「我的员工」调整。其他任务仍可继续。
              </small>
            )}
            {pendingChange && (
              <small className="turn-grant" role="status">
                本轮仍按「{permissions[runningLevel].name}」执行。下次发送使用「
                {permissions[access.level!].name}」。
              </small>
            )}
            {choosing ? null : needsTask ? (
              <small className="center mention-task" role="status">
                {redirect.hint}。
              </small>
            ) : redirect.kind === 'check' ? (
              <div className="web-routing" role="alert">
                <Icon name="lock" size={14} />
                <span>已暂停发送。{redirect.hint}。</span>
                {changed && (
                  <Button
                    className="small tonal"
                    onClick={() => {
                      input.current?.focus()
                      input.current?.setSelectionRange(changed.start, changed.end)
                    }}
                  >
                    选中原点名
                  </Button>
                )}
                {(redirect.reason === 'mention' || redirect.reason === 'web-mention') &&
                  (solo || !autoTeam) && (
                    <Button className="small tonal" onClick={resumeCollaboration}>
                      启用自动协作
                    </Button>
                  )}
                {redirect.allowModel && (
                  <Button className="small tonal" onClick={() => allowModel(note)}>
                    改为发给会话模型
                  </Button>
                )}
              </div>
            ) : localHint ? (
              <div role="status" className="web-routing">
                <Icon name="lock" size={14} />
                <span>
                  {redirect.kind === 'web' && redirect.employee ? '发送后先核对工作内容。' : ''}
                  仅在本机处理，不发送给模型
                </span>
              </div>
            ) : !attached && retryable && flight?.usedKnowledge && submitted === draft ? (
              <small className="center" role="status">
                仅恢复了问题。需要上轮资料时，请重新选择引用。
              </small>
            ) : eligible.length ? (
              <small className="center">
                本次仅可指派 {eligible.map((p) => p.name).join('、')}，由主 Agent 安排具体分工。
              </small>
            ) : independent ? (
              <small className="center web-solo">这次由主 Agent 独立处理。发送后恢复原设置。</small>
            ) : pendingChange ? null : home ? (
              <FirstActions
                chatKey={chatKey}
                draft={draft}
                hint={staffingHint(roster, {
                  auto: autoTeam,
                  collaboration: collaborate,
                  web: access.level !== 'read' && !tooManyWeb,
                  knowledge: attached ? (attached.scope.grant ? 'granted' : 'main') : undefined,
                })}
                create={() => setModal({ kind: 'person', origin: input.current })}
              />
            ) : (
              <small className="center">
                {access.level === 'full'
                  ? '完全访问仅限本会话。终端命令可访问其他目录和网络。'
                  : runtime.workspace
                    ? '读取的内容可能发送给当前模型。'
                    : '对话将发送至当前配置的模型。'}
              </small>
            )}
          </div>
        </div>
      </div>
      <button type="button" className="crew-scrim" aria-label="收起分栏" onClick={() => show(undefined)} />
      <div className="crew-outlet" ref={attachRail} />
    </div>
  )
}

function WebHandoff({ receipt, enabled }: { receipt: import('./auto-team').WebHandoff; enabled: boolean }) {
  const { roster, setModal } = useDesk()
  const resolve = () =>
    !roster.damaged
      ? roster.entries.find(
          (e) => e.automatic && e.id === receipt.id && e.name === receipt.name && e.mode === receipt.mode,
        )
      : undefined
  const current = resolve()
  return (
    <section className="web-handoff r gap10">
      <AgentArt index={1} size={38} />
      <div className="stack tight grow">
        <b className="wrap">{receipt.name}</b>
        <small>
          {!current
            ? '员工档案已变更或停用'
            : !enabled
              ? '需要允许网页操作后才能继续'
              : '在本机登录并核对操作范围。每次继续都会重新确认。'}
        </small>
      </div>
      <Button
        className="tonal small"
        disabled={!current || !enabled}
        onClick={() => {
          const employee = resolve()
          if (enabled && employee) setModal({ kind: 'web', employee })
        }}
      >
        在本机继续
      </Button>
    </section>
  )
}
