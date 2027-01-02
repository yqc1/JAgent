import { AgentSymbols } from './AgentArt'
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { Context, load, useDesk, useWorkbench, type Page, type Props } from './controller'
import { Brand, Button, cx, Empty, errorText, Face, Hit, IB, Icon, Modal, Options, states } from './ui'
import { Graph } from './Graph'
import { Feed } from './Feed'
import { Chat } from './Runs'
import { Business } from './panels/Business'
import { Library, History, Inbox } from './Library'
import { Employees } from './web/Employees'
import { Dialogs } from './Dialogs'
import { Inspector } from './Inspector'

type Data = Awaited<ReturnType<typeof load>>
const Knowledge = lazy(async () => ({ default: (await import('./knowledge/Knowledge')).Knowledge }))
const Vision = lazy(async () => ({ default: (await import('./vision/Workbench')).VisionWorkbench }))

export function Studio(props: Props) {
  const [data, setData] = useState<Data>()
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    load(props.runtime)
      .then((result) => {
        if (live) setData(result)
      })
      .catch((e) => {
        if (live) setError(errorText(e))
      })
    return () => {
      live = false
    }
  }, [props.runtime])
  if (!data)
    return (
      <div className="boot">
        <Brand />
        {error ? (
          <Empty title="工作区加载失败" hint={error}>
            <div className="r">
              <Button className="primary" onClick={() => props.connect('restart')}>
                重新连接
              </Button>
            </div>
          </Empty>
        ) : (
          <small>正在加载工作区…</small>
        )}
      </div>
    )
  return <Workspace {...props} data={data} />
}

