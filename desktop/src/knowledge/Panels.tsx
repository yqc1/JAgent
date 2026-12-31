import { useEffect, useState } from 'react'
import { useDesk } from '../controller'
import { Button, Hit, Icon, IB, Select, Modal, errorText } from '../ui'
import { AgentArt } from '../AgentArt'
import {
  Banner,
  Chip,
  Empty,
  Field,
  ModelChoice,
  Quote,
  Title,
  iso,
  localDate,
  range,
  short,
  stamp,
  titleOf,
  useKb,
} from './common'
import type { DomainGraph, Evidence, KnowledgeResponse, WikiPage } from '../../../sdk/shared/knowledge'

export function SearchPanel() {
  const { screen, data, call, show, run, confirmUse, make, busy } = useKb()
  const [search, setSearch] = useState(screen.term ?? '')
  const [q, setQ] = useState(screen.term ?? '')
  const [source, setSource] = useState(screen.source?.id ?? '')
  const [versions, setVersions] = useState<KnowledgeResponse['versions']>([])
  const [version, setVersion] = useState(0)
  const [selected, setSelected] = useState<Evidence[]>([])
  const [hits, setHits] = useState<Evidence[]>([])
  const [related, setRelated] = useState<KnowledgeResponse['related']>([])
  const [index, setIndex] = useState(0)
  const [offset, setOffset] = useState(0)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const original = screen.edit?.article
  const available = data.sources.filter((s) => s.status !== 'revoked')
  useEffect(() => {
    let live = true
    setRelated([])
    if (q && !source && !version && !original && !offset)
      void call('related', { query: q })
        .then((items) => {
          if (live) setRelated(items)
        })
        .catch(() => {})
    return () => {
      live = false
    }
  }, [q, source, version, original, offset, call])
  useEffect(() => {
    let live = true
    setVersions([])
    if (source)
      void call('versions', { source })
        .then((rows) => {
          if (live) setVersions(rows)
        })
        .catch((e) => {
          if (live) setError(errorText(e))
        })
    return () => {
      live = false
    }
  }, [call, source])
  useEffect(() => {
    let live = true
    setLoading(true)
    setError('')
    setHits([])
    void call('search', { query: q, source, snapshot: version, offset, limit: 21 })
      .then((rows) => {
        if (live) {
          setHits(rows)
          setIndex(0)
        }
      })
      .catch((e) => {
        if (live) setError(errorText(e))
      })
      .finally(() => {
        if (live) setLoading(false)
      })
    return () => {
      live = false
    }
  }, [call, q, source, version, offset])
  const hit = hits[index]
  const parts = selected.length ? selected : hit?.current ? [hit] : []
  const toggle = (h: Evidence) =>
    setSelected((values) =>
      values.some((v) => v.ref === h.ref) ? values.filter((v) => v.ref !== h.ref) : [...values, h],
    )
  const row = available.find((s) => s.id === source)
  const disabled = !!busy || loading || !parts.length
  function goPage(step: number) {
    setOffset((prev) => Math.max(0, prev + step * 20))
  }
  return (
    <>
      <Title
        subtitle={
          original
            ? '为「' + original.content.title + '」重新选择当前依据。'
            : '输入原文、编号、方法名或文件名。未选择版本时仅查最新资料。'
        }
        actions={
          <Button icon="add" onClick={() => show({ tab: 'sources', role: 'new' })}>
            添加来源
          </Button>
        }
      >
        查资料
      </Title>
      {!available.length ? (
        <div className="kb-card">
          <Empty
            title="还没有可查的资料"
            text="先添加工作区文件、网页摘录、业务记录或代码仓库。"
            icon="folder"
          />
        </div>
      ) : (
        <>
          <div className="kb-query">
            <form
              className="kb-find"
              onSubmit={(e) => {
                e.preventDefault()
                setQ(search.trim())
                setOffset(0)
              }}
            >
              <Icon name="search" />
              <input
                aria-label="检索原文"
                value={search}
                placeholder="查找关键词、编号或代码"
                onChange={(e) => setSearch(e.target.value)}
              />
              {search && (
                <IB
                  icon="close"
                  label="清空关键词"
                  onClick={() => {
                    setSearch('')
                    setQ('')
                    setOffset(0)
                  }}
                />
              )}
              <Button className="primary" type="submit">
                查找
              </Button>
            </form>
            <Select
              label="限定来源"
              value={source}
              items={[['', '全部来源'], ...available.map((s) => [s.id, titleOf(s)] as const)]}
              change={(id) => {
                setVersion(0)
                setSource(id)
                setOffset(0)
              }}
              describe={(id) => {
                const s = available.find((s) => s.id === id)
                return { icon: 'folder', note: s ? short(s.pin) : '' }
              }}
            />
            {row && (
              <Select
                label="资料版本"
                value={String(version)}
                items={[
                  ['0', '当前 · ' + short(row.pin)],
                  ...versions
                    .slice(1)
                    .map((v) => [String(v.snapshot), stamp(v.at) + ' · ' + short(v.pin)] as const),
                ]}
                change={(id) => {
                  setVersion(Number(id))
                  setOffset(0)
                }}
              />
            )}
          </div>
          {error && <Banner tone="warn">{error}</Banner>}
          {selected.length > 0 && (
            <div className="kb-basket">
              <b>已选 {selected.length}</b>
              {selected.map((item, i) => (
                <Hit key={item.ref} icon="close" title={item.path} onClick={() => toggle(item)}>
                  {i + 1 + ' · ' + (item.symbol || range(item))}
                </Hit>
              ))}
              <Hit onClick={() => setSelected([])}>全部清除</Hit>
            </div>
          )}
          {related.length > 0 && (
            <div className="kb-basket">
              <b>已核对的关联</b>
              {related.map((p) => (
                <Hit
                  key={p.page}
                  icon="book"
                  onClick={() => show({ tab: 'wiki', id: p.page })}
                  title={p.reason}
                >
                  {p.title} · v{p.version}
                </Hit>
              ))}
            </div>
          )}
          <div className="kb-grid kb-retrieval">
            <div className="kb-card kb-list">
              <div className="kb-row">
                <b>
                  {loading
                    ? '正在查找…'
                    : hits.length
                      ? '第 ' + (offset + 1) + '–' + (offset + Math.min(hits.length, 20)) + ' 项'
                      : '查找结果'}
                </b>
                <div className="kb-actions">
                  <IB icon="left" label="上一页" disabled={!offset || loading} onClick={() => goPage(-1)} />
                  <IB
                    icon="right"
                    label="下一页"
                    disabled={hits.length <= 20 || loading}
                    onClick={() => goPage(1)}
                  />
                </div>
              </div>
              {!loading && !hits.length && (
                <Empty title="未找到匹配原文" text="请缩短关键词，或检查来源和版本。" icon="search" />
              )}
              <div className="kb-results box-scroll">
                {hits.slice(0, 20).map((item, i) => {
                  const checked = selected.some((v) => v.ref === item.ref)
                  return (
                    <div key={item.ref} className="kb-result" data-active={item.ref === hit?.ref}>
                      <input
                        type="checkbox"
                        aria-label={'选取 ' + item.path + ' ' + range(item)}
                        checked={checked}
                        onChange={() => toggle(item)}
                        disabled={!item.current || (!checked && selected.length >= 8)}
                      />
                      <Hit onClick={() => setIndex(i)}>
                        <b>{item.symbol || item.path.split('/').at(-1)}</b>
                        <small>
                          {item.branch ? item.branch + ' · ' : ''}
                          {item.path.split('/').at(-1)} · {range(item)}
                        </small>
                        <span>{item.body.trim().slice(0, 120)}</span>
                      </Hit>
                    </div>
                  )
                })}
              </div>
            </div>
            <section className="kb-card kb-stack kb-reader">
              <div className="kb-row">
                <h3>原始依据</h3>
                {hit && (
                  <Chip color={hit.current ? 'green' : 'amber'}>{hit.current ? '当前可用' : '历史版本'}</Chip>
                )}
              </div>
              {hit ? (
                <>
                  {!hit.current && <Banner tone="warn">当前引用只能追溯。请切回最新版本选择依据。</Banner>}
                  <Quote hit={hit} />
                  <small>
                    {new Date(hit.collected).toLocaleString()} 收录 · SHA-256 {hit.digest.slice(0, 14)}
                  </small>
                </>
              ) : (
                <small>选择左侧记录查看全文定位。</small>
              )}
              <div className="kb-actions">
                <Button icon="msg" disabled={disabled} onClick={() => confirmUse({ hits: parts })}>
                  仅本轮引用
                </Button>
                <Button
                  icon="new"
                  disabled={disabled}
                  onClick={() => show({ tab: 'wiki', role: 'edit', edit: { article: original, parts } })}
                >
                  {original ? '手动修订' : '手动写词条'}
                </Button>
                <Button
                  className="primary"
                  icon="spark"
                  disabled={disabled || parts.some((p) => p.kind === 'note')}
                  onClick={() => make(parts, original)}
                >
                  {original ? '生成修订' : '整理为 Wiki'}
                </Button>
              </div>
              {!!parts.length && (
                <small>
                  操作范围 ·{' '}
                  {selected.length ? '已勾选的 ' + parts.length + ' 段原文' : '当前打开的 1 段原文'}
                  。整理前可核对目标模型与内容。
                </small>
              )}
              {hit?.kind === 'note' && <Banner>模型回复可作笔记，重新整理或建立事实需要原始资料。</Banner>}
              {row && (
                <Hit
                  className="kb-inline"
                  onClick={() => run('读取版本', async () => setVersions(await call('versions', { source })))}
                >
                  <Icon name="clock" />
                  {row.versions} 个版本 · {titleOf(row)}
                </Hit>
              )}
            </section>
          </div>
        </>
      )}
    </>
  )
}

