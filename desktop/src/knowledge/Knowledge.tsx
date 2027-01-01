import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useDesk } from '../controller'
import { Button, Hit, IB, Icon, Modal, Select, cx, errorText } from '../ui'
import { AgentArt } from '../AgentArt'
import {
  KbContext,
  Title,
  Chip,
  Empty,
  Banner,
  Field,
  ModelChoice,
  Quote,
  DecisionText,
  stamp,
  kinds,
  titleOf,
  short,
  useKb,
  type Selection,
  type Screen,
  type Tab,
} from './common'
import { SourcePanel } from './SourcePanel'
import { SearchPanel, GraphPanel, AccessPanel } from './Panels'
import { WikiPanel, ReviewPanel } from './WikiPanel'
import type {
  BookList,
  Evidence,
  KnowledgeCall,
  KnowledgeResponse,
  KnowledgeScope,
  Overview,
  WikiPage,
} from '../../../sdk/shared/knowledge'

const tabs: [Tab, string, string][] = [
  ['home', '概览', 'home'],
  ['search', '查资料', 'search'],
  ['sources', '数据源', 'folder'],
  ['wiki', 'Wiki', 'book'],
  ['graph', '业务本体', 'hub'],
  ['review', '待核对', 'inbox'],
  ['grants', '员工授权', 'shield'],
  ['log', '版本记录', 'clock'],
]
type Outbound = Selection & { compose?: boolean; replace?: WikiPage }
export function Knowledge() {
  const { knowledge, runtime, session, chatKey, library, toast, modelName, health } = useDesk()
  const { entry, call: request, refresh } = knowledge
  const [list, setList] = useState<BookList>()
  const [data, setData] = useState<Overview>()
  const [screen, setScreen] = useState<Screen>({
    tab: entry.draft ? 'review' : entry.message ? 'sources' : entry.pick || entry.ref ? 'search' : 'home',
    id: entry.draft,
    role: entry.message ? 'new' : undefined,
  })
  const [picker, setPicker] = useState(false)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const jobRef = useRef('')
  const [cite, setCite] = useState<Evidence>()
  const [outbound, setOutbound] = useState<Outbound>()
  const [propose, setPropose] = useState(false)
  const [message, setMessage] = useState(entry.message)
  const [models] = useState(() => library.roles.find((r) => r.id === 'assistant')?.models ?? [])
  const [model, chooseModel] = useState(
    () =>
      entry.model ||
      localStorage.getItem('chat-model:' + runtime.namespace + ':' + chatKey) ||
      models[0] ||
      '',
  )
  const namespace = 'kb:last:' + runtime.namespace
  const sessionId = session ?? chatKey
  const requestId = useRef(0)
  const body = useRef<HTMLDivElement>(null)
  const load = useCallback(
    async (id?: string, initial = false, keepMessage = false) => {
      const n = ++requestId.current
      const result = await request('list')
      const current =
        result.libraries.find((b) => b.id === (id || localStorage.getItem(namespace))) ?? result.libraries[0]
      if (id && id !== current?.id) throw Error('知识库已不可用，或与当前工作区不匹配')
      const next = current ? await request('overview', { library: current.id }) : undefined
      if (requestId.current !== n) return
      setList(result)
      setData(next)
      if (next) {
        localStorage.setItem(namespace, next.library.id)
        if (initial && entry.ref) setCite(await request('read', { library: next.library.id, ref: entry.ref }))
        if (!initial && !keepMessage)
          setScreen({
            tab: next.sources.length ? 'home' : 'sources',
            role: next.sources.length ? undefined : 'new',
          })
      }
    },
    [namespace, request, entry.ref],
  )
  useEffect(() => {
    void load(entry.library, true).catch((e) => setError(errorText(e)))
    return () => {
      requestId.current++
      if (jobRef.current) void request('cancel', { job: jobRef.current }).catch(() => {})
    }
  }, [load, entry.library, request])
  const call = useMemo<KnowledgeCall>(
    () => (operation, input) =>
      request(operation, { revision: data?.library.revision, ...input, library: data?.library.id }),
    [data, request],
  )
  const reload = useCallback(async () => {
    const next = await call('overview')
    setData(next)
    setList(
      (value) =>
        value && {
          ...value,
          libraries: value.libraries.map((b) => (b.id === next.library.id ? next.library : b)),
        },
    )
    await refresh()
    return next
  }, [call, refresh])
  function run(label: string, work: (job: string) => Promise<void>) {
    if (jobRef.current) return
    const job = crypto.randomUUID()
    jobRef.current = job
    setError('')
    setBusy(label)
    void work(job)
      .catch((e) => {
        setError(errorText(e))
        toast(errorText(e), true)
      })
      .finally(() => {
        if (jobRef.current === job) {
          jobRef.current = ''
          setBusy('')
        }
      })
  }
  function show(next: Screen) {
    setError('')
    setCite(undefined)
    setMessage(undefined)
    setScreen(next)
    body.current?.scrollTo(0, 0)
  }
  function create() {
    if (!name.trim()) return
    run('正在建立本地知识库', async () => {
      const book = await request('create', { name: name.trim() })
      await load(book.id)
      setPicker(false)
      setName('')
      setScreen({ tab: 'sources', role: 'new' })
      toast('已创建「' + book.name + '」')
    })
  }
  function inspect(ref: string) {
    run('正在读取原始版本', async () => setCite(await call('read', { ref })))
  }
  function confirmUse(selection: Selection) {
    setPropose(false)
    setOutbound(selection)
  }
  function make(hits: Evidence[], replace?: WikiPage) {
    setOutbound({ hits, replace, compose: true })
  }
  const currentModel = models.includes(model) ? model : models[0] || ''
  const target = health.backend?.models.find((m) => m.alias === currentModel)
  const errorBar = error ? (
    <Banner tone="warn" onClose={() => setError('')}>
      {error}{' '}
      <Hit
        onClick={() =>
          run('正在刷新', async () => {
            if (data) await reload()
            else await load()
          })
        }
      >
        刷新
      </Hit>
    </Banner>
  ) : null
  const form = (
    <form
      className="kb-create"
      onSubmit={(e) => {
        e.preventDefault()
        create()
      }}
    >
      <Field label="知识库名称">
        <input
          data-initial-focus
          aria-label="知识库名称"
          value={name}
          maxLength={64}
          placeholder="输入项目或主题名称"
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Button className="primary" disabled={!name.trim() || !!busy} icon="add" type="submit">
        创建知识库
      </Button>
    </form>
  )
  if (!list || !data)
    return (
      <section className="kb-root kb-start box-scroll">
        {errorBar}
        {list ? (
          <div className="kb-first">
            <div className="kb-beacon">
              <AgentArt size={88} />
            </div>
            <Chip icon="lock">本机 · 当前工作区</Chip>
            <h1>创建你的知识库</h1>
            {message ? (
              <p>
                {message.excerpt ? '已保留选中的文字。' : '已保留整条内容。'}创建后可先预览，再决定是否收录。
              </p>
            ) : (
              <p>
                收录项目资料，给每个回答保留一条回到原文的路。
                <br />
                需要时，再交给模型整理为 Wiki。
              </p>
            )}
            {form}
            {message ? (
              <Button className="ghost" disabled={!!busy} icon="back" onClick={knowledge.cancelMessage}>
                返回会话
              </Button>
            ) : (
              <div className="kb-start-icons">
                {(['file', 'web', 'db', 'api', 'git'] as const).map((k) => (
                  <span key={k}>
                    <Icon name={kinds[k][1]} />
                    {kinds[k][0]}
                  </span>
                ))}
              </div>
            )}
            <small>本机文件按系统账号保护。请勿收录密码或密钥。</small>
          </div>
        ) : (
          !error && <span>正在打开当前工作区…</span>
        )}
      </section>
    )
  const state = {
    list,
    data,
    screen,
    call,
    reload,
    show,
    inspect,
    run,
    busy,
    model: currentModel,
    models,
    chooseModel,
    make,
    confirmUse,
  }
  const libraryId = data.library.id
  function send(out: Outbound) {
    if (!data || !currentModel) return
    if (out.compose) {
      run('正在核对模型引文', async (job) => {
        const result = await call('compose', {
          model: currentModel,
          confirm: true,
          refs: out.hits?.map((hit) => hit.ref),
          page: out.replace?.page,
          job,
        })
        setOutbound(undefined)
        await reload()
        show({ tab: 'review', id: result.draft.id })
        toast('草稿待核对 · 输入 ' + result.inputTokens + ' / 输出 ' + result.outputTokens + ' tokens')
      })
      return
    }
    const scope: KnowledgeScope = {
      library: libraryId,
      revision: out.decision?.revision ?? data.library.revision,
      model: currentModel,
      confirm: true,
      ...(out.decision
        ? {
            page: out.decision.page,
            decision: { ref: out.decision.ref, purpose: out.decision.purpose, version: out.decision.version },
          }
        : out.article
          ? { page: out.article.page }
          : out.grant
            ? { grant: out.grant.id }
            : { refs: out.hits?.map((h) => h.ref) }),
      ...(!out.grant && !out.decision && propose ? { propose: true } : {}),
    }
    knowledge.attach({
      scope,
      session: sessionId,
      label: out.decision
        ? out.decision.purpose + ' · 规则 v' + out.decision.version
        : (out.article?.content.title ??
          (out.grant
            ? '已授权的员工摘要'
            : out.hits?.length === 1
              ? out.hits[0].path
              : (out.hits?.length ?? 0) + ' 段原文')),
      details: data.library.name + ' · ' + modelName(currentModel),
    })
  }
  return (
    <KbContext.Provider value={state}>
      <div className="kb-root" data-view={screen.tab}>
        <div className="kb-nav">
          <div className="kb-switch">
            <Select
              label="当前知识库"
              value={libraryId}
              items={list.libraries.map((b) => [b.id, b.name])}
              disabled={!!busy}
              change={(id) =>
                run('正在打开知识库', async () => {
                  await load(id, false, !!message)
                })
              }
              describe={(id) => ({
                icon: 'book',
                note: '版本 ' + list.libraries.find((b) => b.id === id)?.revision,
              })}
            />
            <IB icon="add" label="新建知识库" onClick={() => setPicker(true)} disabled={!!busy} />
          </div>
          <nav aria-label="知识库导航">
            {tabs.map(([key, text, icon]) => (
              <Hit
                key={key}
                icon={icon}
                aria-current={screen.tab === key ? 'page' : undefined}
                disabled={!!busy}
                onClick={() => show({ tab: key })}
              >
                {text}
                {key === 'review' && !!data.drafts.length && <sup>{data.drafts.length}</sup>}
              </Hit>
            ))}
          </nav>
        </div>
        {errorBar}
        {busy && (
          <div role="status" className="kb-working">
            <span />
            {busy}
            <Hit onClick={() => void request('cancel', { job: jobRef.current }).catch(() => {})}>取消</Hit>
          </div>
        )}
        <div className="kb-body box-scroll" ref={body}>
          {/* A user-edited chat excerpt follows an explicit library choice.
              SourceForm independently scopes and expires its preview. */}
          <div key={message ? 'chat-import' : libraryId + screen.tab} className="kb-inner">
            {screen.tab === 'home' && <Home />}
            {screen.tab === 'sources' && (
              <SourcePanel key={screen.role + (screen.source?.id ?? '')} message={message} />
            )}
            {screen.tab === 'search' && <SearchPanel />}
            {screen.tab === 'wiki' && <WikiPanel />}
            {screen.tab === 'review' && <ReviewPanel />}
            {screen.tab === 'graph' && <GraphPanel />}
            {screen.tab === 'grants' && <AccessPanel />}
            {screen.tab === 'log' && <Log />}
          </div>
        </div>
        {picker && (
          <Modal title="新建知识库" icon="book" className="kb-modal" close={() => setPicker(false)}>
            {form}
            {errorBar}
          </Modal>
        )}
        {cite && (
          <Modal
            title="原文与版本"
            icon="book"
            side="right"
            className="kb-modal"
            close={() => setCite(undefined)}
            footer={
              <>
                <Button onClick={() => setCite(undefined)}>关闭</Button>
                {cite.current && (
                  <Button
                    className="primary"
                    onClick={() => {
                      setCite(undefined)
                      confirmUse({ hits: [cite] })
                    }}
                  >
                    仅本轮引用
                  </Button>
                )}
              </>
            }
          >
            <div className="kb-stack">
              <h2>原文与版本</h2>
              {!cite.current && <Banner tone="warn">依据已更新。这是当时的原文，不能用于新的判断。</Banner>}
              <Quote hit={cite} />
              <small>
                收录于 {new Date(cite.collected).toLocaleString()}
                <br />
                版本 {cite.pin}
                <br />
                片段 SHA-256 {cite.digest}
              </small>
            </div>
          </Modal>
        )}
        {outbound && (
          <Modal
            title={outbound.compose ? '确认模型整理范围' : '仅本轮使用'}
            icon={outbound.compose ? 'spark' : 'shield'}
            close={() => {
              if (!busy) setOutbound(undefined)
            }}
            className="kb-modal"
            footer={
              <>
                <Button
                  onClick={() => {
                    if (busy) void request('cancel', { job: jobRef.current }).catch(() => {})
                    else setOutbound(undefined)
                  }}
                >
                  {busy ? '停止整理' : '取消'}
                </Button>
                <Button className="primary" disabled={!!busy || !currentModel} onClick={() => send(outbound)}>
                  {busy ? '正在整理…' : outbound.compose ? '发送片段并生成草稿' : '带回会话'}
                </Button>
              </>
            }
          >
            <div className="kb-stack">
              <Field label={'目标模型 · ' + (target?.provider ?? '当前服务')}>
                <ModelChoice locked={!!outbound.grant || !!busy} />
              </Field>
              <Banner>
                {outbound.decision
                  ? '主 Agent 将收到所列判断、字段和引文。本轮不会发送整份记录、人工备注或其他案例。'
                  : outbound.compose
                    ? '只发送下方原文和片段编号。模型可能按用量计费，生成结果需要你核对。'
                    : outbound.grant
                      ? '发送任务时，指定员工仅收到你核对的摘要。主 Agent 汇总结果。'
                      : '发送消息后，主 Agent 将收到下方资料和问题。本轮只核对资料，不访问文件、不派工。'}
              </Banner>
              {outbound.replace && <p>修订「{outbound.replace.content.title}」· 人工备注将保留</p>}
              {outbound.decision?.context && (
                <>
                  <div className="kb-row">
                    <b>{outbound.decision.purpose}</b>
                    <Chip color="green">规则 v{outbound.decision.version}</Chip>
                  </div>
                  <b>{outbound.decision.context.title}</b>
                  <pre>{outbound.decision.context.wiki}</pre>
                  <small>
                    本机按业务时间选取 v{outbound.decision.version}，当前已发布至 v
                    {outbound.decision.activeVersion}。发送前将再次校验版本和权限。
                  </small>
                  {outbound.decision.context.evidence.map((part) => (
                    <div className="kb-quote" key={part.ref}>
                      <div className="kb-location">
                        <Icon name="link" />
                        <span>
                          [{part.number}] {part.path} · L{part.start}–{part.end}
                        </span>
                        <code title={part.version}>{short(part.version)}</code>
                      </div>
                      <DecisionText text={part.text} first={part.number === 1} />
                    </div>
                  ))}
                </>
              )}
              {outbound.hits?.map((h) => (
                <Quote key={h.ref} hit={h} compact />
              ))}
              {outbound.article && (
                <div className="kb-stack">
                  <b>
                    {outbound.article.content.title} · v{outbound.article.version}
                  </b>
                  {outbound.article.content.purpose && (
                    <small>工作用途 · {outbound.article.content.purpose}</small>
                  )}
                  <pre>{outbound.article.content.body}</pre>
                  {outbound.article.content.citations.map((c, i) => (
                    <blockquote key={i}>{c.quote}</blockquote>
                  ))}
                </div>
              )}
              {outbound.grant && <pre>{outbound.grant.summary}</pre>}
              {!outbound.compose && !outbound.grant && !outbound.decision && (
                <label className="kb-tick">
                  <input type="checkbox" checked={propose} onChange={(e) => setPropose(e.target.checked)} />
                  允许主 Agent 提议 Wiki 草稿，保存前再确认
                </label>
              )}
              {errorBar}
            </div>
          </Modal>
        )}
      </div>
    </KbContext.Provider>
  )
}