function Sidebar() {
  const {
    runtime,
    review,
    workspaceName,
    disconnected,
    identity,
    board,
    boards,
    workers,
    panels,
    library,
    page,
    go,
    switchBoard,
    panel,
    showPanel,
    setModal,
    inspect,
    assignment,
    compact,
    setRail,
    setNavOpen,
    navOrigin,
    theme,
    setMode,
    pending,
    approvals,
    knowledge,
    vision,
    sessions,
    sessionTitle,
    chatKey,
    chatDrafts,
    pendingChats,
    sent,
    resumeDraft,
    openChat,
    session,
  } = useDesk()
  const [folded, setFolded] = useState<string[]>([])
  const [onlyPending, setOnlyPending] = useState(false)
  const visibleBoards = boards.filter((b) => !runtime.personal || b.id !== 'welcome' || b.tasks > 0)
  const count =
    knowledge.queue.length +
    pending.length +
    approvals.length +
    Number(board.data.approval === 'pending') +
    boards.reduce((n, b) => (b.id === board.id ? n : n + b.pending), 0)
  const close = () => (compact ? setNavOpen(false) : setRail(false))
  function group(id: string, title: string, content: ReactNode) {
    const hidden = folded.includes(id)
    return (
      <div className="space-tree">
        <Hit
          className="side-entry groupTitle"
          aria-label={(hidden ? '展开' : '收起') + title}
          icon="folder"
          aria-expanded={!hidden}
          onClick={() => setFolded(hidden ? folded.filter((v) => v !== id) : [...folded, id])}
        >
          <span className="clip">{title}</span>
          <span className="end muted">
            <Icon name={hidden ? 'right' : 'down'} size={13} />
          </span>
        </Hit>
        {!hidden && content}
      </div>
    )
  }
  function nav(title: string, icon: string, action: () => void, current = false, badge?: ReactNode) {
    return (
      <Hit className={cx('side-entry', current && 'current')} onClick={action} icon={icon} size={17}>
        <span className="clip">{title}</span>
        <span className="end">{badge}</span>
      </Hit>
    )
  }
  const shortcut = runtime.platform === 'darwin' ? '⌘' : 'Ctrl'
  const content = (
    <aside className="rail" aria-label="工作空间">
      <div className="split railtop">
        <Brand />
        <IB icon="side" label="收起侧栏" onClick={close} />
      </div>
      <nav className="navblock">
        {nav(
          runtime.personal ? '新会话' : '新建任务',
          'new',
          () => (runtime.personal ? openChat() : setModal({ kind: 'new' })),
          runtime.personal && page === 'chat' && !session && !chatDrafts.has(chatKey) && !sent.has(chatKey),
          <span className="keytail" aria-hidden="true">
            {shortcut} N
          </span>,
        )}
        {nav(
          '搜索',
          'search',
          () => setModal({ kind: 'search' }),
          false,
          <span className="keytail">{shortcut} K</span>,
        )}
        {nav(
          '待我处理',
          'inbox',
          () => go('inbox'),
          page === 'inbox',
          count ? <span className="badge amber">{count}</span> : null,
        )}
        {runtime.personal && nav('我的员工', 'users', () => go('employees'), page === 'employees')}
        {runtime.personal && nav('知识库', 'book', () => knowledge.open(), page === 'knowledge')}
        {runtime.personal &&
          nav(
            '视觉工作台',
            'focus',
            () => vision.open(),
            page === 'vision',
            vision.busy ? <span className="badge purple">运行中</span> : null,
          )}
        {nav('Agent 与技能', 'blocks', () => go('agents'), page === 'agents')}
        {nav('模型与服务', 'cube', () => {
          if (compact) close()
          setModal({ kind: 'models' })
        })}
      </nav>
      <div className="navtree box-scroll">
        <div className="split menuhead">
          <span>工作空间</span>
          <div className="r gap4">
            {visibleBoards.length > 0 && (
              <IB
                icon="filter"
                label="仅看待处理协作"
                className={cx('small', onlyPending && 'purple')}
                aria-pressed={onlyPending}
                onClick={() => setOnlyPending(!onlyPending)}
                size={15}
              />
            )}
            <IB
              icon="folderPlus"
              label="新建工作区任务"
              className="small"
              onClick={() => {
                if (compact) close()
                setModal({ kind: 'new' })
              }}
              size={15}
            />
          </div>
        </div>
        {visibleBoards.length > 0 &&
          group(
            'boards',
            runtime.personal ? '协作看板' : workspaceName,
            visibleBoards
              .filter((b) => !onlyPending || !!b.pending)
              .map((b) => (
                <Hit
                  key={b.id}
                  className={cx(
                    'side-entry thread',
                    b.id === board.id && ['team', 'messages'].includes(page) && 'current',
                  )}
                  onClick={() => switchBoard(b.id)}
                  title={b.title}
                >
                  {!!b.pending && <i className="dot purple" />}
                  <span className="clip">{b.title}</span>
                  <span className="end keytail">{b.tasks} 项</span>
                </Hit>
              )),
          )}
        {panels.length > 0 &&
          group(
            'panels',
            '业务面板',
            <>
              {panels.map((p) => (
                <Hit
                  key={p.id}
                  className={cx('side-entry thread', page === 'panel' && panel === p.id && 'current')}
                  onClick={() => showPanel(p.id)}
                >
                  <span className="clip">{p.title}</span>
                </Hit>
              ))}
            </>,
          )}
        {group(
          'history',
          '会话与运行',
          <>
            {!runtime.personal && !!workers.length && (
              <Hit
                className={cx(
                  'side-entry thread',
                  page === 'chat' && !session && !chatDrafts.has(chatKey) && !sent.has(chatKey) && 'current',
                )}
                onClick={() => openChat()}
              >
                <span className="clip">{'新会话'}</span>
              </Hit>
            )}
            {pendingChats.map(({ key, title, label }) => (
              <Hit
                className={cx(
                  'side-entry thread draft-thread',
                  page === 'chat' && chatKey === key && 'current',
                )}
                key={key}
                title={label + ' · ' + title}
                onClick={() => resumeDraft(key)}
              >
                <span className="draft-mark">{label}</span>
                <span className="clip">{title}</span>
              </Hit>
            ))}
            {sessions
              .filter((id, i) => i < 4 || id === session || chatDrafts.has(id) || sent.has(id))
              .map((name) => (
                <Hit
                  key={name}
                  className={cx('side-entry thread', page === 'chat' && session === name && 'current')}
                  onClick={() => openChat(name)}
                  title={sessionTitle(name)}
                >
                  {chatDrafts.has(name) && <span className="draft-mark">草稿</span>}
                  <span className="clip">{sessionTitle(name)}</span>
                </Hit>
              ))}
            <Hit
              className={cx('side-entry thread', page === 'history' && 'current')}
              onClick={() => go('history')}
            >
              运行记录
            </Hit>
          </>,
        )}
        {(!runtime.personal || board.tasks.length > 0) && (
          <>
            <div className="split menuhead rosterhead">
              <span>协作成员</span>
              {!review && (
                <IB icon="add" className="small" label="指派协作 Agent" onClick={() => assignment()} />
              )}
            </div>
            <Hit className="side-entry member" onClick={() => setModal({ kind: 'roster' })}>
              <Face id="atlas" size={22} />
              <b>Atlas</b>
              <span className="clip">{runtime.personal ? '协作收件箱' : '主协调'}</span>
              <i className="end dot purple" />
            </Hit>
          </>
        )}
        {board.tasks.map((t) => {
          const role = library.roles.find((r) => r.id === t.spec.agent)
          return (
            <Hit
              key={t.id}
              className="side-entry member"
              title={t.id + ' · ' + t.spec.title}
              onClick={() => inspect(t.id)}
            >
              <Face id={t.spec.agent} roles={library.roles} size={22} />
              <b className="clip">{role?.label ?? t.spec.agent}</b>
              <span className="clip">{role?.specialty}</span>
              <i className={cx('end dot', states[t.status][1])} />
            </Hit>
          )
        })}
      </div>
      <footer className="railbase">
        <div className="split">
          <Hit
            className="person"
            title={disconnected ? 'Java 服务连接中断' : '查看 Java 服务与模型配置'}
            onClick={() => setModal({ kind: 'settings' })}
          >
            <Face id="me" size={28} />
            <span className="clip">
              {disconnected
                ? '服务断开'
                : identity?.account
                  ? '@' + identity.account.login
                  : runtime.personal
                    ? '个人账号'
                    : runtime.name}
            </span>
          </Hit>
          <div className="r gap4">
            <IB
              icon={theme === 'dark' ? 'sun' : 'moon'}
              label="切换主题"
              onClick={() => setMode(theme === 'dark' ? 'light' : 'dark')}
            />
            <IB icon="tune" label="偏好设置" onClick={() => setModal({ kind: 'settings' })} />
          </div>
        </div>
      </footer>
    </aside>
  )
  return compact ? (
    <Modal title="工作空间" side="left" close={close} origin={navOrigin.current}>
      {content}
    </Modal>
  ) : (
    content
  )
}
function Topbar() {
  const {
    runtime,
    board,
    review,
    library,
    workers,
    page,
    go,
    panel,
    panels,
    compact,
    rail,
    setNavOpen,
    setRail,
    assignment,
    navOrigin,
    setModal,
    inspectorOpen,
    narrow,
    setInspector,
    setDraw,
    focus,
    origin,
    workspaceName,
    session,
    sessionTitle,
    chatKey,
    sent,
  } = useDesk()
  const personalChat =
    runtime.personal && (page === 'chat' || page === 'employees' || page === 'knowledge' || page === 'vision')
  const sections: Partial<Record<Page, string>> = {
    employees: '我的员工',
    knowledge: '知识库',
    vision: '视觉工作台',
    messages: '通信中心',
    inbox: '待我处理',
    agents: 'Agent 与技能',
    history: '运行记录',
    chat: session
      ? sessionTitle(session)
      : sent.get(chatKey)?.request.text.trim().split('\n')[0].slice(0, 32) || '新会话',
    panel: panels.find((p) => p.id === panel)?.title ?? board.title,
  }
  const options: [Page, string, string][] = []
  if (workers.length) options.push(['chat', '会话', 'msg'])
  if (runtime.personal && page === 'vision') options.push(['vision', '视觉工作台', 'focus'])
  options.push(['team', '协作', 'hub'])
  if (panel) options.push(['panel', '业务面板', 'panel'])
  return (
    <header className="mast">
      <div className="mast-left r gap10">
        {(!rail || compact) && (
          <IB
            icon="side"
            label="展开侧栏"
            onClick={(e) => {
              navOrigin.current = e.currentTarget
              compact ? setNavOpen(true) : setRail(true)
            }}
          />
        )}
        <Hit className="crumb" onClick={() => setModal({ kind: 'search' })} icon="folder">
          <span className="space-name clip">
            {runtime.personal && !runtime.localTasks ? '个人工作区' : workspaceName}
          </span>
          <Icon name="right" size={13} />
        </Hit>
        <b className="clip">{sections[page] ?? board.title}</b>
        <IB icon="ell" className="small" label="工作区设置" onClick={() => setModal({ kind: 'settings' })} />
      </div>
      <div className="mast-mid">
        <Options label="任务视图" items={options} value={page === 'messages' ? 'team' : page} change={go} />
      </div>
      <div className="mast-end r gap10">
        {!personalChat && (!runtime.personal || board.tasks.length > 0) && (
          <Hit className="show-team" aria-label="查看团队" onClick={() => setModal({ kind: 'roster' })}>
            <span className="pile">
              <Face id="atlas" size={22} />
              {board.tasks.slice(0, 4).map((t) => (
                <Face key={t.id} id={t.spec.agent} size={22} roles={library.roles} />
              ))}
            </span>
          </Hit>
        )}
        {review ? (
          <>
            <Button icon="users" className="primary assign-btn" onClick={() => setModal({ kind: 'roster' })}>
              查看分工
            </Button>
          </>
        ) : (
          !personalChat && (
            <>
              {!runtime.personal && !!library.roles.length && (
                <Button
                  icon="spark"
                  className="tonal team-plan-btn"
                  aria-label="任务分工"
                  title="任务分工"
                  onClick={() => setModal({ kind: 'teamPlan' })}
                >
                  <span>任务分工</span>
                </Button>
              )}
              <Button icon="userplus" className="primary assign-btn" onClick={() => assignment()}>
                指派 Agent
              </Button>
            </>
          )
        )}
        {page === 'team' && focus && (
          <IB
            icon="panel"
            label={inspectorOpen ? '隐藏详情' : '显示详情'}
            aria-pressed={inspectorOpen}
            onClick={(e) => {
              origin.current = e.currentTarget
              narrow ? setDraw(!inspectorOpen) : setInspector(!inspectorOpen)
            }}
          />
        )}
      </div>
    </header>
  )
}

