import { useState } from 'react'
import { localCatalog, localTool } from './local-capabilities'
import { useDesk } from './controller'
import { templates, writeTemplates } from './Assignment'
import { colors, dispatchNote, riskNames } from './model'
import { Button, cx, Empty, Face, Hit, IB, Icon, Options, Pill, State } from './ui'
import { RunStatus } from './Runs'

export function Library() {
  const { library, runtime, workers, assignment, setModal, toast, review } = useDesk()
  const [tab, setTab] = useState<'roles' | 'skills' | 'tools' | 'templates'>('roles')
  const [query, search] = useState('')
  const [presets, setPresets] = useState(() => templates(runtime.namespace))
  const [remove, setRemove] = useState<number>()
  const matches = (...values: string[]) => values.join(' ').toLowerCase().includes(query.trim().toLowerCase())
  const capabilities = runtime.workspace ? localCatalog(library.tools, workers) : library.tools
  const items =
    tab === 'roles'
      ? library.roles
          .filter((r) => matches(r.label, r.specialty, r.prompt))
          .map((role) => (
            <Hit
              className={cx('library-card', colors[role.avatar])}
              key={role.id}
              onClick={() => assignment(undefined, role.id)}
            >
              <div className="r gap12">
                <Face id={role.id} size={48} roles={library.roles} />
                <div className="stack tight grow">
                  <h3>{role.label}</h3>
                  <small>{role.specialty}</small>
                </div>
                <Icon name={review ? 'tune' : 'userplus'} />
              </div>
              <p>{role.prompt}</p>
              <div className="r gap6">
                <Pill icon="tool" tone="blue">
                  {role.defaultTools.length} 工具
                </Pill>
                <Pill icon="bolt" tone="purple">
                  {role.defaultSkills.length} 技能
                </Pill>
                <span className="end muted">{review ? '查看配置' : '指派'}</span>
              </div>
            </Hit>
          ))
      : tab === 'skills'
        ? library.skills
            .filter((s) => matches(s.label, s.description, s.id))
            .map((skill) => (
              <article className="library-card purple" key={skill.id}>
                <div className="r">
                  <span className="square purple">
                    <Icon name="bolt" />
                  </span>
                  <h3>{skill.label}</h3>
                  <small className="end" title={skill.version}>
                    v{skill.version.slice(0, 8)}
                  </small>
                </div>
                <p>{skill.description}</p>
                <div className="r wrap">
                  {skill.requires.map((tool) => (
                    <Pill key={tool} icon="tool" tone="blue">
                      {library.tools.find((t) => t.id === tool)?.label ?? tool}
                    </Pill>
                  ))}
                </div>
              </article>
            ))
        : tab === 'tools'
          ? capabilities
              .filter((t) => matches(t.label, t.id, t.description))
              .map((tool) => (
                <article className="library-card blue" key={tool.id}>
                  <div className="r">
                    <span className="square blue">
                      <Icon name="tool" />
                    </span>
                    <h3>{tool.label}</h3>
                  </div>
                  <p>{tool.description}</p>
                  <div className="split">
                    <small className="mono">{tool.id}</small>
                    <Pill icon="shield" tone={riskNames[tool.risk][1]}>
                      {riskNames[tool.risk][0]}
                    </Pill>
                  </div>
                </article>
              ))
          : presets
              .map((preset, index) => ({ preset, index }))
              .filter(({ preset }) => matches(preset.title, preset.goal))
              .map(({ preset, index }) => (
                <article className="library-card purple" key={index}>
                  <div className="r">
                    <Face id={preset.agent} roles={library.roles} size={33} />
                    <h3>{preset.title}</h3>
                    <IB label="删除模板" icon="remove" className="end" onClick={() => setRemove(index)} />
                  </div>
                  <p>{preset.goal}</p>
                  {remove === index ? (
                    <div className="r">
                      <Button onClick={() => setRemove(undefined)}>取消</Button>
                      <Button
                        className="danger"
                        onClick={() => {
                          const next = presets.filter((_, i) => i !== index)
                          writeTemplates(runtime.namespace, next)
                          setPresets(next)
                          setRemove(undefined)
                          toast('模板已删除')
                        }}
                      >
                        确认删除
                      </Button>
                    </div>
                  ) : (
                    <Button
                      className="tonal"
                      onClick={() => setModal({ kind: 'assign', preset: index })}
                      disabled={!library.roles.length || !!review}
                    >
                      套用模板
                    </Button>
                  )}
                </article>
              ))
  return (
    <section className="library box-scroll">
      <div className="page-limit">
        <div className="split">
          <div className="stack">
            <h1>Agent 与技能</h1>
            <small>从 {runtime.name} 读取，权限以执行时的服务配置为准。</small>
          </div>
          <div className="r local-search-row">
            {runtime.personal && (
              <Button icon="folder" className="tonal" onClick={() => setModal({ kind: 'local' })}>
                本地任务
              </Button>
            )}
            <input
              className="jinput local-search"
              aria-label="搜索能力"
              placeholder="搜索角色、技能或工具"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </div>
        </div>
        <div className="library-tab">
          <Options
            label="能力分类"
            className="tabs"
            value={tab}
            change={(v) => {
              setTab(v)
              search('')
            }}
            items={[
              ['roles', runtime.personal ? '内置角色' : '协作 Agent', 'users', library.roles.length],
              ['skills', '技能', 'bolt', library.skills.length],
              ['tools', '工具', 'tool', capabilities.length],
              ...(!review
                ? [['templates', '我的模板', 'copy', presets.length] as ['templates', string, string, number]]
                : []),
            ]}
          />
        </div>
        {items.length ? (
          <div className="library-grid">{items}</div>
        ) : (
          <Empty
            icon="search"
            title={tab === 'templates' && !query ? '还没有模板' : '暂无匹配结果'}
            hint={
              tab === 'templates'
                ? '在指派页面点击「存为模板」，即可在当前工作区复用。'
                : '检查搜索关键词或服务配置。'
            }
          />
        )}
      </div>
    </section>
  )
}