function Home() {
  const { data, show, run, busy, call } = useKb()
  const [report, setReport] = useState<KnowledgeResponse['inspection']>()
  const [q, setQ] = useState('')
  const sources = data.sources.filter((s) => s.status !== 'revoked')
  const current = data.pages.filter((p) => !p.stale)
  const stale = data.pages.filter((p) => p.stale)
  const facts = current.reduce((n, p) => n + p.content.facts.length, 0)
  return (
    <>
      <Title
        subtitle="仅在当前工作区使用，点击引用可追溯到收录时的原文。"
        actions={
          <>
            {!!sources.length && (
              <Button
                icon="shield"
                disabled={!!busy}
                onClick={() =>
                  run('核对原文、关联与适用时间', async (job) => setReport(await call('inspection', { job })))
                }
              >
                本机巡检
              </Button>
            )}
            <Button className="primary" icon="add" onClick={() => show({ tab: 'sources', role: 'new' })}>
              添加来源
            </Button>
          </>
        }
      >
        {data.library.name}
      </Title>
      {report && (
        <Modal
          icon="shield"
          side="right"
          title="知识库巡检"
          className="kb-modal"
          close={() => setReport(undefined)}
          footer={<Button onClick={() => setReport(undefined)}>关闭巡检</Button>}
        >
          <div className="kb-stack">
            <div className="kb-row">
              <h2>知识库巡检</h2>
              <Chip color={report.findings.some((f) => f.needsReview) ? 'amber' : 'green'}>
                需要核对 · {report.findings.filter((f) => f.needsReview).length} 项
              </Chip>
            </div>
            <small>
              本机快照 v{report.revision} · {report.sources} 个来源 · {report.pages} 篇词条 · {report.drafts}{' '}
              份草稿
            </small>
            <Banner>只检查已收录的资料，不刷新远端或调用模型。独立词条和未整理的原文可以继续保留。</Banner>
            {report.findings.map((item) => (
              <Hit
                key={item.kind + item.id + item.detail}
                icon={item.needsReview ? 'triangle' : 'book'}
                className="kb-item"
                onClick={() => {
                  setReport(undefined)
                  if (item.kind === 'source')
                    show({ tab: 'search', source: sources.find((s) => s.id === item.id) })
                  else show({ tab: item.kind, id: item.id })
                }}
              >
                <div>
                  <b>{item.title}</b>
                  <small>{item.detail}</small>
                </div>
                <Icon name="right" />
              </Hit>
            ))}
            {!report.findings.length && (
              <Empty icon="done" title="当前依据可用" text="没有发现失效引用、过期规则或尚待整理的来源。" />
            )}
          </div>
        </Modal>
      )}
      <div className="kb-card kb-hero">
        <div className="kb-hero-map" aria-hidden="true">
          <span />
          <span />
          <span />
          <div className="kb-beacon">
            <AgentArt size={70} />
          </div>
          <Icon name="book" />
          <Icon name="hub" />
          <Icon name="folder" />
        </div>
        <div className="kb-search-area">
          <Chip icon="lock">本机检索 · 不调用模型</Chip>
          <h2>{sources.length ? '从原文开始查证' : '先收录一份工作资料'}</h2>
          {sources.length ? (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                show({ tab: 'search', term: q })
              }}
              className="kb-find"
            >
              <Icon name="search" />
              <input
                value={q}
                aria-label="搜索知识"
                placeholder="输入编号、方法名或原文关键词"
                onChange={(e) => setQ(e.target.value)}
              />
              <Button className="primary" type="submit" icon="right">
                查找
              </Button>
            </form>
          ) : (
            <div className="kb-actions">
              {(['git', 'file', 'web', 'db', 'api'] as const).map((k) => (
                <Button
                  className="tonal"
                  key={k}
                  icon={kinds[k][1]}
                  onClick={() => show({ tab: 'sources', role: 'new', id: k })}
                >
                  {kinds[k][0]}
                </Button>
              ))}
            </div>
          )}
        </div>
      </div>
      <div className="kb-stats">
        {(
          [
            ['sources', '数据源', sources.length, 'folder'],
            ['search', '原文片段', sources.reduce((n, s) => n + s.pieces, 0), 'file'],
            ['wiki', '有效词条', current.length, 'book'],
            ['graph', '已确认属性', facts, 'hub'],
          ] as const
        ).map(([tab, label, n, icon]) => (
          <Hit key={label} onClick={() => show({ tab })}>
            <span>
              <Icon name={icon} />
              {label}
            </span>
            <b>{n.toLocaleString()}</b>
            <Icon name="right" />
          </Hit>
        ))}
      </div>
      <div className="kb-grid even">
        <section className="kb-card kb-stack">
          <div className="kb-row">
            <h3>最近收录</h3>
            <Hit onClick={() => show({ tab: 'sources' })}>
              全部来源
              <Icon name="right" />
            </Hit>
          </div>
          {!sources.length && (
            <Empty title="还没有资料" text="添加来源后，可以在这里查看版本和收录范围。" icon="folder" />
          )}
          {sources.slice(0, 5).map((s) => (
            <Hit
              className="kb-item"
              key={s.id}
              icon={kinds[s.kind][1]}
              onClick={() => show({ tab: 'search', source: s })}
            >
              <div>
                <b>{titleOf(s)}</b>
                <small>
                  {s.files} 份 · {short(s.pin)}
                </small>
              </div>
              <small>{stamp(s.updated)}</small>
            </Hit>
          ))}
        </section>
        <section className="kb-card kb-stack">
          <div className="kb-row">
            <h3>需要核对</h3>
            <Chip color={data.drafts.length + stale.length ? 'amber' : 'green'}>
              {data.drafts.length + stale.length}
            </Chip>
          </div>
          {!data.drafts.length && !stale.length && (
            <Empty title="没有待核对事项" text="Wiki 修订和依据变动会在这里提醒你。" icon="done" />
          )}
          {data.drafts.map((d) => (
            <Hit
              className="kb-item"
              icon="inbox"
              key={d.id}
              onClick={() => show({ tab: 'review', id: d.id })}
            >
              <div>
                <b>{d.content.title}</b>
                <small>修订草稿 · {stamp(d.at)}</small>
              </div>
              <Icon name="right" />
            </Hit>
          ))}
          {stale.map((p) => (
            <Hit
              className="kb-item"
              icon="triangle"
              key={p.page}
              onClick={() => show({ tab: 'wiki', id: p.page })}
            >
              <div>
                <b>{p.content.title}</b>
                <small>依据已更新 · v{p.version}</small>
              </div>
              <Icon name="right" />
            </Hit>
          ))}
        </section>
      </div>
    </>
  )
}

