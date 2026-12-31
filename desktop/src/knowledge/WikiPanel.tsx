import { useEffect, useState } from 'react'
import { comparisonView, impactPageSize, type ImpactFilter } from '../../../sdk/shared/knowledge-comparison'
import { Button, Hit, Icon, IB, Select, Modal, errorText } from '../ui'
import { useDesk } from '../controller'
import { FormattedAnswer } from '../Answer'
import {
  Banner,
  Chip,
  Empty,
  Field,
  Title,
  iso,
  localDate,
  range,
  stamp,
  titleOf,
  useKb,
  type EditTarget,
} from './common'
import type {
  Citation,
  Condition,
  Evidence,
  Fact,
  KnowledgeDecision,
  KnowledgeReview,
  Rule,
  WikiContent,
  WikiPage,
} from '../../../sdk/shared/knowledge'

function SourceNotes({ content }: { content: WikiContent }) {
  const { inspect } = useKb()
  return (
    <div className="kb-stack">
      <h3>引用依据</h3>
      {content.citations.map((cite, i) => (
        <Hit key={i} className="kb-citation" onClick={() => inspect(cite.ref)}>
          <span>{i + 1}</span>
          <blockquote>{cite.quote}</blockquote>
          <Icon name="right" />
        </Hit>
      ))}
    </div>
  )
}

function Underlying({ content }: { content: WikiContent }) {
  const { inspect, data, show } = useKb()
  return (
    <>
      {content.facts.length > 0 && (
        <div className="kb-stack">
          <h3>对象与属性</h3>
          {content.facts.map((f, i) => (
            <Hit key={i} className="kb-item" icon="cube" onClick={() => inspect(f.ref)}>
              <div>
                <b>
                  {f.key} · {f.field}
                </b>
                <small>
                  {f.type}
                  {f.targetKey ? ' → ' + f.targetKey : ''}
                </small>
              </div>
              <span>{f.value}</span>
            </Hit>
          ))}
        </div>
      )}
      {content.rule && (
        <div className="kb-stack">
          <h3>
            {content.purpose} · {content.rule.metric}
          </h3>
          <div className="kb-decision">
            {content.rule.conditions.map((c, i) => (
              <Chip key={i}>
                {c.field} {operators[c.op]} {c.value}
              </Chip>
            ))}
            <p>
              满足全部条件 → {content.rule.yes}
              {content.rule.minutes ? ' · 加 ' + content.rule.minutes + ' 自然分钟' : ''}
            </p>
            <small>条件不满足 → {content.rule.no || '待核实'} · 缺少必要字段时保留待核实</small>
            {content.rule.event && (
              <small>
                {content.rule.event} · {content.rule.from || '不限'} 至 {content.rule.until || '不限'}
              </small>
            )}
          </div>
        </div>
      )}
      {content.checks.length > 0 && (
        <div className="kb-stack">
          <h3>保留的核对案例 · {content.checks.length}</h3>
          {content.checks.map((c, i) => (
            <Hit key={i} className="kb-item" icon="shield" onClick={() => inspect(c.ref)}>
              <div>
                <b>{c.expected}</b>
                <small>
                  {Object.entries(c.fields)
                    .map(([k, v]) => k + ' = ' + v)
                    .join(' · ') || '字段缺失'}
                </small>
              </div>
              <Icon name="right" />
            </Hit>
          ))}
        </div>
      )}
      {Object.keys(content.links).length > 0 && (
        <>
          <h3>关联词条</h3>
          {Object.entries(content.links).map(([page, v]) => (
            <Hit key={page} className="kb-item" icon="link" onClick={() => show({ tab: 'wiki', id: page })}>
              {data.pages.find((p) => p.page === page)?.content.title} · v{v}
            </Hit>
          ))}
        </>
      )}
    </>
  )
}

export function WikiPanel() {
  const { data, screen, show } = useKb()
  const [term, setTerm] = useState('')
  const pages = data.pages.filter((p) =>
    (p.content.title + p.content.body + p.content.purpose).toLowerCase().includes(term.toLowerCase()),
  )
  const page = pages.find((p) => p.page === screen.id) ?? pages[0]
  if (screen.role === 'edit' && screen.edit)
    return <Editor key={screen.edit.article?.page ?? screen.edit.draft?.id ?? 'new'} target={screen.edit} />
  return (
    <>
      <Title
        subtitle="已核对的表述、对象和判断。点击引用可回到当时的原文。"
        actions={
          <Button icon="new" className="primary" onClick={() => show({ tab: 'search' })}>
            从原文新建
          </Button>
        }
      >
        Wiki 词条
      </Title>
      {!data.pages.length ? (
        <div className="kb-card">
          <Empty
            title="尚未发布词条"
            text="在「查资料」选择一段原文，可以手动编辑，也能让当前模型先写一份草稿。"
            action={
              data.drafts.length ? (
                <Button onClick={() => show({ tab: 'review' })}>查看草稿 · {data.drafts.length}</Button>
              ) : (
                <Button onClick={() => show({ tab: 'search' })}>查资料</Button>
              )
            }
          />
        </div>
      ) : (
        <div className="kb-grid kb-retrieval">
          <aside className="kb-card kb-list">
            <div className="kb-find">
              <Icon name="search" />
              <input
                aria-label="筛选词条"
                placeholder="按标题、正文或用途查找"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
              />
            </div>
            {pages.map((p) => (
              <Hit
                key={p.page}
                className="kb-item"
                icon={p.stale ? 'triangle' : 'book'}
                aria-pressed={p === page}
                onClick={() => show({ tab: 'wiki', id: p.page })}
              >
                <div>
                  <b>{p.content.title}</b>
                  <small>
                    {p.content.purpose || '词条'} · v{p.version} · {stamp(p.at)}
                  </small>
                </div>
                {p.stale && <Chip color="amber">待核对</Chip>}
              </Hit>
            ))}
          </aside>
          {page ? (
            <Article key={page.page + ':' + data.library.revision} page={page} />
          ) : (
            <div className="kb-card">
              <Empty title="未找到词条" text="试试更短的关键词。" />
            </div>
          )}
        </div>
      )}
    </>
  )
}