export function Inbox() {
  const {
    pending,
    approvals,
    board,
    supply,
    library,
    inspect,
    openRun,
    setModal,
    boards,
    switchBoard,
    go,
    label,
  } = useDesk()
  const intent = board.data.intent
  const other = boards.filter((b) => b.id !== board.id && b.pending)
  const count = pending.length + approvals.length + (intent ? 1 : 0)
  return (
    <div className="library box-scroll">
      <div className="page-limit narrow stack gap20">
        <div className="split">
          <div className="stack tight">
            <h1>待我处理</h1>
            <small>
              {board.title} · {count} 项待处理
            </small>
          </div>
          <Button icon="msg" className="tonal" onClick={() => go('messages')}>
            通信中心
          </Button>
        </div>
        {!!approvals.length && <h4>工具审批 · 当前服务</h4>}
        {approvals.map(({ run, approval }) => (
          <Hit className="desk-item" key={approval.id} onClick={() => openRun(run.id)}>
            <span className="square amber">
              <Icon name="shield" />
            </span>
            <div className="stack tight grow">
              <b>{localTool(approval.tool)?.label ?? approval.tool}</b>
              <small className="clip">
                {approval.path} · {approval.risk}
              </small>
            </div>
            <Pill tone="amber">待审批</Pill>
            <Icon name="right" />
          </Hit>
        ))}
        {intent && (
          <Hit className="desk-item" onClick={() => setModal({ kind: 'confirmPlan', intent })}>
            <span className="square amber">
              <Icon name="box" />
            </span>
            <div className="stack tight grow">
              <b>核对模拟补货申请</b>
              <small>
                {supply?.sku ?? board.title} · {board.data.quantity} 件
              </small>
            </div>
            <Icon name="right" />
          </Hit>
        )}
        {pending.map((t) => (
          <Hit key={t.id} className="desk-item" onClick={() => inspect(t.id)}>
            <Face id={t.spec.agent} roles={library.roles} size={38} />
            <div className="stack tight grow">
              <b className="clip">{t.spec.title}</b>
              <small className="clip">
                {t.id} · {label(t.spec.agent)} · {dispatchNote(board, t)}
              </small>
            </div>
            <State value={t.status} />
            <Icon name="right" />
          </Hit>
        ))}
        {!count && (
          <Empty title="当前工作区没有待处理项" icon="done">
            <Button onClick={() => go('team')}>回到协作</Button>
          </Empty>
        )}
        {!!other.length && <h4>其他工作区</h4>}
        {other.map((b) => (
          <Hit key={b.id} className="desk-item" icon="folder" onClick={() => switchBoard(b.id)}>
            {b.title}
            <span className="badge amber end">{b.pending}</span>
            <Icon name="right" />
          </Hit>
        ))}
      </div>
    </div>
  )
}

