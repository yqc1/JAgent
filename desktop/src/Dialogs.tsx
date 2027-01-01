import { useEffect, useState } from 'react'
import { ExcerptComparison } from './ExcerptComparison'
import { dependencyUse, evidenceChanged, type FileUse } from './handoff'
import { api, useDesk } from './controller'
import { Button, Empty, Face, Field, Hit, Icon, KV, Modal, Notice, Options, Pill, State, time } from './ui'
import { taskBy } from './model'
import { EmployeeForm } from './web/TextEmployee'
import { EmployeeDialog } from './web/EmployeeDialog'
import { TeamPlanner } from './TeamPlanner'
import { Account } from './Account'
import { ReworkDialog, artifactText } from './Review'
import { AssignmentDialog } from './Assignment'
import { RunDialog } from './Runs'
import { ModelSettings } from './ModelSettings'
import { LocalTasks } from './LocalTasks'
import { OfficePreview } from './office/OfficePreview'

export function Dialogs() {
  const { modal, setModal } = useDesk()
  if (!modal) return null
  switch (modal.kind) {
    case 'person':
      return <EmployeeForm config={modal} />
    case 'web':
      return <EmployeeDialog config={modal} />
    case 'rework':
      return <ReworkDialog task={modal.task} />
    case 'teamPlan':
      return <TeamPlanner initialGoal={modal.goal} />
    case 'recordPlan':
      return <TeamPlanner record={modal.record} />
    case 'assign':
      return <AssignmentDialog modal={modal} />
    case 'run':
      return <RunDialog id={modal.id} />
    case 'artifact':
      return <ArtifactDialog key={modal.id} id={modal.id} usedBy={modal.usedBy} />
    case 'review':
      return <ReviewDialog id={modal.task} />
    case 'new':
      return <NewTask />
    case 'settings':
      return <Settings />
    case 'models':
      return <ModelSettings />
    case 'local':
      return <LocalTasks />
    case 'officePreview':
      return <OfficePreview close={() => setModal(null)} />
    case 'roster':
      return <Roster />
    case 'search':
      return <Search />
    default:
      return null
  }
}

