import { runProblem } from '../shared/provider-errors'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AutoProgress } from './AutoProgress'
import { liveSteps, transcript } from './auto-team'
import { chatTargets } from './chat-targets'
import { assignments } from '../shared/models'
import { collaborationSample } from './plan-roles'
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
  act,
  disabled,
}: {
  request: Approval
  act: (ok: boolean) => void
  disabled: boolean
}) {
  const { runtime, panels } = useDesk()
  const operation = panels
    .find((panel) => panel.id === request.path)
    ?.actions.find((action) => action.id === request.tool)
  const region = useRef<HTMLElement>(null)
  useEffect(() => {
    region.current?.scrollIntoView({ block: 'nearest' })
  }, [request.id])
  let text = request.arguments
  try {
    text = JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    /* Plain arguments stay visible verbatim. */
  }
  return (
    <section ref={region} className="stack gap12 approval-card" aria-label="单次工具审批">
      <div className="r">
        <Icon name="shield" />
        <b>{operation?.label ?? '请求调用 ' + request.tool}</b>
        <Pill tone="amber">
          {runtime.localTasks && request.risk === 'EXTERNAL' ? 'MCP 调用' : riskNames[request.risk][0]}
        </Pill>
      </div>
      <small className="break">{operation ? operation.id : request.path} · 仅对以下参数生效一次</small>
      {request.preview && (
        <div className="stack change-review" aria-label="变更预览">
          <b>{request.preview.summary}</b>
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
          {(request.preview.evidence.length > 0 || request.preview.revision) && (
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
      {runtime.localTasks ? (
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
          拒绝
        </Button>
        <Button disabled={disabled} className="primary" icon="check" onClick={() => act(true)}>
          允许本次调用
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
  const { refreshRuns } = useDesk()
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
  }, [id, refreshRuns])
  return state
}
export function RunPane({
  id,
  onFinish,
  onActivity,
  label,
  compact = false,
}: {
  id: string
  onFinish?: (value: RunView) => void
  onActivity?: (value: Activity) => void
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
      if (approval) await api.call('approve', { id, approval, allow })
      else await api.call('cancel', { id })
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
          <Button className="small danger" icon="stop" disabled={pending} onClick={() => action()}>
            取消执行
          </Button>
        )}
      </div>
      {!focused && run.model && run.model !== 'offline' && run.model !== 'registered' && (
        <small className="wrap">本次模型 · {modelName(run.model)}</small>
      )}
      {run.approvals.map((a) => (
        <ApprovalCard key={a.id} request={a} disabled={pending} act={(allow) => action(a.id, allow)} />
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
          .filter(([path]) => !tasks.length || !/\/auto\/t[1-4]$/.test(path))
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

function FirstActions({ draft, write }: { draft: string; write: (text: string) => void }) {
  const { setModal, autoTeam } = useDesk()
  const typed = !!draft.trim()
  return (
    <div className="welcome-actions" aria-label="会话快捷操作">
      {typed ? (
        <small className="auto-advice">
          {autoTeam
            ? '按需拆成 2–4 项，沿用当前模型，可能增加费用。'
            : '主 Agent 独立处理，本工作区已关闭自动协作。'}
        </small>
      ) : (
        <>
          <button type="button" onClick={() => write(writingSample)}>
            <Icon name="msg" size={16} />
            <b>试写会议待办</b>
          </button>
          {autoTeam && (
            <button type="button" onClick={() => write(collaborationSample)}>
              <Icon name="flow" size={16} />
              <b>试试自动协作</b>
            </button>
          )}
        </>
      )}
      <button type="button" aria-label="本地任务" onClick={() => setModal({ kind: 'local' })}>
        <Icon name="folder" size={19} />
        <b>本地任务</b>
      </button>
    </div>
  )
}

export function Chat() {
  const {
    workers,
    runtime,
    demo,
    health,
    library,
    modelName,
    refreshRuns,
    report,
    session,
    setSession,
    autoTeam,
    setAutoTeam,
    chatKey,
    setModal,
    chatDrafts,
    editDraft,
    openChat,
    openRun,
    runs,
    toast,
  } = useDesk()
  const local = runtime.localTasks
  const welcome = runtime.personal && !local && !session
  const note = chatDrafts.get(chatKey)
  const draft = note?.text ?? ''
  const setDraft = (text: string, who = worker, model = override) =>
    editDraft(chatKey, { text, worker: who, model })
  const { choices, selected } = chatTargets(
    workers,
    !!runtime.personal,
    note?.worker,
    session ? runs.find((r) => r.session === session)?.worker : undefined,
  )
  const [worker, setWorker] = useState(selected)
  const [captured, setCaptured] = useState<Session>()
  const [current, setCurrent] = useState<string>()
  const [submitting, setSubmitting] = useState(false)
  const [submitted, setSubmitted] = useState('')
  const [recover, setRecover] = useState(false)
  const [offset, setOffset] = useState(0)
  const input = useRef<HTMLTextAreaElement>(null)
  const reader = useRef<HTMLDivElement>(null)
  const sessionId = session ?? chatKey
  const active = runs.find((r) => r.session === sessionId && running(r))
  const tracked = current ?? active?.id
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
  const messages = useMemo(() => transcript(captured?.messages ?? []), [captured])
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
    setSubmitting(true)
    try {
      const result = await api.call('start', {
        task: draft,
        worker,
        session: sessionId,
        ...(runtime.personal && worker === 'assistant' && autoTeam ? { autoTeam: true } : {}),
        ...(role && role.models.length > 1 && selectedModel ? { model: selectedModel } : {}),
      })
      setSubmitted(draft)
      setRecover(false)
      setDraft('')
      setCurrent(result.id)
      setOffset(0)
      await refreshRuns()
    } catch (e) {
      report(e)
    } finally {
      setSubmitting(false)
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
        if (!session) setSession(sessionId)
        void loadSession().then(() => {
          setSubmitted('')
          setCurrent(undefined)
        })
      }
    },
    [loadSession, sessionId, setSession, session],
  )
  const latest = runs.find((r) => r.session === sessionId)
  const role = library.roles.find((r) => r.id === worker)
  const [override, setOverride] = useState(note?.model ?? '')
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
                  onClick={() => setModal({ kind: 'local' })}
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
              <RunPane id={tracked} key={tracked} onFinish={finished} compact />
              {recover && submitted && !draft && (
                <Button
                  icon="back"
                  className="tonal small"
                  onClick={() => {
                    setDraft(submitted)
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
                        ? '告诉我你的目标，我会按需拆分任务…'
                        : '给主 Agent 发消息…'
                      : '输入目标或继续当前任务…'
              }
              onChange={(e) => setDraft(e.target.value)}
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
              {runtime.personal && (
                <Hit
                  className="auto-mode"
                  icon="flow"
                  size={15}
                  aria-label="自动协作"
                  aria-pressed={autoTeam}
                  disabled={!!active || submitting}
                  title={
                    autoTeam
                      ? '主 Agent 可按需调用 2–4 个子任务，额外调用可能计费。点击关闭'
                      : '当前由主 Agent 独立处理。点击启用自动协作'
                  }
                  onClick={() => setAutoTeam(!autoTeam)}
                >
                  {autoTeam ? '自动协作' : '独立处理'}
                </Hit>
              )}
              {role && role.models.length > 1 ? (
                <Select
                  label="会话模型"
                  className="chat-model"
                  caption={source}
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
              <span className="grow" />
              {runtime.personal && !local && !home && (
                <IB label="本地任务" icon="folder" onClick={() => setModal({ kind: 'local' })} />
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
          {home ? (
            <FirstActions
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
                  : '对话将发送至当前配置指定的模型。'}
            </small>
          )}
        </div>
      </div>
    </div>
  )
}