export function History() {
  const {
    runtime,
    label,
    sessions,
    sessionTitle,
    sessionIndex,
    runs,
    openRun,
    openChat,
    refreshRuns,
    report,
  } = useDesk()
  const [filter, setFilter] = useState('')
  const matches = sessionIndex.filter((s) =>
    (s.title + ' ' + s.id).toLowerCase().includes(filter.trim().toLowerCase()),
  )
  const [tab, setTab] = useState<'runs' | 'sessions'>('runs')
  return (
    <section className="library box-scroll">
      <div className="page-limit narrow">
        <div className="split">
          <h1>运行记录</h1>
          <IB icon="refresh" label="刷新运行记录" onClick={() => refreshRuns().catch(report)} />
        </div>
        <div className="library-tab">
          <Options
            label="记录类型"
            className="tabs"
            value={tab}
            change={setTab}
            items={[
              ['runs', '本次服务', 'waveform', runs.length],
              ['sessions', '已保存会话', 'msg', sessions.length],
            ]}
          />
        </div>
        {tab === 'sessions' && sessions.length > 0 && (
          <div className="session-find">
            <Icon name="search" size={16} />
            <input
              type="search"
              className="jinput"
              placeholder="查找会话标题或编号"
              aria-label="查找已保存会话"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
        )}
        <div className="stack gap12">
          {tab === 'runs' ? (
            runs.length ? (
              runs.map((run) => (
                <Hit key={run.id} className="desk-item" onClick={() => openRun(run.id)}>
                  <span className="square purple">
                    <Icon name="waveform" />
                  </span>
                  <span className="stack tight grow">
                    <b className="clip">{runtime.personal ? label(run.worker) : run.worker}</b>
                    <small className="clip">{run.session ? sessionTitle(run.session) : run.id}</small>
                  </span>
                  <small>
                    模型 {run.usage.modelCalls} · 工具 {run.usage.toolCalls}
                  </small>
                  <RunStatus run={run} />
                  <Icon name="right" />
                </Hit>
              ))
            ) : (
              <Empty title="暂无运行记录" hint="从会话、协作任务或业务面板发起一次执行。" />
            )
          ) : matches.length ? (
            matches.map(({ id, title, updated, turns }) => (
              <Hit className="desk-item" icon="msg" key={id} onClick={() => openChat(id)}>
                <span className="grow stack tight">
                  <b className="clip">{title}</b>
                  {title !== id && (
                    <small className="clip">
                      {id}
                      {turns > 0 ? ' · ' + turns + ' 轮对话' : ''}
                    </small>
                  )}
                </span>
                {updated > 0 && (
                  <small>
                    {new Date(updated).toLocaleString('zh-CN', {
                      month: 'numeric',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                      hour12: false,
                    })}
                  </small>
                )}
                <Icon name="right" />
              </Hit>
            ))
          ) : (
            <Empty title={sessions.length ? '没有匹配的会话' : '还没有已保存的会话'} icon="msg" />
          )}
        </div>
      </div>
    </section>
  )
}