export function GraphPanel() {
  const { data, call, show, inspect } = useKb()
  const [graph, setGraph] = useState<DomainGraph>()
  const [purpose, setPurpose] = useState('')
  const [asOf, setAsOf] = useState('')
  const [knownAt, setKnownAt] = useState('')
  const [tab, setTab] = useState<'objects' | 'types'>('objects')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setError('')
    void call('graph', { purpose, asOf: iso(asOf), knownAt: iso(knownAt) })
      .then((value) => {
        if (live) setGraph(value)
      })
      .catch((e) => {
        if (live) {
          setError(errorText(e))
          setGraph(undefined)
        }
      })
    return () => {
      live = false
    }
  }, [call, asOf, knownAt, purpose])
  const purposes = [...new Set(data.pages.map((p) => p.content.purpose).filter(Boolean))]
  const groups = new Map<string, DomainGraph['facts']>()
  for (const a of graph?.facts ?? []) {
    const id = JSON.stringify([a.fact.source, a.fact.type, a.fact.key, a.purpose])
    groups.set(id, [...(groups.get(id) ?? []), a])
  }
  const current = groups.get(key) ?? groups.values().next().value ?? []
  const item = current[0]
  return (
    <>
      <Title
        subtitle="从已核对的词条提取对象、属性和关联。同名对象按来源区分。"
        actions={
          <Button icon="book" onClick={() => show({ tab: 'wiki' })}>
            维护词条
          </Button>
        }
      >
        业务本体
      </Title>
      <div className="kb-card kb-filters">
        <Field label="工作用途">
          <Select
            label="工作用途"
            value={purpose}
            items={[['', '全部用途'], ...purposes.map((p) => [p, p] as const)]}
            change={setPurpose}
          />
        </Field>
        <Field label="业务发生时间">
          <input
            aria-label="业务发生时间"
            type="datetime-local"
            value={asOf}
            onChange={(e) => setAsOf(e.target.value)}
          />
        </Field>
        <Field label="当时已知的版本">
          <input
            aria-label="当时已知的版本"
            type="datetime-local"
            value={knownAt}
            onChange={(e) => setKnownAt(e.target.value)}
          />
        </Field>
        <Button
          onClick={() => {
            setAsOf('')
            setKnownAt('')
            setPurpose('')
          }}
        >
          现在
        </Button>
      </div>
      <div className="kb-inline-tabs">
        <Hit aria-pressed={tab === 'objects'} onClick={() => setTab('objects')}>
          实际对象 · {groups.size}
        </Hit>
        <Hit aria-pressed={tab === 'types'} onClick={() => setTab('types')}>
          类型定义 · {graph?.types.length ?? 0}
        </Hit>
      </div>
      {error && <Banner tone="warn">{error}</Banner>}
      {!graph?.facts.length ? (
        <div className="kb-card">
          <Empty
            icon="hub"
            title="此范围没有已确认的对象"
            text="在 Wiki 草稿里添加对象及其原文依据，核对后就能从这里查看。"
            action={
              <Button className="tonal" onClick={() => show({ tab: 'search' })}>
                从资料开始
              </Button>
            }
          />
        </div>
      ) : tab === 'types' ? (
        <div className="kb-grid even">
          {graph.types.map((t) => (
            <section key={t.name} className="kb-card kb-stack">
              <div className="kb-row">
                <h3>{t.name}</h3>
                <Chip>{t.instances} 个对象</Chip>
              </div>
              <div className="kb-actions">
                {t.fields.map((f) => (
                  <Chip key={f}>{f}</Chip>
                ))}
              </div>
              <small>每个来源内按稳定编号识别，同一用途和时间只允许一个属性值。</small>
            </section>
          ))}
        </div>
      ) : (
        <div className="kb-grid kb-retrieval">
          <div className="kb-card kb-list">
            {Array.from(groups).map(([id, rows]) => (
              <Hit
                className="kb-item"
                aria-pressed={rows === current}
                key={id}
                icon="cube"
                onClick={() => setKey(id)}
              >
                <div>
                  <b>{rows[0].fact.key}</b>
                  <small>
                    {rows[0].fact.type} · {rows[0].purpose || rows[0].title}
                  </small>
                </div>
                <Chip>{rows.length}</Chip>
              </Hit>
            ))}
          </div>
          {item && (
            <div className="kb-card kb-stack">
              <div className="kb-orbit-map">
                <div>
                  <AgentArt size={65} />
                  <h2>{item.fact.key}</h2>
                  <small>{item.fact.type}</small>
                </div>
                <div>
                  {current.map((a, i) => (
                    <Hit key={i} onClick={() => inspect(a.fact.ref)}>
                      <b>{a.fact.field}</b>
                      <span>{a.fact.value}</span>
                      <Icon name="right" />
                    </Hit>
                  ))}
                </div>
              </div>
              <h3>事实与出处</h3>
              {current.map((a, i) => (
                <div className="kb-item" key={i}>
                  <div>
                    <b>
                      {a.fact.field} · {a.fact.value}
                    </b>
                    {a.fact.targetKey && (
                      <small>
                        关联 {a.fact.targetType} · {a.fact.targetKey}
                      </small>
                    )}
                    <small>
                      {a.title} · v{a.version} · {stamp(a.recorded)} 核对
                    </small>
                    {(a.fact.from || a.fact.until) && (
                      <small>
                        适用于 {a.fact.from ? new Date(a.fact.from).toLocaleString() : '不限'} 至{' '}
                        {a.fact.until ? new Date(a.fact.until).toLocaleString() : '不限'}
                      </small>
                    )}
                  </div>
                  <Button icon="link" onClick={() => inspect(a.fact.ref)}>
                    原文
                  </Button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </>
  )
}

export function AccessPanel() {
  const { data, call, show, run, busy, reload, model, confirmUse } = useKb()
  const { session, chatKey, sessionTitle, roster, modelName, toast, go } = useDesk()
  const people = roster.people.filter((e) => e.active)
  const activeTask = session ?? chatKey
  const pages = data.pages.filter((p) => !p.stale && !!p.content.purpose)
  const [page, setPage] = useState(pages[0]?.page ?? '')
  const [employee, setEmployee] = useState('')
  const [summary, setSummary] = useState('')
  const [until, setUntil] = useState(() => localDate(Date.now() + 86400000))
  const [confirm, setConfirm] = useState(false)
  const article: WikiPage | undefined = pages.find((p) => p.page === page)
  const person = people.find((e) => e.id === employee)
  const name = session ? sessionTitle(session) : '当前新会话'
  const share = () => {
    if (!article || !person) return
    run('正在授予本版摘要', async () => {
      await call('share', {
        page,
        version: article.version,
        employee,
        task: activeTask,
        model,
        summary,
        expires: iso(until),
      })
      await reload()
      setSummary('')
      setConfirm(false)
      toast('已授权，仅此会话和模型可用')
    })
  }
  return (
    <>
      <Title
        subtitle="只分享核对过的摘要。本版依据变化、名册修改、授权到期或撤权后停止使用。"
        actions={
          <Button icon="users" onClick={() => go('employees')}>
            我的员工
          </Button>
        }
      >
        员工授权
      </Title>
      <div className="kb-grid even">
        <section className="kb-card kb-stack">
          <h3>新授权</h3>
          {!people.length ? (
            <Empty
              icon="users"
              title="没有可授权的员工"
              text="仅已创建且启用的本地员工可以使用知识摘要。"
              action={
                <Button className="tonal" onClick={() => go('employees')}>
                  查看我的员工
                </Button>
              }
            />
          ) : !pages.length ? (
            <Empty
              icon="book"
              title="还没有指定用途的有效词条"
              text="核对词条时写清工作用途，再将必要的内容授权给员工。"
              action={<Button onClick={() => show({ tab: 'wiki' })}>前往 Wiki</Button>}
            />
          ) : (
            <>
              <Field label="已发布词条">
                <Select
                  label="授权词条"
                  value={page}
                  items={pages.map((p) => [p.page, p.content.title + ' · v' + p.version])}
                  change={(id) => {
                    setPage(id)
                    setSummary('')
                  }}
                />
              </Field>
              {article && (
                <details className="kb-details">
                  <summary>查看已确认的正文 · {article.content.purpose}</summary>
                  <pre>{article.content.body}</pre>
                </details>
              )}
              <Field label="指定员工">
                <Select
                  label="指定员工"
                  items={[['', '选择员工', true], ...people.map((e) => [e.id, e.name] as const)]}
                  value={employee}
                  change={setEmployee}
                  describe={(id) => ({ icon: 'person', note: people.find((e) => e.id === id)?.duty })}
                />
              </Field>
              <Field label="工作范围">
                <div className="kb-item">
                  <Icon name="msg" />
                  <div>
                    <b>{name}</b>
                    <small>{article?.content.purpose} · 仅此会话</small>
                  </div>
                </div>
              </Field>
              <Field label="允许使用的模型">
                <ModelChoice />
              </Field>
              <Field label="到期时间（最长 31 天）">
                <input
                  aria-label="授权到期时间"
                  type="datetime-local"
                  value={until}
                  onChange={(e) => setUntil(e.target.value)}
                />
              </Field>
              <Field label="可分享的摘要" hint="不要包含账号、密钥、客户隐私或无关业务数据。">
                <textarea
                  aria-label="授权摘要"
                  value={summary}
                  rows={4}
                  maxLength={1200}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="仅写这项工作需要的判断和限制…"
                />
              </Field>
              <Button
                className="primary"
                icon="shield"
                disabled={!person || !article || !until || !summary.trim() || !model || !!busy}
                onClick={() => setConfirm(true)}
              >
                核对授权
              </Button>
            </>
          )}
        </section>
        <section className="kb-card kb-stack">
          <h3>授权记录</h3>
          {!data.grants.length && (
            <Empty
              icon="shield"
              title="尚未分享"
              text="已发布的知识默认仅本人可查。授权不会启动任务，员工也不会自动获得整库访问权。"
            />
          )}
          {data.grants.map((item) => (
            <div key={item.id} className="kb-stack kb-grant">
              <div className="kb-row">
                <b>{people.find((p) => p.id === item.employee)?.name ?? '已停用员工'}</b>
                <Chip color={item.active ? 'green' : 'amber'}>{item.active ? '可用' : '已失效'}</Chip>
              </div>
              <small>
                {data.pages.find((p) => p.page === item.page)?.content.title} · v{item.version} ·{' '}
                {item.purpose}
                <br />
                {modelName(item.model)} · {new Date(item.expires).toLocaleString()} 到期
              </small>
              {item.active && (
                <>
                  <blockquote>{item.summary}</blockquote>
                  <div className="kb-actions">
                    {activeTask === item.task && model === item.model ? (
                      <Button className="tonal" icon="msg" onClick={() => confirmUse({ grant: item })}>
                        带到本轮任务
                      </Button>
                    ) : (
                      <small>请切回获授权的会话和模型</small>
                    )}
                    <Button
                      icon="lock"
                      onClick={() =>
                        run('正在撤权', async () => {
                          await call('revoke', { grant: item.id })
                          await reload()
                          toast('已撤销摘要访问')
                        })
                      }
                    >
                      收回
                    </Button>
                  </div>
                </>
              )}
            </div>
          ))}
        </section>
      </div>
      {confirm && article && person && (
        <Modal
          className="kb-modal"
          title="确认分享摘要"
          icon="shield"
          close={() => setConfirm(false)}
          footer={
            <>
              <Button onClick={() => setConfirm(false)}>取消</Button>
              <Button className="primary" disabled={!!busy} onClick={share}>
                仅授权本版
              </Button>
            </>
          }
        >
          <div className="kb-stack">
            <b>
              {person.name} · {article.content.purpose} · v{article.version}
            </b>
            <small>
              {name} · {modelName(model)} · {new Date(until).toLocaleString()} 到期
            </small>
            <blockquote>{summary}</blockquote>
            <Banner>
              本次只授予摘要读取权，不包括原始资料、其他会话或任何外部写入。已发送的内容无法追回。
            </Banner>
          </div>
        </Modal>
      )}
    </>
  )
}