function NewTask() {
  const { setModal, enter, report, openChat, workers, assignment, board, review, runtime } = useDesk()
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  async function create() {
    if (!name.trim() || saving) return
    setSaving(true)
    try {
      const next = await api.call('create', {
        id: crypto.randomUUID(),
        title: name.trim(),
        template: 'blank',
      })
      enter(next)
    } catch (e) {
      report(e)
    } finally {
      setSaving(false)
    }
  }
  return (
    <Modal
      title="新建任务"
      icon="new"
      close={() => setModal(null)}
      footer={
        <>
          <Button className="ghost" onClick={() => setModal(null)}>
            取消
          </Button>
          <Button className="primary" icon="add" disabled={!name.trim() || saving} onClick={create}>
            创建协作任务
          </Button>
        </>
      }
    >
      <div className="jbody stack gap20">
        <Field id="workspace-name" label="任务名称" hint="新任务有单独的协作关系、消息和交付记录。">
          <input
            data-initial-focus
            className="jinput"
            id="workspace-name"
            maxLength={80}
            placeholder="例如 华南仓月度盘点"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) void create()
            }}
          />
        </Field>
        <div className="divider" />
        {!review && (
          <Hit className="desk-item" onClick={() => assignment()} icon="userplus">
            <span className="stack tight grow">
              <b>给当前团队追加任务</b>
              <small className="clip">{board.title}</small>
            </span>
            <Icon name="right" />
          </Hit>
        )}
        {!!workers.length && (
          <Hit className="desk-item" icon="msg" onClick={() => openChat()}>
            <span className="stack tight grow">
              <b>新建会话</b>
              <small>{runtime.personal ? '直接向主 Agent 描述目标' : '直接运行单个 Agent 或团队'}</small>
            </span>
            <Icon name="right" />
          </Hit>
        )}
      </div>
    </Modal>
  )
}
function Roster() {
  const { board, runtime, label, library, inspect, message, setModal, assignment, review } = useDesk()
  return (
    <Modal
      title="协作成员"
      icon="users"
      close={() => setModal(null)}
      footer={
        !review && (
          <Button className="primary" icon="userplus" onClick={() => assignment()}>
            指派 Agent
          </Button>
        )
      }
    >
      <div className="jbody rosterPane">
        <Hit className="memberRow" onClick={() => message('atlas', undefined, true)}>
          <Face id="atlas" size={36} />
          <span className="stack tight grow">
            <b>Atlas · {runtime.personal ? '协作收件箱' : '主协调'}</b>
            <small>接收交付和消息，记录调度事件</small>
          </span>
          <Icon name="msg" />
        </Hit>
        {board.tasks.map((t) => (
          <Hit className="memberRow" key={t.id} onClick={() => inspect(t.id)}>
            <Face id={t.spec.agent} roles={library.roles} size={36} />
            <span className="stack tight grow">
              <b>{label(t.spec.agent)}</b>
              <small>
                {t.id} · {t.spec.title}
              </small>
            </span>
            <State value={t.status} />
            <Icon name="right" />
          </Hit>
        ))}
      </div>
    </Modal>
  )
}
function Search() {
  const {
    boards,
    board,
    panels,
    library,
    switchBoard,
    inspect,
    openFile,
    showPanel,
    setModal,
    assignment,
    sessions,
    sessionTitle,
    pendingChats,
    resumeDraft,
    openChat,
    go,
    setFilter,
    setFeedTab,
  } = useDesk()
  const [query, setQuery] = useState('')
  const items = [
    ...boards.map((b) => ({
      title: b.title,
      meta: '协作工作区',
      icon: 'folder',
      open: () => switchBoard(b.id),
    })),
    ...board.tasks.map((t) => ({
      title: t.spec.title,
      meta: t.id + ' · ' + t.spec.agent,
      icon: 'hub',
      open: () => inspect(t.id),
    })),
    ...panels.map((p) => ({ title: p.title, meta: '业务面板', icon: 'panel', open: () => showPanel(p.id) })),
    ...board.files.toReversed().map((f) => ({
      title: f.title,
      meta: f.by.id + ' · v' + f.version,
      icon: 'file',
      open: () => openFile(f.id),
    })),
    ...library.roles.map((r) => ({
      title: r.label,
      meta: r.specialty,
      icon: board.binding ? 'tune' : 'userplus',
      open: () => assignment(undefined, r.id),
    })),
    ...pendingChats.map(({ key: id, title, label }) => ({
      title,
      meta: label,
      icon: 'msg',
      open: () => resumeDraft(id),
    })),
    ...sessions.map((id) => ({
      title: sessionTitle(id),
      meta: '会话 · ' + id,
      icon: 'msg',
      open: () => openChat(id),
    })),
    ...board.messages.toReversed().map((m) => ({
      title: m.text,
      meta: m.id + ' · ' + m.from.id,
      icon: 'msg',
      open: () => {
        setFeedTab('messages')
        setFilter('all')
        go('messages')
        requestAnimationFrame(() => document.getElementById(m.id)?.scrollIntoView({ block: 'center' }))
      },
    })),
  ]
    .filter((row) => (row.title + ' ' + row.meta).toLowerCase().includes(query.trim().toLowerCase()))
    .slice(0, 60)
  return (
    <Modal title="搜索" icon="search" close={() => setModal(null)}>
      <div className="jbody stack gap16">
        <input
          data-initial-focus
          className="jinput"
          aria-label="搜索关键词"
          value={query}
          placeholder="查找任务、角色、消息、会话或文件"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) items[0]?.open()
          }}
        />
        <div className="box-scroll search-list">
          {items.length ? (
            items.map((item, i) => (
              <Hit key={i} className="memberRow" icon={item.icon} onClick={item.open}>
                <span className="grow clip">{item.title}</span>
                <small>{item.meta}</small>
              </Hit>
            ))
          ) : (
            <Empty icon="search" title="没有匹配的结果" />
          )}
        </div>
      </div>
    </Modal>
  )
}
function BackendDetails() {
  const { runtime, health, setHealth, workers, panels, disconnected, library } = useDesk()
  const [revision, refresh] = useState(0)
  const [status, setStatus] = useState<'loading' | 'ok' | 'failed'>('loading')
  useEffect(() => {
    let current = true
    setStatus('loading')
    api.call('health').then(
      (value) => {
        if (!current) return
        setHealth(value)
        setStatus(value.status === 'ok' ? 'ok' : 'failed')
      },
      () => {
        if (current) setStatus('failed')
      },
    )
    return () => {
      current = false
    }
  }, [revision, setHealth])
  const connected = status === 'ok' && !disconnected
  const source = runtime.mode === 'external' ? '独立服务' : '桌面托管'
  return (
    <section className="stack gap10" aria-label="后端连接">
      <div className="split">
        <b>后端连接</b>
        <div className="r gap6">
          <Pill tone={connected ? 'green' : 'amber'} icon="dot">
            {status === 'loading' ? '检测中' : connected ? 'Java 已连接' : '连接中断'}
          </Pill>
          <Button
            icon="refresh"
            className="textbtn small"
            disabled={status === 'loading'}
            onClick={() => refresh((n) => n + 1)}
          >
            重新检测
          </Button>
        </div>
      </div>
      {connected ? (
        <>
          <KV label={source}>
            {health.port ? '127.0.0.1:' + health.port + ' / ' + health.api : runtime.name}
            {health.java ? ' · Java ' + health.java : ''}
          </KV>
          <KV label={runtime.personal ? '内置协作' : '已注册'}>
            {library.roles.length} 个可指派角色 · {workers.filter((w) => w.kind === 'team').length} 个团队 ·{' '}
            {panels.length} 个面板
          </KV>
          {health.backend?.models.map((m) => (
            <KV key={m.alias} label={runtime.modelLabels?.[m.alias] || '模型 · ' + m.alias}>
              <span className="wrap">
                {m.model} · {m.provider}
              </span>
            </KV>
          ))}
          {runtime.localModel ? (
            <>
              <KV label="本地推理">
                <Pill tone={health.inference === 'ready' ? 'green' : 'amber'} icon="dot">
                  {health.inference === 'ready' ? 'llama.cpp 已就绪' : '推理服务不可用'}
                </Pill>
              </KV>
              <small>
                {health.inference === 'ready'
                  ? '切换工作区或关闭窗口时释放模型。'
                  : '请检查模型配置后重新连接。'}
              </small>
            </>
          ) : (
            !!health.backend?.models.length && (
              <small>这里显示服务端的模型配置。模型调用结果可在运行记录中查看。</small>
            )
          )}
        </>
      ) : (
        status === 'failed' && <small>未收到本机 Java 服务的正常响应。</small>
      )}
    </section>
  )
}