function Article({ page }: { page: WikiPage }) {
  const { data, show, call, run, confirmUse, reload, busy, inspect } = useKb()
  const { toast } = useDesk()
  const [history, setHistory] = useState<WikiPage[]>()
  const [back, setBack] = useState<WikiPage>()
  const [record, setRecord] = useState<{ ref: string; key: string }[]>([])
  const [filter, setFilter] = useState('')
  const filtered = record.filter((r) => r.key.toLocaleLowerCase().includes(filter.trim().toLocaleLowerCase()))
  const [choice, setChoice] = useState('')
  const [answer, setAnswer] = useState<KnowledgeDecision>()
  const c = page.content
  const backlinks = data.pages.filter((p) => p.content.links[page.page])
  async function copy() {
    const { markdown } = await call('export', { page: page.page })
    await navigator.clipboard.writeText(markdown)
    toast('已复制带引用和版本记录的 Markdown')
  }
  const rollback = (item: WikiPage) =>
    run('准备回退草稿', async () => {
      const draft = await call('rollback', { page: page.page, version: item.version })
      await reload()
      show({ tab: 'review', id: draft.id })
    })
  return (
    <section className="kb-card kb-stack kb-article">
      <div className="kb-row">
        <Chip icon="book">
          v{page.version} · {c.purpose || '已发布'}
        </Chip>
        <div className="kb-actions">
          <IB
            icon="copy"
            label="复制 Markdown"
            disabled={page.stale}
            onClick={() => run('生成 Markdown', copy)}
          />
          <Button
            icon="clock"
            onClick={() =>
              run('读取修订历史', async () => setHistory(await call('history', { page: page.page })))
            }
          >
            版本历史
          </Button>
        </div>
      </div>
      <h2>{c.title}</h2>
      {page.stale && <Banner tone="warn">依据已变化。当前词条暂停引用和分享，历史内容保留供核对。</Banner>}
      <FormattedAnswer text={c.body} />
      {c.notes && (
        <div className="kb-note">
          <b>
            <Icon name="lock" size={14} />
            人工备注
          </b>
          <p>{c.notes}</p>
        </div>
      )}
      <div className="kb-actions">
        <Button
          icon="msg"
          className="primary"
          disabled={page.stale}
          onClick={() => confirmUse({ article: page })}
        >
          仅本轮引用
        </Button>
        <Button
          icon="new"
          disabled={page.stale}
          onClick={() => show({ tab: 'wiki', role: 'edit', edit: { article: page } })}
        >
          修订
        </Button>
        <Button
          icon="refresh"
          className={page.stale ? 'tonal' : ''}
          onClick={() => show({ tab: 'search', edit: { article: page } })}
        >
          重新选择依据
        </Button>
      </div>
      <hr />
      <SourceNotes content={c} />
      <Underlying content={c} />
      {c.rule && !page.stale && (
        <div className="kb-stack">
          <h3>核对已收录记录</h3>
          {!record.length ? (
            <Button
              icon="table"
              onClick={() =>
                run('读取可用记录', async () => {
                  const result = await call('records', { source: c.rule!.source })
                  setRecord(result)
                  setChoice(result[0]?.ref ?? '')
                  if (!result.length) toast('该来源没有可判断的当前记录')
                })
              }
            >
              选择实际记录
            </Button>
          ) : (
            <>
              {record.length > 12 && (
                <input
                  type="search"
                  placeholder="按主键筛选记录"
                  aria-label="筛选记录主键"
                  value={filter}
                  onChange={(e) => {
                    const value = e.target.value
                    setFilter(value)
                    setChoice(
                      record.find((row) =>
                        row.key.toLocaleLowerCase().includes(value.trim().toLocaleLowerCase()),
                      )?.ref ?? '',
                    )
                    setAnswer(undefined)
                  }}
                />
              )}
              {!filtered.length ? (
                <small>没有符合条件的记录</small>
              ) : (
                <Select
                  label="选择实际记录"
                  items={filtered.map((r) => [r.ref, r.key])}
                  value={choice}
                  change={(id) => {
                    setChoice(id)
                    setAnswer(undefined)
                  }}
                />
              )}
              {choice && (
                <Hit icon="link" onClick={() => inspect(choice)}>
                  查看记录原文
                </Hit>
              )}
              <Button
                icon="check"
                disabled={!!busy || !choice}
                onClick={() =>
                  run('正在核对', async () => {
                    const result = await call('decide', { page: page.page, purpose: c.purpose, ref: choice })
                    setAnswer(result)
                  })
                }
              >
                按适用规则判断
              </Button>
              {answer && answer.ref === choice && (
                <div className="kb-stack kb-evaluation">
                  <Banner tone={answer.result.value ? '' : 'warn'}>
                    <b>{answer.result.value || '待核实'}</b> · {answer.result.reason} · {answer.purpose}
                  </Banner>
                  <small>
                    {answer.version === answer.activeVersion
                      ? '适用规则 v' + answer.version
                      : '该记录早于新版生效时间，按 v' +
                        answer.version +
                        ' 判断。当前发布版为 v' +
                        answer.activeVersion +
                        '。'}
                  </small>
                  {answer.basis.map((item, i) => (
                    <Hit className="kb-citation" icon="link" key={i} onClick={() => inspect(item.ref)}>
                      <span>
                        规则依据 {i + 1} · {item.quote}
                      </span>
                    </Hit>
                  ))}
                  {answer.context ? (
                    <Button
                      className="tonal"
                      icon="chat"
                      disabled={!!busy}
                      onClick={() => confirmUse({ decision: answer })}
                    >
                      带判断回会话
                    </Button>
                  ) : (
                    <small>依据超出单轮限制，仅在本机查看。</small>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {backlinks.length > 0 && (
        <>
          <h3>被以下词条引用</h3>
          {backlinks.map((p) => (
            <Hit icon="link" key={p.page} onClick={() => show({ tab: 'wiki', id: p.page })}>
              {p.content.title}
            </Hit>
          ))}
        </>
      )}
      {history && (
        <Modal
          side="right"
          className="kb-modal"
          icon="clock"
          title="版本历史"
          close={() => setHistory(undefined)}
        >
          <div className="kb-stack">
            {history.map((h) => (
              <div className="kb-stack kb-revision" key={h.version}>
                <div className="kb-row">
                  <b>
                    v{h.version} · {stamp(h.at)}
                  </b>
                  {h.version < page.version && !h.stale ? (
                    <Button onClick={() => setBack(h)}>准备回退</Button>
                  ) : (
                    <Chip>{h.stale ? '依据已更新' : '当前版本'}</Chip>
                  )}
                </div>
                <h3>{h.content.title}</h3>
                <p>{h.content.body}</p>
                <small>
                  {h.content.citations.length} 项依据 · {h.content.checks.length} 个核对案例
                </small>
                {h.content.restored > 0 && <small>从 v{h.content.restored} 回退</small>}
                {back === h && (
                  <>
                    <Banner>将创建新草稿，保留当前人工备注。通过核对后将停用旧的员工授权。</Banner>
                    <Button disabled={!!busy} className="primary" onClick={() => rollback(h)}>
                      生成回退草稿
                    </Button>
                  </>
                )}
              </div>
            ))}
          </div>
        </Modal>
      )}
    </section>
  )
}

const operators: Record<Condition['op'], string> = {
  is: '等于',
  isNot: '不等于',
  present: '存在',
  absent: '缺失',
  since: '不早于',
  before: '早于',
}
const fieldOf = (h: Evidence) =>
  h.body
    .trim()
    .split(/\r?\n/)
    .find((l) => l.trim())
    ?.trim()
    .slice(0, 360) ?? ''
const basis = (h: Evidence) => ({ ref: h.ref, quote: fieldOf(h) })
function Editor({ target }: { target: EditTarget }) {
  const { show, call, inspect, reload, run, busy, data } = useKb()
  const { article, draft, parts } = target
  const source = article ?? draft
  const content = source?.content
  const [title, setTitle] = useState(
    content?.title ?? target.agreement?.trim().split('\n')[0]?.slice(0, 48) ?? parts?.[0]?.symbol ?? '',
  )
  const [body, setBody] = useState(content?.body ?? target.agreement ?? '')
  const [purpose, setPurpose] = useState(content?.purpose ?? '')
  const [notes, setNotes] = useState(content?.notes ?? '')
  const [unlock, setUnlock] = useState(!content?.notes)
  const [citations, setCitations] = useState<Citation[]>(parts?.map(basis) ?? content?.citations ?? [])
  const [facts, setFacts] = useState<Fact[]>(content?.facts ?? [])
  const unmapped = facts.some((f) => !citations.some((c) => c.ref === f.ref))
  const [rule, setRule] = useState<Rule | null>(content?.rule ?? null)
  const [links, setLinks] = useState(Object.keys(content?.links ?? {}))
  const [caseRevision, setCaseRevision] = useState('')
  const related = data.pages.filter((p) => p.page !== source?.page && !p.stale)
  const cancel = () => show(draft ? { tab: 'review', id: draft.id } : { tab: 'wiki', id: article?.page })
  function save() {
    run('校验原文和适用范围', async () => {
      const result = await call('draft', {
        replace: draft?.id,
        page: article?.page,
        content: { title, body, notes, purpose, citations, facts, rule, links, caseRevision },
      })
      await reload()
      show({ tab: 'review', id: result.id })
    })
  }
  return (
    <>
      <Title
        subtitle="先保存候选内容，再查看影响和核对结果。原始资料不会被改写。"
        actions={
          <>
            <Button onClick={cancel}>取消</Button>
            <Button
              className="primary"
              icon="check"
              onClick={save}
              disabled={
                !title.trim() ||
                !body.trim() ||
                !citations.length ||
                !!busy ||
                unmapped ||
                (!!target.agreement && !purpose.trim())
              }
            >
              保存并核对
            </Button>
          </>
        }
      >
        {source ? '编辑修订' : target.agreement ? '起草工作约定' : '新建 Wiki 词条'}
      </Title>
      {target.agreement && (
        <Banner>
          已将你选中的消息填入正文。请注明工作用途，发布后可在该用途下引用。不会自动分享给员工。
        </Banner>
      )}
      <div className="kb-grid even">
        <section className="kb-card kb-stack">
          <Field label="标题">
            <input
              aria-label="词条标题"
              value={title}
              maxLength={120}
              onChange={(e) => setTitle(e.target.value)}
            />
          </Field>
          <Field label="工作用途" hint="用于规则判断或员工授权时必填。">
            <input
              aria-label="工作用途"
              placeholder="这条知识适用于什么工作？"
              value={purpose}
              maxLength={100}
              onChange={(e) => setPurpose(e.target.value)}
            />
          </Field>
          <Field label="正文 · Markdown">
            <textarea
              rows={9}
              aria-label="Wiki 正文"
              value={body}
              maxLength={24000}
              onChange={(e) => setBody(e.target.value)}
            />
          </Field>
          <div className="kb-row">
            <h3>人工备注</h3>
            {!unlock && (
              <Hit icon="lock" onClick={() => setUnlock(true)}>
                解锁编辑
              </Hit>
            )}
          </div>
          <textarea
            rows={3}
            aria-label="人工备注"
            readOnly={!unlock}
            value={notes}
            placeholder="模型整理时保留，不随正文覆盖"
            onChange={(e) => setNotes(e.target.value)}
          />
          {related.length > 0 && (
            <details className="kb-details">
              <summary>关联其他词条 · {links.length}</summary>
              {related.map((p) => (
                <label className="kb-tick" key={p.page}>
                  <input
                    type="checkbox"
                    checked={links.includes(p.page)}
                    onChange={(e) =>
                      setLinks(e.target.checked ? [...links, p.page] : links.filter((id) => id !== p.page))
                    }
                  />
                  {p.content.title} · v{p.version}
                </label>
              ))}
            </details>
          )}
        </section>
        <section className="kb-card kb-stack">
          <h3>引用原文 · {citations.length}</h3>
          {citations.map((c, i) => (
            <div key={i} className="kb-stack kb-edit-cite">
              <div className="kb-row">
                <Hit icon="link" onClick={() => inspect(c.ref)}>
                  原文 {i + 1}{' '}
                  {parts?.find((p) => p.ref === c.ref) && range(parts.find((p) => p.ref === c.ref)!)}
                </Hit>
                <IB
                  icon="close"
                  label="移除引用"
                  disabled={citations.length === 1}
                  onClick={() => setCitations(citations.filter((_, j) => j !== i))}
                />
              </div>
              <textarea
                rows={2}
                aria-label={'逐字引文 ' + (i + 1)}
                maxLength={1200}
                value={c.quote}
                onChange={(e) =>
                  setCitations(citations.map((v, j) => (i === j ? { ...v, quote: e.target.value } : v)))
                }
              />
            </div>
          ))}
          <small>引文必须是原文中的连续文字。可以点开原文，重新选取更准确的句子。</small>
          <hr />
          <div className="kb-row">
            <h3>业务对象与属性</h3>
            <Button
              icon="add"
              disabled={!citations.length}
              onClick={() =>
                setFacts([
                  ...facts,
                  {
                    ref: citations[0].ref,
                    type: '',
                    key: '',
                    field: '',
                    value: '',
                    targetType: '',
                    targetKey: '',
                    from: '',
                    until: '',
                  },
                ])
              }
            >
              添加属性
            </Button>
          </div>
          {parts && !!content?.facts.length && (
            <Banner tone="warn">依据已重选。请逐项核对属性和引用，移除不再成立的判断。</Banner>
          )}
          {unmapped && <Banner tone="warn">部分属性失去了原文，请为它们指定新依据或移除这些属性。</Banner>}
          {facts.map((f, i) => (
            <FactEditor
              key={i}
              fact={f}
              cites={citations}
              edit={(next) => setFacts(facts.map((f, j) => (i === j ? next : f)))}
              remove={() => setFacts(facts.filter((_, j) => j !== i))}
            />
          ))}
          <RuleEditor rule={rule} edit={setRule} />
          {content?.checks.length && parts ? (
            <Field
              label="修订既有案例（可选）"
              hint="留空保留全部案例。填写说明时，须指定新依据和生效日期，原案例仍保留在旧版。"
            >
              <textarea
                aria-label="案例修订说明"
                value={caseRevision}
                onChange={(e) => setCaseRevision(e.target.value)}
              />
            </Field>
          ) : null}
        </section>
      </div>
    </>
  )
}

function FactEditor({
  fact: f,
  cites,
  edit,
  remove,
}: {
  fact: Fact
  cites: Citation[]
  edit: (f: Fact) => void
  remove: () => void
}) {
  const options = cites.filter((c, i) => cites.findIndex((x) => x.ref === c.ref) === i)
  return (
    <div className="kb-stack kb-fact">
      <div className="kb-row">
        <Select
          label="属性依据"
          value={options.some((c) => c.ref === f.ref) ? f.ref : ''}
          items={[
            ['', '选择依据', true],
            ...options.map((c) => [c.ref, '原文 ' + (cites.indexOf(c) + 1)] as const),
          ]}
          change={(ref) => edit({ ...f, ref })}
        />
        <IB label="移除属性" icon="remove" onClick={remove} />
      </div>
      <div className="kb-pair">
        {(
          [
            ['type', '对象类型'],
            ['key', '稳定编号或名称'],
            ['field', '属性'],
            ['value', '已知值'],
          ] as const
        ).map(([k, label]) => (
          <Field key={k} label={label}>
            <input
              aria-label={label}
              maxLength={k === 'value' ? 500 : 120}
              value={f[k]}
              onChange={(e) => edit({ ...f, [k]: e.target.value })}
            />
          </Field>
        ))}
      </div>
      <details className="kb-details">
        <summary>对象关系与适用时间</summary>
        <div className="kb-pair">
          <Field label="关联类型">
            <input
              aria-label="关联类型"
              value={f.targetType}
              onChange={(e) => edit({ ...f, targetType: e.target.value })}
            />
          </Field>
          <Field label="关联对象">
            <input
              aria-label="关联对象"
              value={f.targetKey}
              onChange={(e) => edit({ ...f, targetKey: e.target.value })}
            />
          </Field>
          <Field label="生效时间">
            <input
              type="datetime-local"
              aria-label="属性生效时间"
              value={localDate(f.from)}
              onChange={(e) => edit({ ...f, from: iso(e.target.value) })}
            />
          </Field>
          <Field label="截止时间">
            <input
              type="datetime-local"
              aria-label="属性截止时间"
              value={localDate(f.until)}
              onChange={(e) => edit({ ...f, until: iso(e.target.value) })}
            />
          </Field>
        </div>
      </details>
    </div>
  )
}

function RuleEditor({ rule: r, edit }: { rule: Rule | null; edit: (rule: Rule | null) => void }) {
  const { data, call } = useKb()
  const sources = data.sources.filter(
    (s) => ['db', 'api', 'record'].includes(s.kind) && s.status !== 'revoked',
  )
  const [keys, setKeys] = useState<string[]>([])
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setKeys([])
    setError('')
    if (r?.source)
      void call('fields', { source: r.source })
        .then((rows) => {
          if (live) setKeys(rows)
        })
        .catch((e) => {
          if (live) setError(errorText(e))
        })
    return () => {
      live = false
    }
  }, [r?.source, call])
  function condition(): Condition {
    return { field: '', op: 'is', value: '' }
  }
  function update(i: number, next: Partial<Condition>) {
    if (r) edit({ ...r, conditions: r.conditions.map((c, j) => (i === j ? { ...c, ...next } : c)) })
  }
  const fields = [['', '选择字段', true] as const, ...keys.map((k) => [k, k] as const)]
  return (
    <>
      <hr />
      <div className="kb-row">
        <h3>工作规则</h3>
        {r ? (
          <Hit icon="close" onClick={() => edit(null)}>
            移除规则
          </Hit>
        ) : (
          <Button
            icon="add"
            disabled={!sources.length}
            onClick={() =>
              edit({
                source: sources[0].id,
                metric: '',
                conditions: [condition()],
                yes: '',
                no: '',
                event: '',
                from: '',
                until: '',
              })
            }
          >
            添加规则
          </Button>
        )}
      </div>
      {!sources.length && (
        <small>收录带主键的数据库、API 或业务记录后，可以按字段定义判断，并用实际记录核对。</small>
      )}
      {error && <Banner tone="warn">{error}</Banner>}
      {r && (
        <>
          <Field label="业务记录来源">
            <Select
              label="业务记录来源"
              value={r.source}
              items={sources.map((s) => [s.id, titleOf(s)])}
              change={(source) =>
                edit({
                  ...r,
                  source,
                  conditions: [condition()],
                  event: '',
                  from: '',
                  until: '',
                  minutes: null,
                })
              }
            />
          </Field>
          <Field label="要判断什么">
            <input
              aria-label="判断指标"
              value={r.metric}
              onChange={(e) => edit({ ...r, metric: e.target.value })}
            />
          </Field>
          <div className="kb-row">
            <b>同时满足以下条件</b>
            <Hit
              icon="add"
              disabled={r.conditions.length >= 5}
              onClick={() => edit({ ...r, conditions: [...r.conditions, condition()] })}
            >
              新增条件
            </Hit>
          </div>
          {r.conditions.map((c, i) => (
            <div key={i} className="kb-condition">
              <Select
                label={'判断字段 ' + (i + 1)}
                value={c.field}
                items={fields}
                change={(field) => update(i, { field })}
              />
              <Select
                label={'条件 ' + (i + 1)}
                value={c.op}
                items={Object.entries(operators) as [Condition['op'], string][]}
                change={(op) => update(i, { op, value: '' })}
              />
              {!['absent', 'present'].includes(c.op) &&
                (['before', 'since'].includes(c.op) ? (
                  <input
                    aria-label={'判断时间 ' + (i + 1)}
                    type="datetime-local"
                    value={localDate(c.value)}
                    onChange={(e) => update(i, { value: iso(e.target.value) })}
                  />
                ) : (
                  <input
                    aria-label={'判断值 ' + (i + 1)}
                    placeholder="字段值"
                    value={c.value}
                    onChange={(e) => update(i, { value: e.target.value })}
                  />
                ))}
              <IB
                icon="close"
                label="移除条件"
                disabled={r.conditions.length < 2}
                onClick={() => edit({ ...r, conditions: r.conditions.filter((_, j) => i !== j) })}
              />
            </div>
          ))}
          <div className="kb-pair">
            <Field label="全部满足">
              <input
                aria-label="条件满足结果"
                value={r.yes}
                onChange={(e) => edit({ ...r, yes: e.target.value })}
              />
            </Field>
            <Field label="不满足">
              <input
                aria-label="不满足结果"
                placeholder="留空则待核实"
                value={r.no}
                onChange={(e) => edit({ ...r, no: e.target.value })}
              />
            </Field>
          </div>
          <details className="kb-details" open={!!r.event || undefined}>
            <summary>时间范围与时限计算</summary>
            <Field label="业务时间字段">
              <Select
                label="业务时间字段"
                value={r.event}
                items={[['', '不限时间'], ...keys.map((k) => [k, k] as const)]}
                change={(event) => edit({ ...r, event, from: '', until: '', minutes: null })}
              />
            </Field>
            {!!r.event && (
              <>
                <Field label="生效时间（含）">
                  <input
                    type="datetime-local"
                    value={localDate(r.from)}
                    onChange={(e) => edit({ ...r, from: iso(e.target.value) })}
                  />
                </Field>
                <Field label="截止时间（不含）">
                  <input
                    type="datetime-local"
                    value={localDate(r.until)}
                    onChange={(e) => edit({ ...r, until: iso(e.target.value) })}
                  />
                </Field>
                <Field label="满足条件时增加的自然分钟（可选）">
                  <input
                    type="number"
                    min={1}
                    max={525600}
                    value={r.minutes ?? ''}
                    onChange={(e) => edit({ ...r, minutes: e.target.value ? Number(e.target.value) : null })}
                  />
                </Field>
                <small>使用业务记录里的带时区时间。缺失时不会自动套用。</small>
              </>
            )}
          </details>
        </>
      )}
    </>
  )
}

export function ReviewPanel() {
  const { data, screen, show } = useKb()
  const draft = data.drafts.find((d) => d.id === screen.id) ?? data.drafts[0]
  const [group, setGroup] = useState(false)
  if (group && draft && data.drafts.length > 1)
    return <GroupReview first={draft.id} close={() => setGroup(false)} />
  return (
    <>
      <Title
        subtitle="新旧口径使用相同的记录核对。通过后才影响后续任务，历史消息保持不变。"
        actions={
          data.drafts.length > 1 && (
            <Button icon="book" onClick={() => setGroup(true)}>
              一起核对多篇
            </Button>
          )
        }
      >
        待核对 · {data.drafts.length}
      </Title>
      {!draft ? (
        <div className="kb-card">
          <Empty
            icon="done"
            title="暂时没有草稿"
            text="从原文整理知识后，你可以在这里核对、修订或退回。"
            action={<Button onClick={() => show({ tab: 'search' })}>查资料</Button>}
          />
        </div>
      ) : (
        <>
          {data.drafts.length > 1 && (
            <Select
              label="选择待核对的草稿"
              value={draft.id}
              items={data.drafts.map((d) => [d.id, d.content.title + ' · ' + stamp(d.at)])}
              change={(id) => show({ tab: 'review', id })}
            />
          )}
          <Review key={draft.id} id={draft.id} />
        </>
      )}
    </>
  )
}
function GroupReview({ first, close }: { first: string; close: () => void }) {
  const { call, show, run, data, busy, reload } = useKb()
  const { toast } = useDesk()
  const [ids, setIds] = useState([first])
  const [accepted, setAccepted] = useState<string[]>([])
  const [plan, setPlan] = useState<{ revision: number; reviews: KnowledgeReview[] }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let live = true
    setAccepted([])
    setPlan(undefined)
    setError('')
    if (ids.length > 1)
      void call('reviewset', { drafts: ids })
        .then((next) => {
          if (live) setPlan(next)
        })
        .catch((e) => {
          if (live) setError(errorText(e))
        })
    return () => {
      live = false
    }
  }, [call, ids])
  const disabled =
    !plan ||
    !!busy ||
    ids.length < 2 ||
    accepted.length !== ids.length ||
    !plan.reviews.every(
      (r) =>
        ids.includes(r.draft.id) && accepted.includes(r.draft.id) && !r.blockers.length && !r.draft.stale,
    )
  function publish() {
    if (disabled || !plan) return
    run('正在共同发布所选词条', async () => {
      const pages = await call('publishset', { drafts: ids, revision: plan.revision })
      await reload()
      show({ tab: 'wiki', id: pages[0].page })
      toast('已同时发布 ' + pages.length + ' 篇词条')
    })
  }
  return (
    <>
      <Title
        subtitle="每篇都需单独核对。发布后关联会指向本次的新版本，任何一篇不通过都不会写入。"
        actions={<Button onClick={close}>单篇核对</Button>}
      >
        一起发布 · {ids.length} / 6
      </Title>
      <section className="kb-card kb-stack">
        <h3>选择同一批修订</h3>
        {data.drafts.map((d) => (
          <label key={d.id} className="kb-tick">
            <input
              type="checkbox"
              checked={ids.includes(d.id)}
              disabled={!!busy || (!ids.includes(d.id) && ids.length >= 6)}
              onChange={(e) => {
                setPlan(undefined)
                setIds(e.target.checked ? [...ids, d.id] : ids.filter((id) => id !== d.id))
              }}
            />
            <b>{d.content.title}</b>
            <small>
              v{d.base + 1} · {d.content.purpose || '未限定用途'} · {stamp(d.at)}
            </small>
          </label>
        ))}
        {ids.length < 2 && <small>至少选择两份草稿。要新增核对案例，请先使用单篇核对。</small>}
      </section>
      {error && <Banner tone="warn">{error}</Banner>}
      {plan?.reviews.map((r) => {
        const c = r.draft.content
        const id = r.draft.id
        return (
          <section className="kb-card kb-stack" key={id}>
            <div className="kb-row">
              <h2>{c.title}</h2>
              <Chip>v{r.draft.base + 1}</Chip>
            </div>
            {r.blockers.map((b, i) => (
              <Banner tone="warn" key={i}>
                {b}
              </Banner>
            ))}
            {r.unverifiedCalls.length > 0 && (
              <Banner tone="warn">原文中未找到这些调用，请逐一核实。{r.unverifiedCalls.join('、')}</Banner>
            )}
            {(!!r.suspended || !!r.dependents.length) && (
              <Banner tone="warn">
                将暂停 {r.suspended} 份授权，另有 {r.dependents.length} 篇关联词条需要核对。
                {r.dependents.join('、')}
              </Banner>
            )}
            <div className={r.previous ? 'kb-compare' : 'kb-stack'}>
              {r.previous && (
                <div>
                  <Chip>v{r.previous.version}</Chip>
                  <FormattedAnswer text={r.previous.content.body} />
                </div>
              )}
              <div>
                <Chip color="green">候选</Chip>
                <FormattedAnswer text={c.body} />
              </div>
            </div>
            {c.notes && (
              <div className="kb-note">
                <b>人工备注</b>
                <p>{c.notes}</p>
              </div>
            )}
            {c.caseRevision && <Banner tone="warn">修订保留案例 · {c.caseRevision}</Banner>}
            <div className="kb-grid even">
              <SourceNotes content={c} />
              <div className="kb-stack">
                <Underlying content={c} />
              </div>
            </div>
            <ImpactList rows={r.comparison.results} />
            <label className="kb-tick">
              <input
                type="checkbox"
                checked={accepted.includes(id)}
                disabled={!!busy || !!r.blockers.length || r.draft.stale}
                onChange={(e) =>
                  setAccepted(e.target.checked ? [...accepted, id] : accepted.filter((key) => id !== key))
                }
              />
              已核对「{c.title}」的正文、依据和影响
            </label>
          </section>
        )
      })}
      <div className="kb-actions">
        <Button onClick={close}>取消</Button>
        <Button className="primary" icon="check" disabled={disabled} onClick={publish}>
          确认同时发布 {ids.length} 篇
        </Button>
      </div>
    </>
  )
}

function ImpactList({
  rows,
  keep,
  toggle,
  pending,
}: {
  rows: KnowledgeReview['comparison']['results']
  keep?: string[]
  toggle?: (ref: string, checked: boolean) => void
  pending?: boolean
}) {
  const { inspect } = useKb()
  const [filter, setFilter] = useState<ImpactFilter>('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const { visible, counts, current, pages } = comparisonView(rows, query, filter, page)
  const many = rows.length > impactPageSize
  if (!rows.length) return toggle ? <small>暂无可对照记录。</small> : null
  return (
    <>
      <div className="kb-row">
        <h3>用实际记录核对 · {rows.length}</h3>
        {!many && (
          <div className="kb-actions">
            <Chip>变化 {counts.changed}</Chip>
            <Chip>不变 {counts.same}</Chip>
            <Chip>待核实 {counts.unknown}</Chip>
          </div>
        )}
      </div>
      {many && (
        <div className="kb-row kb-compare-filter">
          <div className="kb-inline-tabs" role="group" aria-label="判断结果">
            {(['all', 'changed', 'same', 'unknown'] as const).map((k) => (
              <Hit
                key={k}
                aria-pressed={filter === k}
                onClick={() => {
                  setFilter(k)
                  setPage(1)
                }}
              >
                {{ all: '全部', changed: '变化', same: '不变', unknown: '待核实' }[k]} {counts[k]}
              </Hit>
            ))}
          </div>
          <input
            type="search"
            placeholder="按记录主键筛选"
            aria-label="按记录主键筛选"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value)
              setPage(1)
            }}
          />
        </div>
      )}
      {!visible.length && <small role="status">没有匹配的记录</small>}
      {visible.map((row) => (
        <div className="kb-impact" key={row.ref}>
          <Hit icon="link" onClick={() => inspect(row.ref)}>
            {row.key}
          </Hit>
          <span>{row.before.value || row.before.reason}</span>
          <Icon name="right" />
          <b>{row.after.value || row.after.reason}</b>
          {toggle && (
            <label className="kb-tick">
              <input
                type="checkbox"
                disabled={!row.after.value || pending}
                checked={keep?.includes(row.ref) ?? false}
                onChange={(e) => toggle(row.ref, e.target.checked)}
              />
              保留为核对案例
            </label>
          )}
        </div>
      ))}
      {many && (
        <div className="kb-row">
          <small>筛选只影响显示，发布时核对全部记录。</small>
          {pages > 1 && (
            <div className="kb-actions">
              <Button disabled={current === 1} onClick={() => setPage(current - 1)}>
                上一页
              </Button>
              <small role="status">
                {current} / {pages}
              </small>
              <Button disabled={current === pages} onClick={() => setPage(current + 1)}>
                下一页
              </Button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

function Review({ id }: { id: string }) {
  const { call, show, run, busy, reload } = useKb()
  const { toast } = useDesk()
  const [review, setReview] = useState<KnowledgeReview>()
  const [error, setError] = useState('')
  const [keep, setKeep] = useState<string[]>([])
  const [pending, setPending] = useState(true)
  const [discard, setDiscard] = useState(false)
  const [checkedCode, setCheckedCode] = useState(false)
  useEffect(() => {
    let live = true
    setError('')
    setPending(true)
    void call('review', { draft: id, keep })
      .then((x) => {
        if (live) setReview(x)
      })
      .catch((e) => {
        if (live) setError(errorText(e))
      })
      .finally(() => {
        if (live) setPending(false)
      })
    return () => {
      live = false
    }
  }, [call, id, keep])
  if (!review) return error ? <Banner tone="warn">{error}</Banner> : <small>正在核对依据…</small>
  const { draft, previous, blockers, comparison } = review
  const c = draft.content
  const next = previous ? previous.version + 1 : 1
  const confirm = () =>
    run('正在发布词条', async () => {
      const page = await call('publish', { draft: id, keep, revision: review.revision })
      await reload()
      show({ tab: 'wiki', id: page.page })
      toast('已发布「' + page.content.title + '」· v' + page.version)
    })
  return (
    <>
      {error && <Banner tone="warn">{error}</Banner>}
      {blockers.map((b, i) => (
        <Banner tone="warn" key={i}>
          {b}
        </Banner>
      ))}
      {review.unverifiedCalls.length > 0 && (
        <Banner tone="warn">
          在所引 Java 片段中未找到这些调用，请核对正文中的名称和执行顺序。{review.unverifiedCalls.join('、')}
          <label className="kb-tick">
            <input type="checkbox" checked={checkedCode} onChange={(e) => setCheckedCode(e.target.checked)} />
            我已逐一对照原文
          </label>
        </Banner>
      )}
      <section className="kb-card kb-stack">
        <div className="kb-row">
          <div>
            <h2>{c.title}</h2>
            <small>
              {c.restored ? '从 v' + c.restored + ' 回退 · ' : ''}
              {previous ? 'v' + draft.base + ' → ' : ''}v{next} · {c.purpose || '未限定用途'}
            </small>
          </div>
          <div className="kb-actions">
            <Button onClick={() => setDiscard(true)}>退回</Button>
            <Button icon="new" onClick={() => show({ tab: 'wiki', role: 'edit', edit: { draft } })}>
              编辑草稿
            </Button>
            <Button
              className="primary"
              icon="check"
              disabled={
                !!busy ||
                pending ||
                !!error ||
                !!blockers.length ||
                (!!review.unverifiedCalls.length && !checkedCode)
              }
              onClick={confirm}
            >
              确认发布 v{next}
            </Button>
          </div>
        </div>
        {review.suspended > 0 || review.dependents.length > 0 ? (
          <Banner tone="warn">
            将停止 {review.suspended} 份员工授权，需核对下游词条 {review.dependents.join('、') || '0 篇'}。
          </Banner>
        ) : null}
        {previous && (
          <div className="kb-compare">
            <div>
              <Chip>原版 v{previous.version}</Chip>
              <FormattedAnswer text={previous.content.body} />
            </div>
            <div>
              <Chip color="green">候选 v{next}</Chip>
              <FormattedAnswer text={c.body} />
            </div>
          </div>
        )}
        {!previous && <FormattedAnswer text={c.body} />}
        {c.notes && (
          <div className="kb-note">
            <b>人工备注</b>
            <p>{c.notes}</p>
          </div>
        )}
        {c.caseRevision && (
          <Banner tone="warn">将以新依据修订案例，历史预期仅保留在旧版。{c.caseRevision}</Banner>
        )}
        {draft.stale && previous && (
          <Button onClick={() => show({ tab: 'search', edit: { article: previous } })}>重新选择原文</Button>
        )}
      </section>
      <div className="kb-grid even">
        <section className="kb-card kb-stack">
          <SourceNotes content={c} />
        </section>
        <section className="kb-card kb-stack">
          <Underlying content={c} />
          {!c.rule && !c.facts.length && !Object.keys(c.links).length && (
            <Empty
              icon="book"
              title="仅更新 Wiki 表述"
              text="这篇词条没有可执行规则。发布后仍需另行授权员工使用。"
            />
          )}
        </section>
      </div>
      {(c.rule || previous?.content.rule) && (
        <section className="kb-card kb-stack">
          <ImpactList
            rows={comparison.results}
            keep={keep}
            pending={pending}
            toggle={(ref, checked) => {
              setPending(true)
              setKeep(checked ? [...keep, ref] : keep.filter((x) => x !== ref))
            }}
          />
          {keep.length > 0 && (
            <div className="kb-note">
              <b>本次会保留的最小条件</b>
              {comparison.checks
                .filter((c) => keep.includes(c.ref))
                .map((c) => (
                  <p key={c.ref}>
                    <b>{comparison.results.find((row) => row.ref === c.ref)?.key ?? c.ref}</b> ·{' '}
                    {Object.entries(c.fields)
                      .map(([k, v]) => k + ' = ' + v)
                      .join(' · ')}{' '}
                    → {c.expected}
                  </p>
                ))}
            </div>
          )}
          <small>仅在本机计算。保留案例后，若后续修订得出相反判断，将暂停发布。</small>
        </section>
      )}
      {discard && (
        <Modal
          title="退回修订草稿"
          icon="inbox"
          className="kb-modal"
          close={() => setDiscard(false)}
          footer={
            <>
              <Button onClick={() => setDiscard(false)}>取消</Button>
              <Button
                disabled={!!busy}
                className="primary"
                onClick={() =>
                  run('正在退回草稿', async () => {
                    await call('discard', { draft: id })
                    await reload()
                    show({ tab: 'review' })
                  })
                }
              >
                删除这份草稿
              </Button>
            </>
          }
        >
          <p>这会删除「{c.title}」的待审稿，已有词条和原文仍然保留。</p>
        </Modal>
      )}
    </>
  )
}