function Body() {
  const { page, board, chatKey, inspectorOpen } = useDesk()
  switch (page) {
    case 'team':
      return (
        <div className="splitstage">
          <div className="team-session">
            <Graph key={board.id} />
            <Feed key={board.id} />
          </div>
          {inspectorOpen && <Inspector key={board.id} />}
        </div>
      )
    case 'messages':
      return <Feed key={board.id} full />
    case 'panel':
      return <Business key={board.id} />
    case 'chat':
      return <Chat key={chatKey} />
    case 'inbox':
      return <Inbox />
    case 'history':
      return <History />
    case 'employees':
      return <Employees />
    case 'vision':
      return (
        <Suspense
          fallback={
            <div role="status" className="kb-loading">
              正在打开本机视觉工作台…
            </div>
          }
        >
          <Vision />
        </Suspense>
      )
    case 'knowledge':
      return (
        <Suspense
          fallback={
            <div role="status" className="kb-loading">
              正在打开本机知识库…
            </div>
          }
        >
          <Knowledge />
        </Suspense>
      )
    case 'agents':
      return <Library />
  }
}
function Workspace({ data, ...props }: Props & { data: Data }) {
  const desk = useWorkbench(props, data)
  const { rail, compact, navOpen, draw, modal, setModal, notice, disconnected, connect, runtime, openChat } =
    desk
  useEffect(() => {
    function shortcuts(e: KeyboardEvent) {
      if (modal || navOpen || draw || e.isComposing) return
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 'k') {
          e.preventDefault()
          setModal({ kind: 'search' })
        }
        if (e.key.toLowerCase() === 'n') {
          e.preventDefault()
          if (runtime.personal) openChat()
          else setModal({ kind: 'new' })
        }
      }
    }
    window.addEventListener('keydown', shortcuts)
    return () => window.removeEventListener('keydown', shortcuts)
  }, [modal, navOpen, draw, setModal, runtime.personal, openChat])
  return (
    <Context.Provider value={desk}>
      <AgentSymbols />
      <div className="shell">
        {(compact ? navOpen : rail) && <Sidebar />}
        <main className="workspace">
          <Topbar />
          {disconnected && (
            <div className="center connection-lost">
              服务连接中断，正在重试
              <Button className="textbtn" onClick={() => connect('restart')}>
                重新连接
              </Button>
            </div>
          )}
          <div className="stage">
            <Body />
          </div>
        </main>
      </div>
      <Dialogs />
      {notice && (
        <div role={notice.error ? 'alert' : 'status'} className={cx('toaster', notice.error && 'error')}>
          <Icon name={notice.error ? 'triangle' : 'done'} />
          {notice.text}
        </div>
      )}
    </Context.Provider>
  )
}