const actions: Record<string, string> = {
  initial: '首次收录',
  scope: '调整范围',
  checkpoint: '更新检查点',
  update: '增量更新',
  rebuild: '重建索引',
  draft: '生成修订草稿',
  publish: '发布 Wiki',
  publishset: '共同发布 Wiki',
  discard: '退回草稿',
  share: '授权员工',
  revoke: '撤销访问',
  rollback: '回退词条',
  pause: '暂停更新',
  resume: '恢复更新',
  delete: '删除来源',
}
function Log() {
  const { data } = useKb()
  const { knowledge } = useDesk()
  const [usage, setUsage] = useState<import('../../../sdk/shared/knowledge').KnowledgeResponse['usage']>([])
  useEffect(() => {
    void knowledge
      .call('usage', { library: data.library.id })
      .then(setUsage)
      .catch(() => setUsage([]))
  }, [knowledge.call, data.library.id])
  return (
    <>
      <Title subtitle="变更按本机记录时间排序。回退词条会创建新版本。">版本记录</Title>
      <div className="kb-grid even">
        <section className="kb-card kb-stack">
          <h3>知识变更</h3>
          {data.log.map((item) => (
            <div className="kb-item" key={item.revision}>
              <Chip>v{item.revision}</Chip>
              <div>
                <b>{actions[item.action] ?? item.action}</b>
                <small>
                  {data.pages.find((p) => p.page === item.ref)?.content.title ??
                    data.sources.find((s) => s.id === item.ref)?.address ??
                    short(item.ref)}
                </small>
              </div>
              <small>{stamp(item.at)}</small>
            </div>
          ))}
          {!data.log.length && <small>还没有变更记录。</small>}
        </section>
        <section className="kb-card kb-stack">
          <h3>模型与引用记录</h3>
          {usage.map((item, i) => (
            <div key={i} className={cx('kb-item')}>
              <Icon name="spark" />
              <div>
                <b>
                  {item.task === 'compile'
                    ? '整理草稿'
                    : item.actor === 'assistant'
                      ? '主 Agent 引用'
                      : '员工授权摘要'}
                </b>
                <small>
                  {item.model} ·{' '}
                  {item.input || item.output ? item.input + ' 输入 / ' + item.output + ' 输出' : item.task}
                </small>
              </div>
              <small>{stamp(item.at)}</small>
            </div>
          ))}
          {!usage.length && <small>本机收录和查找不会产生模型记录。</small>}
        </section>
      </div>
    </>
  )
}