function Settings() {
  const { runtime, setModal, mode, setMode, crewMotion, connect, working } = useDesk()
  const [busy, setBusy] = useState(false)
  async function select(kind: 'config' | 'startup') {
    setBusy(true)
    try {
      await connect(kind)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="偏好设置"
      icon="tune"
      close={() => setModal(null)}
      footer={
        <Button className="primary" onClick={() => setModal(null)}>
          完成
        </Button>
      }
    >
      <div className="jbody stack gap20">
        <Field label="外观">
          <Options
            label="外观"
            value={mode}
            change={setMode}
            items={[
              ['dark', '深色', 'moon'],
              ['light', '浅色', 'sun'],
              ['system', '跟随系统', 'monitor'],
            ]}
          />
        </Field>
        <Field label="协作动效">
          <Options
            label="协作动效"
            value={crewMotion.preference}
            change={crewMotion.change}
            items={[
              ['system', '跟随系统', 'monitor'],
              ['on', '开启', 'play'],
              ['off', '关闭', 'pause'],
            ]}
          />
          <small>控制会话和分栏中的协作动画，不影响任务执行。</small>
        </Field>
        <Account />
        <div className="divider" />
        <div className="stack gap12">
          <BackendDetails />
          <Button className="tonal" icon="cube" onClick={() => setModal({ kind: 'models' })}>
            模型与服务
          </Button>
          <div className="divider" />
          <KV label="工作区">{runtime.name}</KV>
          {runtime.personal && (
            <Button className="tonal" icon="folder" onClick={() => setModal({ kind: 'local' })}>
              本地任务
            </Button>
          )}
          <small>当前模型、工具和可访问的目录由本机服务提供。</small>
          <div className="r wrap">
            <Button icon="folder" disabled={busy || working} onClick={() => select('config')}>
              加载配置文件
            </Button>
            {runtime.canRestore && (
              <Button icon="refresh" disabled={busy || working} onClick={() => select('startup')}>
                返回启动配置
              </Button>
            )}
          </div>
          {working ? (
            <small>请先结束运行中的任务，再切换连接。</small>
          ) : (
            <small>
              请仅打开可信 JSON 配置。切换后会清空未发送的草稿。登录并验证模型后，可切换到其他工作区。
            </small>
          )}
        </div>
        <div className="divider" />
        <div className="stack">
          <b>键盘操作</b>
          <KV label="搜索">{runtime.platform === 'darwin' ? '⌘' : 'Ctrl'} K</KV>
          <KV label={runtime.personal ? '新会话' : '新建任务'}>
            {runtime.platform === 'darwin' ? '⌘' : 'Ctrl'} N
          </KV>
          <KV label="关闭浮层">Esc</KV>
        </div>
      </div>
    </Modal>
  )
}
function ArtifactDialog({ id, usedBy }: { id: string; usedBy?: FileUse }) {
  const { board, label, setModal, toast, review, openFile } = useDesk()
  const [view, setView] = useState<'excerpt' | 'original'>('excerpt')
  const file = board.files.find((f) => f.id === id)
  if (!file) return null
  const owner = taskBy(board, file.by.id)
  const live = owner?.output === file.id
  const usage = usedBy && dependencyUse(board, file, usedBy)
  const staleSource = evidenceChanged(owner, review?.staleTasks)
  const staleRecipient = usedBy && usage && evidenceChanged(taskBy(board, usedBy.id), review?.staleTasks)
  const cut = usage?.status === 'ready' ? usage : undefined
  const invalid = !!usedBy && !usage
  const content = usedBy ? file.text : review ? artifactText(file.text, review.recordId) : file.text
  const formatted = content !== file.text
  const display = formatted && view === 'original' ? file.text : content
  const copyLabel = formatted
    ? view === 'original'
      ? '复制原件'
      : '复制摘要'
    : !usedBy
      ? '复制内容'
      : cut && view === 'excerpt'
        ? '复制摘录'
        : '复制原件'
  async function copy() {
    if (invalid) return
    try {
      const value =
        cut && view === 'excerpt'
          ? content.slice(0, cut.left) + cut.marker + content.slice(cut.right)
          : display
      await navigator.clipboard.writeText(value)
      toast(usedBy || formatted ? '已' + copyLabel : '已复制交付物')
    } catch {
      toast('未能访问剪贴板，请选中文本后复制。', true)
    }
  }
  return (
    <Modal
      title={file.title}
      icon="file"
      className="wide-dialog"
      close={() => setModal(null)}
      footer={
        <>
          {invalid ? (
            <Button
              icon="file"
              onClick={() => {
                setView('original')
                openFile(id)
              }}
            >
              查看原件
            </Button>
          ) : (
            <Button icon="copy" onClick={copy}>
              {copyLabel}
            </Button>
          )}
          <Button className="primary" onClick={() => setModal(null)}>
            完成
          </Button>
        </>
      }
    >
      <div className="jbody stack gap16">
        <div className="split">
          <span>
            {label(file.by.agent)} · {file.by.id} · 指派 v{file.by.revision}
          </span>
          <small>
            交付 v{file.version} · {time(file.at, true)}
          </small>
        </div>
        {!live && <Notice title="历史版本，不能再作为当前任务交付物转发" tone="amber" />}
        {live && (staleSource || staleRecipient) && (
          <Notice
            title={
              staleSource ? '业务依据已变化，以下为更新前的交付' : '接收任务的依据已变化，仍可核对这份原件'
            }
            tone="amber"
          />
        )}
        {usedBy && cut && (
          <>
            <div className="split wrap file-use">
              <Options
                label="交接内容"
                items={[
                  ['excerpt', '任务摘录'],
                  ['original', '完整原件'],
                ]}
                value={view}
                change={setView}
              />
              <small>
                {usedBy.id} · 指派 v{usedBy.revision} · 省略 {(cut.right - cut.left).toLocaleString()} 字符
              </small>
            </div>
            <ExcerptComparison text={content} {...cut} original={view === 'original'} />
          </>
        )}
        {usedBy && usage?.status === 'full' && (
          <small>
            {usedBy.id} · 指派 v{usedBy.revision} · 启动时带入全文
          </small>
        )}
        {usage?.status === 'legacy' && <Notice title="这次交接未记录截取位置，以下为完整原件" tone="amber" />}
        {invalid && <Notice title="这次交接记录已失效，仍可单独查看原件" tone="amber" />}
        {formatted && (
          <Options
            label="交付内容"
            items={[
              ['excerpt', '业务摘要'],
              ['original', '原始交付数据'],
            ]}
            value={view}
            change={setView}
          />
        )}
        {!cut && !invalid && (
          <pre key={view} className="wrap code-card">
            {display}
          </pre>
        )}
      </div>
    </Modal>
  )
}
function ReviewDialog({ id }: { id: string }) {
  const { board, command, toast, busy, setModal } = useDesk()
  const task = taskBy(board, id)
  const [version] = useState(task?.output)
  const [feedback, setFeedback] = useState('')
  const file = board.files.find((f) => f.id === version)
  const valid = !!version && task?.status === 'review' && version === task.output
  async function review(verdict: 'pass' | 'return') {
    if (!version || !valid) return
    const ok = await command({
      type: 'review',
      input: { task: id, file: version, verdict, feedback: feedback.trim() },
    })
    if (ok) {
      setModal(null)
      toast(verdict === 'pass' ? '已通过复核' : '已退回，执行者可根据意见重新交付')
    }
  }
  return (
    <Modal
      title="复核交付"
      subtitle={id}
      icon="eye"
      className="wide-dialog"
      close={() => setModal(null)}
      footer={
        <>
          <Button
            className="danger"
            disabled={!valid || busy || !feedback.trim()}
            onClick={() => review('return')}
          >
            退回修改
          </Button>
          <Button className="primary" icon="check" disabled={!valid || busy} onClick={() => review('pass')}>
            通过复核
          </Button>
        </>
      }
    >
      <div className="jbody stack gap16">
        {valid && file ? (
          <>
            <b>
              {file.title} · v{file.version}
            </b>
            <pre className="wrap code-card">{file.text}</pre>
            <Field label="退回意见" id="review-feedback" hint="退回修改时必填。重新执行将带上本次反馈。">
              <textarea
                id="review-feedback"
                className="jinput"
                rows={3}
                value={feedback}
                maxLength={2000}
                onChange={(e) => setFeedback(e.target.value)}
              />
            </Field>
          </>
        ) : (
          <Notice title="交付版本已变化，请重新打开" tone="amber" />
        )}
      </div>
    </Modal>
  )
}
