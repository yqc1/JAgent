import { formatApproval } from '../../sdk/shared/approval'
import { runProblem } from '../shared/provider-errors'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { localTool } from './local-capabilities'
import { AutoProgress } from './AutoProgress'
import { liveSteps, transcript } from './auto-team'
import { employeeRoute } from '../shared/employee-route'
import { assignmentFor } from '../shared/employees'
import { StaffRouting, Idea } from './web/TextEmployee'
import { chatTargets } from './chat-targets'
import { assignments } from '../shared/models'
import type { Approval, RunEvent, RunInfo, RunView, Session } from '../shared/contracts'
import { api, useDesk } from './controller'
import { Answer, FormattedAnswer } from './Answer'
import { Button, Face, Hit, IB, Icon, Modal, Notice, Pill, Select, time, errorText } from './ui'
import { riskNames } from './model'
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
  request,
  caller,
  act,
  disabled,
}: {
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
        roster.checkNew({ rules: '', ...args, id: '00000000-0000-0000-0000-000000000000', active: true })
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
          确认后加入「我的员工」，按职责接活。与主 Agent
          共用工作目录，写入和命令需另行授权。不会开启定时任务。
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
        return { ...s, timeline: timeline.slice(-200), deltas }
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
  label,
  compact = false,
}: {
  id: string
  onFinish?: (value: RunView) => void
  onActivity?: (value: Activity) => void
  takeover?: { pending: boolean; take: () => void }
  label?: string
  compact?: boolean
}) {
  const { report, toast, refreshRuns, modelName, runtime, label: roleLabel } = useDesk()
  const { view, timeline, deltas, error, gap } = useTracking(id)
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
  const tasks = liveSteps(timeline, !!result)
  const lastTool =
    runtime.workspace && timeline.findLast((e) => e.type === 'TOOL_REQUESTED' || e.type === 'TOOL_FINISHED')
  const lastName = lastTool ? localTool(String(lastTool.data.tool))?.label : undefined
  const focused = compact && tasks.length > 0 && !result
  return (
    <div className="stack gap12 run-pane">
      <div className="split">
        <div className="r">
          <Icon name="waveform" />
          <b className="clip">{label ?? (runtime.personal ? roleLabel(run.worker) : run.worker)}</b>
          <RunStatus run={run} />
        </div>
        {running(run) && (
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
      <AutoProgress tasks={tasks} live={!result} interrupted={!!result && result.status !== 'SUCCEEDED'} />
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
                  <span className="clip">{String(event.data.tool ?? event.data.status ?? '')}</span>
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

const sample =
  'public String load(String id) {\n    try { return cache.get(id); }\n    catch (Exception e) { System.out.println(id); return null; }\n}'
const writingSample =
  '把下面的会议记录整理成待办表，列出负责人、截止日期和待确认事项。\n\n周一例会：小陈周三提交报价，小林周四核对库存。客户的到货日期还没确认。'

function FirstActions({
  draft,
  write,
  chatKey,
}: {
  draft: string
  chatKey: string
  write: (text: string) => void
}) {
  const { setModal, autoTeam, roster, go } = useDesk()
  const typed = !!draft.trim()
  return (
    <div className="welcome-actions" aria-label="会话快捷操作">
      {typed ? (
        <small className="auto-advice">
          {autoTeam
            ? '由主 Agent 处理。读取内容可能发送给当前模型。'
            : '主 Agent 独立处理，本工作区已关闭自动协作。'}
        </small>
      ) : (
        <>
          <button type="button" onClick={() => write(writingSample)}>
            <Icon name="msg" size={16} />
            <b>试写会议待办</b>
          </button>
          <button type="button" onClick={() => go('employees')}>
            <Icon name="users" size={16} />
            <b>{roster.people.length + roster.entries.length ? '查看我的员工' : '创建第一位员工'}</b>
          </button>
        </>
      )}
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
    demo,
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
  const choiceKey = 'chat-model:' + runtime.namespace + ':' + chatKey
  const welcome = runtime.personal && !local && !session
  const note = chatDrafts.get(chatKey)
  const draft = note?.text ?? ''
  const solo = !!note?.solo
  const goSolo = (value: boolean) => {
    if (note) editDraft(chatKey, { ...note, solo: value }, note)
  }
  const [dismissed, dismiss] = useState(false)
  const [approved, allowModel] = useState<typeof note>()
  const directory = runtime.personal ? roster : undefined
  const redirect = employeeRoute(directory, draft, {
    localOnly: note?.localOnly,
    createTool: !!runtime.workspace,
    auto: autoTeam,
    solo,
    allowModel: !!note && note === approved,
  })
  const hire = redirect.kind === 'model' ? redirect.hire : undefined
  const missingRepo =
    runtime.workspace &&
    !runtime.workspace.repository &&
    /git\b|提交记录|提交日报/i.test(draft) &&
    redirect.kind === 'model'
  const localHint = redirect.kind === 'model' ? '' : redirect.hint
  const eligible = redirect.kind === 'model' ? redirect.staff : []
  const suggestion = !dismissed && redirect.kind === 'model' ? redirect.suggestion : undefined
  const independent = solo || (redirect.kind === 'model' && redirect.solo)
  const setDraft = (text: string, who = worker, model = override, source = note) => {
    editDraft(chatKey, { text, worker: who, model, solo: source?.solo, localOnly: source?.localOnly })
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
  const active = runs.find((r) => r.session === sessionId && running(r))
  const tracked = current ?? active?.id
  const retryable =
    recover || (!!current && runs.some((r) => r.id === current && !running(r) && r.status !== 'SUCCEEDED'))
  const loadSession = useCallback(async () => {
    try {
      setCaptured(await api.call('session', { id: sessionId }))
    } catch (e) {
      report(e)
    }
  }, [sessionId, report])
  useEffect(() => {
    if (session) void loadSession()
  }, [session, loadSession])
  const messages = useMemo(
    () => transcript(captured?.messages ?? [], !!runtime.workspace),
    [captured, runtime.workspace],
  )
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
  }, [tracked, captured, offset])
  async function submit() {
    if (!draft.trim() || active || submitting || !worker) return
    if (redirect.kind === 'person') {
      setModal({ kind: 'person', idea: redirect.idea, sourceText: draft, chatKey })
      return
    }
    if (redirect.kind === 'web') {
      setModal({ kind: 'web', ...redirect.setup, employee: redirect.employee, text: draft, chatKey })
      return
    }
    if (redirect.kind === 'check') {
      toast(redirect.hint, true)
      return
    }
    if (!note) return
    markSent(chatKey, note)
    try {
      const result = await api.call('start', {
        task: draft,
        worker,
        session: sessionId,
        ...(eligible.length ? { autoTeam: true, employees: eligible.map(assignmentFor) } : {}),
        ...(role && role.models.length > 1 && selectedModel ? { model: selectedModel } : {}),
      })
      allowModel(undefined)
      dismiss(false)
      setRecover(false)
      editDraft(chatKey, { ...note, text: '' }, note)
      markSent(chatKey, note, result.id)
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
  async function takeOver() {
    if (!active || !submitted || taking) return
    setTaking(true)
    try {
      const reply = await api.call('cancel', { id: active.id })
      if (reply.cancelled) {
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
      if (reader.current?.isConnected && !document.querySelector('[role="dialog"]')) openChat(destination)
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
        void loadSession().then(() => {
          clearSent(chatKey, value.run.id)
        })
      }
    },
    [loadSession, sessionId, setSession, session, clearSent, chatKey],
  )
  const latest = runs.find((r) => r.session === sessionId)
  const role = library.roles.find((r) => r.id === worker)
  const [override, setOverride] = useState(
    () => note?.model || (runtime.personal && localStorage.getItem(choiceKey)) || '',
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
  const source =
    caption && !role?.models.some((id) => id !== selectedModel && runtime.modelLabels?.[id] === caption)
      ? caption
      : fullSource
  return (
    <div className={home ? 'conversation chat-home' : 'conversation'}>
      <div className="chat-reader box-scroll" ref={reader} hidden={home}>
        <div className="chat-limit stack gap20">
          <div className="split local-toolbar">
            <div className="r">
              {demo && (
                <Pill icon="code" tone="purple">
                  离线代码审查
                </Pill>
              )}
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
              {latest && !tracked && (
                <Button className="textbtn" icon="waveform" onClick={() => openRun(latest.id)}>
                  执行过程
                </Button>
              )}
              {captured && (
                <Button icon="branch" disabled={!!active} className="ghost small" onClick={fork}>
                  分支
                </Button>
              )}
            </div>
          </div>
          {!home && !messages.length && !tracked && (
            <div className="chat-intro">
              <Face id="atlas" size={78} />
              <h1>{demo ? '一起检查一段 Java 代码' : local ? '一起处理本地文件' : '开始一段新会话'}</h1>
              <p className="local-intro">
                {local
                  ? '可以查找文件、整理纪要和复核表格。' +
                    (local.write ? '每次修改都需要你确认。' : '当前目录只读。')
                  : demo
                    ? '离线规则会检查接口契约和运行可靠性，无需模型密钥。'
                    : '选择已注册的 Agent 或团队。模型与工具权限由当前工作区提供。'}
              </p>
              {local?.practice && (
                <div className="r wrap gap10 practice-prompts">
                  {[
                    ['梳理会议待办', '读取会议纪要.md，按负责人和截止日梳理待办，列出待确认事项。'],
                    ['核对差旅报销', '根据差旅报销.csv 核对票据，汇总材料齐全的金额并列出待补项目。'],
                    ['查找待确认事项', '在工作目录中查找“待确认”，列出相关文件和原句。'],
                  ].map(([label, text]) => (
                    <Button
                      className="tonal"
                      icon="right"
                      key={label}
                      disabled={!!draft.trim()}
                      onClick={() => {
                        setDraft(text)
                        input.current?.focus()
                      }}
                    >
                      {label}
                    </Button>
                  ))}
                </div>
              )}
              {demo && (
                <Button
                  className="tonal"
                  icon="code"
                  onClick={() => {
                    setDraft(sample)
                    input.current?.focus()
                  }}
                >
                  载入示例代码
                </Button>
              )}
            </div>
          )}
          {messages.length > 60 + offset && (
            <Button className="ghost" onClick={() => setOffset(offset + 60)}>
              显示更早的消息
            </Button>
          )}
          {messages.slice(-(60 + offset)).map((m, i) =>
            m.team ? (
              <AutoProgress key={i} tasks={m.team} />
            ) : m.hired ? (
              <div className="r gap8 hiring-receipt" key={i}>
                <Icon name="check" size={16} />
                <span className="wrap">已创建员工 · {m.hired}</span>
                <Button className="small ghost" onClick={() => go('employees')}>
                  查看名册
                </Button>
              </div>
            ) : m.role === 'USER' ? (
              <pre className="user-bubble wrap" key={i}>
                {m.text}
              </pre>
            ) : (
              <Answer
                key={i}
                text={m.text}
                author={
                  runtime.personal && latest?.worker === 'assistant' ? assignments.assistant : undefined
                }
              />
            ),
          )}
          {!!submitted && <pre className="user-bubble wrap">{submitted}</pre>}
          {tracked && (
            <div className="chat-step" data-live={!!active}>
              <RunPane
                id={tracked}
                key={tracked}
                onFinish={finished}
                compact
                takeover={
                  active && submitted && runtime.personal
                    ? { pending: taking, take: () => void takeOver() }
                    : undefined
                }
              />
              {retryable && submitted && !draft && (
                <Button
                  icon="back"
                  className="tonal small"
                  onClick={() => {
                    setDraft(submitted, worker, override, flight?.request)
                    setRecover(false)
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
          {home && (
            <div className="chat-greeting">
              <Face id="atlas" size={56} />
              <h1>想先处理什么？</h1>
            </div>
          )}
          <div className="prompt-box">
            <textarea
              ref={input}
              className="jinput"
              aria-label="会话输入"
              value={draft}
              maxLength={128000}
              rows={2}
              placeholder={
                demo
                  ? '粘贴 Java 代码，或载入示例…'
                  : local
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
                if (!e.target.value) dismiss(false)
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault()
                  void submit()
                }
              }}
            />
            <div className="prompt-tools">
              {runtime.personal ? (
                <span className="chat-identity" data-worker={worker}>
                  <Icon name="spark" size={16} />
                  {worker ? assignments.assistant : '主 Agent 不可用'}
                </span>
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
              {localHint ? (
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
                      aria-pressed={autoTeam && !solo}
                      disabled={!!active || submitting}
                      title={
                        autoTeam && !solo
                          ? '主 Agent 会按关键词分给已启用的员工。未匹配时独立处理。点击关闭'
                          : '当前由主 Agent 独立处理。点击启用自动协作'
                      }
                      onClick={() => {
                        if (solo) goSolo(false)
                        else setAutoTeam(!autoTeam)
                      }}
                    >
                      {autoTeam && !solo ? '自动协作' : '独立处理'}
                    </Hit>
                  )}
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
                      disabled={!!active || submitting}
                      items={role.models.map((id) => [id, modelName(id)])}
                      change={(next) => {
                        setOverride(next)
                        if (draft) setDraft(draft, worker, next)
                      }}
                    />
                  ) : (
                    !demo && (
                      <Hit
                        className="chat-source"
                        aria-label="配置会话模型"
                        title={fullSource + ' · 配置会话模型'}
                        onClick={() => setModal({ kind: 'models' })}
                      >
                        <span className="clip">{source}</span>
                        <Icon name="tune" size={14} />
                      </Hit>
                    )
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
              <span className="grow" />
              {runtime.workspace && (
                <Hit
                  className="chat-folder"
                  aria-label="切换工作目录"
                  icon="folder"
                  size={15}
                  title={
                    runtime.workspace.path +
                    ' · ' +
                    (runtime.workspace.write ? '写入需确认' : '只读') +
                    ' · 点击切换'
                  }
                  onClick={() => setModal({ kind: 'local', chatKey })}
                >
                  <span className="clip">{runtime.workspace.name}</span>
                  <Icon name="down" size={12} />
                </Hit>
              )}
              <small className="chat-shortcut">{runtime.platform === 'darwin' ? '⌘' : 'Ctrl'} + Enter</small>
              <IB
                label="运行"
                title={runtime.platform === 'darwin' ? '发送 (⌘ + Enter)' : '发送 (Ctrl + Enter)'}
                className="primary chat-send"
                size={19}
                icon="up"
                disabled={!!active || submitting || !draft.trim() || !worker}
                onClick={submit}
              />
            </div>
          </div>
          {missingRepo && !hire && (
            <div role="status" className="repo-hint r gap8">
              <Icon name="branch" size={15} />
              <span>当前目录未检测到独立 Git 仓库</span>
              <Button
                className="small tonal"
                icon="folder"
                onClick={() => setModal({ kind: 'local', chatKey })}
              >
                选择仓库
              </Button>
            </div>
          )}
          {redirect.kind === 'check' ? (
            <div className="web-routing" role="alert">
              <Icon name="lock" size={14} />
              <span>已暂停发送。{redirect.hint}。</span>
              {redirect.reason === 'mention' && !autoTeam && (
                <Button className="small tonal" onClick={() => setAutoTeam(true)}>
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
          ) : hire ? (
            <div role="status" className="staff-routing hire-hint">
              <span>发给主 Agent 拟定员工档案，经你确认后创建</span>
              <Button
                className="small ghost"
                onClick={() => setModal({ kind: 'person', idea: hire, sourceText: draft, chatKey })}
              >
                手动填写
              </Button>
            </div>
          ) : eligible.length ? (
            <StaffRouting employees={eligible} skip={() => goSolo(true)} />
          ) : missingRepo ? null : independent ? (
            <small className="center web-solo">这次由主 Agent 独立处理。发送后恢复原设置。</small>
          ) : suggestion ? (
            <Idea idea={suggestion} dismiss={() => dismiss(true)} />
          ) : home ? (
            <FirstActions
              chatKey={chatKey}
              draft={draft}
              write={(text) => {
                setDraft(text)
                input.current?.focus()
              }}
            />
          ) : (
            <small className="center">
              {demo
                ? '本地合成规则仅用于验证流程。'
                : local
                  ? '当前目录' + (local.write ? '可申请修改' : '只读') + ' · 读取的内容可能发送至所选模型。'
                  : runtime.workspace
                    ? '读取内容可能发送给所选模型，文件修改和终端命令需逐次确认。'
                    : '对话将发送至当前配置指定的模型。'}
            </small>
          )}
        </div>
      </div>
    </div>
  )
}
