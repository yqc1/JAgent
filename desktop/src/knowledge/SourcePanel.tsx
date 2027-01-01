import { useEffect, useState } from 'react'
import { Button, Hit, IB, Icon, Modal, Select } from '../ui'
import { useDesk } from '../controller'
import type { ChatSource } from './desk'
import {
  Banner,
  Chip,
  Empty,
  Field,
  LinkWave,
  Title,
  gitKind,
  kinds,
  short,
  size,
  stamp,
  titleOf,
  useKb,
} from './common'
import type {
  Branch,
  ImportPreview,
  KnowledgeImpact,
  KnowledgeResponse,
  Source,
  SourceKind,
} from '../../../sdk/shared/knowledge'

const states = {
  initial: '初始化分支知识库',
  update: '增量更新',
  checkpoint: '仅更新检查点',
  rebuild: '分支历史已改变',
  scope: '收录范围已改变',
  current: '已是最新版本',
}
const captions = { added: '新增', modified: '修改', renamed: '重命名', deleted: '移除' }
const lines = (s: string) =>
  s
    .split(/[\n,，]+/)
    .map((s) => s.trim())
    .filter(Boolean)
const initialScope = (s?: Source) => (s ? (Array.isArray(s.scope) ? s.scope : (s.scope.paths ?? [])) : [])
const validKinds: SourceKind[] = ['file', 'web', 'db', 'api', 'git']

export function SourcePanel({ message }: { message?: ChatSource }) {
  const { data, screen } = useKb()
  if (!message && screen.role !== 'new' && !screen.source && data.sources.length) return <Manager />
  return <SourceForm key={screen.id ?? screen.source?.id ?? 'add'} message={message} />
}

function SourceForm({ message }: { message?: ChatSource }) {
  const { data, screen, show, call, run, busy, reload, list } = useKb()
  const { runtime, toast, knowledge } = useDesk()
  const original = screen.source
  const scope = original?.scope && !Array.isArray(original.scope) ? original.scope : undefined
  const [kind, setKind] = useState<SourceKind>(
    original?.kind ??
      (message ? (message.answer ? 'note' : 'message') : (validKinds.find((k) => k === screen.id) ?? 'git')),
  )
  const [url, setUrl] = useState(
    original?.address ?? (message ? '会话 · ' + new Date().toLocaleString('zh-CN') : ''),
  )
  const [text, setText] = useState(message?.text ?? '')
  const [agreement, setAgreement] = useState(false)
  const [table, setTable] = useState(original?.kind === 'db' ? original.branch : '')
  const [tables, setTables] = useState<KnowledgeResponse['tables']>([])
  const [fields, setFields] = useState<string[]>(
    scope?.fields?.filter((f) => scope.method !== 'github' || f !== scope.key) ?? [],
  )
  const [key, setKey] = useState(scope?.key ?? '')
  const [pointer, setPointer] = useState<string | undefined>(scope?.pointer)
  const [shapes, setShapes] = useState<KnowledgeResponse['schema']>([])
  const shape = shapes.find((s) => s.pointer === pointer)
  const [live, setLive] = useState(scope?.method === 'github')
  const [branches, setBranches] = useState<Branch[]>([])
  const [account, setAccount] = useState('')
  const [branch, setBranch] = useState(original?.branch ?? '')
  const [filter, setFilter] = useState('')
  const [folders, setFolders] = useState<Record<string, number>>()
  const [paths, setPaths] = useState(initialScope(original).join('\n'))
  const [baseline, setBaseline] = useState('')
  const [preview, setPreview] = useState<{ library: string; plan: ImportPreview; cancel: () => void }>()
  // Never render or submit the previous destination's token, even in the
  // first render after a switch. Keep just the user's unsaved edits.
  const plan = preview?.library === data.library.id ? preview.plan : undefined
  useEffect(() => {
    if (preview && preview.library !== data.library.id) {
      preview.cancel()
      setPreview(undefined)
    }
  }, [preview, data.library.id])
  const repo = gitKind(kind)
  const currentTable = tables.find((t) => t.name === table)
  const available = branches.filter(
    (b) => b.name === branch || b.name.toLowerCase().includes(filter.toLowerCase()),
  )
  const active = data.sources.find(
    (s) =>
      s.kind === kind &&
      s.address === url.trim() &&
      s.branch === (repo ? branch : kind === 'db' ? table : ''),
  )
  const head = branches.find((b) => b.name === branch)
  function invalidate() {
    preview?.cancel()
    setPreview(undefined)
  }
  function reset(address: string) {
    invalidate()
    setUrl(address)
    setBranches([])
    setFolders(undefined)
    setBranch('')
    setTable('')
    setTables([])
    setFields([])
    setShapes([])
    setPointer(undefined)
    setAccount('')
    setFilter('')
    setBaseline('')
  }
  function changeType(next: SourceKind) {
    if (kind === next) return
    reset('')
    setText('')
    setPaths('')
    setKind(next)
    setKey('')
    setLive(false)
  }
  function selectShape(next: KnowledgeResponse['schema'][number]) {
    invalidate()
    const same = pointer === next.pointer
    const identity = same && next.keys.includes(key) ? key : (next.keys[0] ?? '')
    setPointer(next.pointer)
    setKey(identity)
    setFields(
      [...new Set([identity, ...(same ? fields.filter((f) => next.fields.includes(f)) : [])])].filter(
        Boolean,
      ),
    )
  }
  function discoverRecords() {
    run('正在本机识别记录结构', async (job) => {
      const items = await call('schema', { text, job })
      if (!items.length) throw Error('未找到记录列表。请选择含有唯一主键的对象或不超过 500 条记录的数组。')
      setShapes(items)
      selectShape(items.find((item) => item.pointer === pointer) ?? items[0])
    })
  }
  function manual() {
    invalidate()
    setPointer(undefined)
    setShapes([])
    setKey('')
    setFields([])
  }
  function chooseBranch(next: string, address = url) {
    invalidate()
    setBranch(next)
    setFolders(undefined)
    setBaseline('')
    const known = data.sources.find((s) => s.kind === kind && s.address === address && s.branch === next)
    setPaths(initialScope(known).join('\n'))
  }
  function connect() {
    run('正在读取远端分支', async (job) => {
      const result = await call('branches', { kind, address: url.trim(), job })
      invalidate()
      setUrl(result.address)
      setAccount(result.login)
      setBranches(result.branches)
      if (!result.branches.length) throw Error('仓库尚无分支，需要先有一个提交。')
      const name = original?.branch ?? result.branches.find((b) => b.primary)?.name ?? ''
      const match = result.branches.find((b) => b.name === name)
      chooseBranch(match?.name ?? '', result.address)
      if (original && !match) throw Error('原分支已移除或不可见，原索引保留。请重新添加其他分支。')
    })
  }
  function chooseTable(value: string, items = tables) {
    invalidate()
    setTable(value)
    const selected = items.find((t) => t.name === value)
    setFields(selected ? (value === original?.branch && scope?.fields ? scope.fields : [selected.key]) : [])
  }
  function schema() {
    run('只读检查数据表', async (job) => {
      const result = await call('tables', { address: url, job })
      setTables(result)
      if (!result.length) throw Error('未发现带单一主键的普通 SQLite 数据表。')
      chooseTable(original?.branch ?? result[0].name, result)
    })
  }
  function browse() {
    run('选择工作区文件', async () => {
      const path = await window.jagent.pickKnowledgeFile(runtime.namespace, kind === 'db')
      if (path) reset(path)
    })
  }
  const canPreview =
    !!url.trim() &&
    (!repo || !!head) &&
    (kind !== 'db' || !!currentTable) &&
    (!['message', 'note', 'web'].includes(kind) || !!text.trim()) &&
    (kind !== 'api' || live || (!!text.trim() && !!key.trim()))
  const spec = {
    kind,
    address: url.trim(),
    branch,
    baseline: baseline.trim(),
    paths: lines(paths),
    text,
    fields: fields.map((f) => f.trim()).filter(Boolean),
    key,
    table,
    githubCli: live,
    ...(kind === 'api' && !live && pointer !== undefined ? { pointer } : {}),
  }
  function submit() {
    if (!canPreview || busy) return
    run('正在核对文件与知识依赖', async (job) => {
      invalidate()
      const result = await call('preview', { ...spec, job })
      setPreview({
        library: data.library.id,
        plan: result,
        cancel: () => void call('cancel', { token: result.token }).catch(() => {}),
      })
      setFolders(undefined)
    })
  }
  function applied(confirmed: boolean) {
    if (!plan) return
    run(plan.state === 'current' ? '正在核对已收录的内容' : '正在写入本地索引', async (job) => {
      const saved = await call('apply', {
        token: plan.token,
        empty: confirmed && !plan.count,
        rebuild: confirmed && plan.state === 'rebuild',
        scopeChange: confirmed && plan.state === 'scope',
        job,
      })
      const next = await reload()
      const source = next.sources.find((s) => s.id === plan.source)
      toast(
        saved.duplicate ? '已是最新版本' : '新增索引 ' + saved.indexed + ' 份，复用 ' + saved.reused + ' 份',
      )
      if (agreement && message && !message.answer && source) {
        const parts = await call('search', { source: source.id, limit: 13 })
        if (parts.length && parts.length <= 12 && text.length <= 24000) {
          show({ tab: 'wiki', role: 'edit', edit: { parts, agreement: text } })
          return
        }
        toast('消息已保存。内容较长，请先选出用于约定的段落。')
      }
      show({ tab: 'search', source })
    })
  }
  const types: SourceKind[] = message
    ? [kind]
    : [...validKinds, ...(list.connectors.length ? ['record' as const] : [])]
  const useLocal = url === 'workspace'
  return (
    <>
      <Title
        subtitle={
          message
            ? (message.excerpt ? '已填入选中的文字。' : '已填入整条内容。') + '确认后仅在本机收录下方正文。'
            : repo
              ? '选择要跟踪的分支，每条分支独立保留版本和引用。'
              : '检查要收录的内容，确认后仅在本机建立索引。'
        }
        actions={
          <>
            {!!data.sources.length && (
              <Button
                icon="list"
                disabled={!!busy}
                onClick={() => {
                  invalidate()
                  show({ tab: 'sources', role: 'manage' })
                }}
              >
                管理来源
              </Button>
            )}
            {message && (
              <Button
                icon="back"
                disabled={!!busy}
                onClick={() => {
                  invalidate()
                  knowledge.cancelMessage()
                }}
              >
                取消收录
              </Button>
            )}
          </>
        }
      >
        {original ? '更新来源' : message ? '存入知识库' : '添加数据源'}
      </Title>
      {!message && !original && (
        <div className="kb-types">
          {types.map((k) => (
            <Hit
              disabled={!!busy}
              key={k}
              icon={kinds[k][1]}
              aria-pressed={k === kind || (k === 'git' && kind === 'github')}
              onClick={() => changeType(k)}
            >
              {kinds[k][0]}
            </Hit>
          ))}
        </div>
      )}
      <div className="kb-grid kb-import">
        <form
          className="kb-card kb-stack"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <fieldset disabled={!!busy} className="kb-stack">
            {repo ? (
              <>
                <div className="kb-row">
                  <h3>仓库地址</h3>
                  {!original && (
                    <div className="kb-actions">
                      {!!runtime.workspace?.repository && (
                        <Hit
                          onClick={() => {
                            changeType('git')
                            reset(useLocal ? '' : 'workspace')
                          }}
                        >
                          {useLocal ? '使用远端' : '当前工作区'}
                        </Hit>
                      )}
                    </div>
                  )}
                </div>
                {!useLocal && !original && (
                  <Select
                    label="Git 读取方式"
                    value={kind}
                    items={
                      [
                        ['git', '系统 Git · HTTPS / SSH', !list.git],
                        ['github', 'GitHub CLI · 当前登录身份', !list.github],
                      ] as [SourceKind, string, boolean][]
                    }
                    change={(next) => {
                      invalidate()
                      setKind(next)
                      reset(url)
                      setPaths('')
                    }}
                    describe={(v) => ({
                      icon: v === 'git' ? 'terminal' : 'git',
                      note:
                        v === 'git'
                          ? '使用 Git 凭据管理器或 SSH 身份'
                          : '仅访问 github.com，使用系统 gh 账号',
                    })}
                  />
                )}
                <div className="kb-input-row">
                  <input
                    aria-label="仓库地址"
                    placeholder="https://… 或 git@…"
                    readOnly={!!original || useLocal}
                    value={useLocal ? list.workspace : url}
                    onChange={(e) => reset(e.target.value)}
                    autoComplete="off"
                  />
                  <Button
                    disabled={!url.trim()}
                    icon={branches.length ? 'refresh' : 'link'}
                    onClick={connect}
                  >
                    {branches.length ? '刷新' : '读取分支'}
                  </Button>
                </div>
                <small className="kb-hint">
                  <Icon name="lock" size={13} />
                  {account
                    ? 'GitHub CLI · @' + account
                    : useLocal
                      ? '只读已提交内容，保留工作树中的修改。'
                      : '只读连接。请勿将密码或令牌写入地址。'}
                </small>
                <hr />
                <Field
                  label="选择分支"
                  hint={
                    head
                      ? (baseline ? '分支最新 ' : '目标提交 ') + head.commit
                      : original
                        ? '请重新读取分支并核对原分支。'
                        : '读取后选择要跟踪的分支。'
                  }
                >
                  {branches.length > 7 && (
                    <input
                      aria-label="筛选分支"
                      placeholder="按名称查找分支"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                    />
                  )}
                  <Select
                    label="选择分支"
                    value={branch}
                    disabled={!branches.length || !!original}
                    change={(name) => chooseBranch(name)}
                    items={[
                      ...(!head ? [['', branch || '等待选择', true] as const] : []),
                      ...available.map((b) => [b.name, b.name] as const),
                    ]}
                    describe={(name) => {
                      const b = branches.find((item) => item.name === name)
                      return {
                        icon: 'branch',
                        note: b ? short(b.commit) : '',
                        badge: b?.primary
                          ? '默认'
                          : data.sources.some(
                                (s) => s.kind === kind && s.address === url && s.branch === name,
                              )
                            ? '已收录'
                            : undefined,
                      }
                    }}
                  />
                </Field>
                {active ? (
                  <Banner>
                    当前索引 <code>{short(active.pin)}</code> · {stamp(active.updated)} · {active.files} 份
                  </Banner>
                ) : (
                  <details className="kb-details">
                    <summary>从历史提交开始（可选）</summary>
                    <input
                      aria-label="历史提交 ID"
                      placeholder="完整提交 ID，留空使用分支最新提交"
                      value={baseline}
                      onChange={(e) => {
                        invalidate()
                        setBaseline(e.target.value)
                        setFolders(undefined)
                      }}
                    />
                  </details>
                )}
                <hr />
                <div className="kb-row">
                  <h3>收录范围</h3>
                  <Hit
                    icon="folder"
                    disabled={!head}
                    onClick={() =>
                      run('正在读取目录', async (job) =>
                        setFolders(await call('directories', { ...spec, job })),
                      )
                    }
                  >
                    按目录选择
                  </Hit>
                </div>
                {folders && (
                  <div className="kb-choices box-scroll">
                    {Object.entries(folders).map(([path, count]) => (
                      <label className="kb-tick" key={path}>
                        <input
                          type="checkbox"
                          checked={lines(paths).includes(path)}
                          onChange={(e) => {
                            invalidate()
                            setPaths(
                              (e.target.checked
                                ? [...lines(paths), path]
                                : lines(paths).filter((i) => i !== path)
                              ).join('\n'),
                            )
                          }}
                        />
                        <span>{path}</span>
                        <small>{count}</small>
                      </label>
                    ))}
                  </div>
                )}
                <Field
                  label="目录或文件路径"
                  hint="每行一个相对路径。留空收录全部支持的文本，自动排除凭据、构建产物及二进制文件。"
                >
                  <textarea
                    aria-label="目录或文件路径"
                    rows={3}
                    value={paths}
                    placeholder="全部可收录文件"
                    onChange={(e) => {
                      invalidate()
                      setPaths(e.target.value)
                    }}
                  />
                </Field>
              </>
            ) : (
              <>
                <div className="kb-row">
                  <h3>{kinds[kind][0]}</h3>
                  <Chip icon={kinds[kind][1]}>本机保存</Chip>
                </div>
                {kind === 'record' ? (
                  <Field label="已注册来源">
                    <Select
                      label="业务来源"
                      value={url}
                      items={[
                        ['', '选择来源', true],
                        ...list.connectors.map((c) => [c.id, c.title] as const),
                      ]}
                      change={reset}
                    />
                  </Field>
                ) : (
                  <Field
                    label={
                      ['file', 'db'].includes(kind)
                        ? '工作区相对路径'
                        : message || kind === 'message' || kind === 'note'
                          ? '标题'
                          : '来源网址'
                    }
                    hint={
                      ['file', 'db'].includes(kind)
                        ? list.workspace
                        : kind === 'web'
                          ? '只保存选中的文字和出处，不接管网页账号。'
                          : undefined
                    }
                  >
                    <div className="kb-input-row">
                      <input
                        aria-label="来源地址或标题"
                        placeholder={['api', 'web'].includes(kind) ? 'https://…' : '输入路径或名称'}
                        value={url}
                        readOnly={!!original}
                        onChange={(e) => reset(e.target.value)}
                        autoComplete="off"
                      />
                      {['file', 'db'].includes(kind) && !original && (
                        <Button icon="folder" onClick={browse}>
                          选择文件
                        </Button>
                      )}
                    </div>
                  </Field>
                )}
                {kind === 'file' && (
                  <Banner>支持 UTF-8 文本、Markdown、CSV 和源码。单份最大 512 KiB。</Banner>
                )}
                {kind === 'db' && (
                  <>
                    <Button icon="table" disabled={!url.trim()} onClick={schema}>
                      只读检查数据表
                    </Button>
                    {tables.length > 0 && (
                      <Field label="SQLite 表">
                        <Select
                          label="数据表"
                          items={tables.map((t) => [t.name, t.name])}
                          disabled={!!original}
                          value={table}
                          change={(value) => chooseTable(value)}
                        />
                      </Field>
                    )}
                    {currentTable && (
                      <Field label="只读取下列字段" hint="主键用于识别同一条记录。单次最多 500 行。">
                        <div className="kb-choices">
                          {currentTable.fields.map((f) => (
                            <label key={f} className="kb-tick">
                              <input
                                type="checkbox"
                                disabled={f === currentTable.key}
                                checked={fields.includes(f)}
                                onChange={(e) => {
                                  invalidate()
                                  setFields(e.target.checked ? [...fields, f] : fields.filter((x) => x !== f))
                                }}
                              />
                              {f}
                              {f === currentTable.key ? ' · 主键' : ''}
                            </label>
                          ))}
                        </div>
                      </Field>
                    )}
                  </>
                )}
                {kind === 'api' && (
                  <>
                    {list.github && (
                      <label className="kb-tick">
                        <input
                          type="checkbox"
                          checked={live}
                          onChange={(e) => {
                            manual()
                            setLive(e.target.checked)
                          }}
                        />
                        通过 GitHub CLI 读取一条 PR、议题、发行版或提交记录
                      </label>
                    )}
                    {live ? (
                      <>
                        <small>使用本机 gh 身份读取 api.github.com 中对应的记录，不保存登录凭据。</small>
                        <details className="kb-details">
                          <summary>选择收录字段 · {fields.length || '仅元数据'}</summary>
                          <small>
                            主键自动保留。留空时收录可用的元数据，默认跳过正文。只保存此记录实际存在的字段。
                          </small>
                          <div className="kb-choices">
                            {[
                              'number',
                              'title',
                              'state',
                              'name',
                              'tag_name',
                              'target_commitish',
                              'merged',
                              'merged_at',
                              'merge_commit_sha',
                              'created_at',
                              'updated_at',
                              'closed_at',
                              'published_at',
                              'draft',
                              'prerelease',
                              'html_url',
                              'body',
                            ].map((f) => (
                              <label className="kb-tick" key={f}>
                                <input
                                  type="checkbox"
                                  checked={fields.includes(f)}
                                  onChange={(e) => {
                                    invalidate()
                                    setFields(
                                      e.target.checked ? [...fields, f] : fields.filter((s) => s !== f),
                                    )
                                  }}
                                />
                                {f}
                              </label>
                            ))}
                          </div>
                        </details>
                      </>
                    ) : pointer === undefined ? (
                      <details className="kb-details" open={!!original}>
                        <summary>手动指定主键和字段</summary>
                        <Field label="记录主键">
                          <input
                            aria-label="记录主键"
                            value={key}
                            onChange={(e) => {
                              invalidate()
                              setKey(e.target.value)
                            }}
                          />
                        </Field>
                        <Field label="允许的字段" hint="用逗号分隔，留空保留所有平铺字段。">
                          <input
                            aria-label="允许的字段"
                            value={fields.join(',')}
                            onChange={(e) => {
                              invalidate()
                              setFields(e.target.value.split(','))
                            }}
                          />
                        </Field>
                      </details>
                    ) : null}
                  </>
                )}
                {(['web', 'message', 'note'].includes(kind) || (kind === 'api' && !live)) && (
                  <Field
                    label={kind === 'api' ? '已获准的 JSON 响应' : message ? '收录正文' : '选中的文字'}
                    hint={
                      kind === 'note'
                        ? '模型回答只作笔记，不能作为新的业务事实。'
                        : '请移除个人隐私、登录信息和无关字段。'
                    }
                  >
                    <textarea
                      aria-label="收录内容"
                      value={text}
                      rows={kind === 'api' ? 5 : 9}
                      maxLength={100000}
                      onChange={(e) => {
                        invalidate()
                        setShapes([])
                        setText(e.target.value)
                      }}
                    />
                  </Field>
                )}
                {kind === 'api' && !live && (
                  <>
                    <Button
                      className="tonal"
                      disabled={!text.trim() || !!busy}
                      icon="table"
                      type="button"
                      onClick={discoverRecords}
                    >
                      {pointer === undefined ? '识别记录' : '重新识别记录'}
                    </Button>
                    {pointer === undefined && (
                      <small>
                        粘贴已获准的响应后，在本机识别记录列表和可用主键。不会请求网址或调用模型。
                      </small>
                    )}
                    {pointer !== undefined && (
                      <>
                        {shape ? (
                          <div className="kb-stack">
                            <Field label="记录列表">
                              <Select
                                label="记录列表"
                                value={String(shapes.indexOf(shape))}
                                items={shapes.map((s, i) => [
                                  String(i),
                                  (s.pointer || '根节点') + ' · ' + s.count + ' 条',
                                ])}
                                change={(index) => selectShape(shapes[Number(index)])}
                              />
                            </Field>
                            {shape.keys.length > 0 ? (
                              <Field
                                label="记录主键"
                                hint="候选字段在本次响应中无重复。请确认它在下次更新时仍代表同一条记录。"
                              >
                                <Select
                                  label="记录主键"
                                  value={key}
                                  items={shape.keys.map((k) => [k, k])}
                                  change={(next) => {
                                    invalidate()
                                    setKey(next)
                                    setFields([next, ...fields.filter((f) => f !== key && f !== next)])
                                  }}
                                />
                              </Field>
                            ) : (
                              <Banner tone="warn">没有完整且唯一的主键。请改选记录列表或检查数据。</Banner>
                            )}
                            <Field
                              label={'收录字段 · ' + fields.length + ' / 24'}
                              hint="只保留勾选的内容。斜杠标出嵌套路径，数组序号从 0 开始。"
                            >
                              <div className="kb-choices">
                                {shape.fields.map((f) => (
                                  <label key={f} className="kb-tick">
                                    <input
                                      type="checkbox"
                                      checked={fields.includes(f)}
                                      disabled={key === f || (fields.length >= 24 && !fields.includes(f))}
                                      onChange={(e) => {
                                        invalidate()
                                        setFields(
                                          e.target.checked
                                            ? [...fields, f]
                                            : fields.filter((col) => col !== f),
                                        )
                                      }}
                                    />
                                    {f}
                                    {key === f ? ' · 主键' : ''}
                                  </label>
                                ))}
                              </div>
                            </Field>
                          </div>
                        ) : (
                          <Banner>
                            将沿用 {pointer || '根节点'}，主键 {key}，字段 {fields.join('、')}
                            。可重新识别后调整。
                          </Banner>
                        )}
                        <Hit icon="settings" onClick={manual}>
                          改用手动配置
                        </Hit>
                      </>
                    )}
                  </>
                )}
                {message && !message.answer && (
                  <>
                    <label className="kb-tick">
                      <input
                        type="checkbox"
                        checked={agreement}
                        onChange={(e) => setAgreement(e.target.checked)}
                      />
                      收录后起草工作约定
                    </label>
                    <small>
                      {agreement
                        ? '下一步填写适用的工作，核对并发布后才可引用。员工需要另行授权。'
                        : '仅保存原文，不影响以后的任务。'}
                    </small>
                  </>
                )}
              </>
            )}
            <Button className="primary kb-wide" icon="eye" type="submit" disabled={!canPreview}>
              {active ? '核对更新' : '预览收录'}
            </Button>
          </fieldset>
        </form>
        <Preview
          key={data.library.id + ':' + (plan?.token ?? 'empty')}
          plan={plan}
          agreement={agreement && !!message && !message.answer}
          left={repo ? branch || '所选分支' : kinds[kind][0]}
          projection={shape ? { shape, key, fields } : undefined}
          repo={repo}
          active={active}
          apply={applied}
        />
      </div>
    </>
  )
}
function Preview({
  plan: p,
  agreement,
  projection,
  left,
  repo,
  active,
  apply,
}: {
  plan?: ImportPreview
  agreement: boolean
  projection?: { shape: KnowledgeResponse['schema'][number]; key: string; fields: string[] }
  left: string
  repo: boolean
  active?: Source
  apply: (confirmed: boolean) => void
}) {
  const { busy, run, call, show } = useKb()
  const [inspect, setInspect] = useState<KnowledgeResponse['diff']>()
  const [fileMode, setFileMode] = useState<'files' | 'delta' | 'skipped'>(
    p?.state === 'initial' ? 'files' : 'delta',
  )
  const [ack, setAck] = useState(false)
  const [query, setQuery] = useState('')
  const critical =
    !!p && (p.state === 'rebuild' || (!p.count && p.state !== 'initial') || p.state === 'scope')
  const title = p
    ? p.state === 'initial' && !repo
      ? '确认收录'
      : states[p.state]
    : active
      ? '核对来源更新'
      : repo
        ? '初始化分支知识库'
        : '预览资料'
  function open(path: string) {
    if (!p) return
    run('正在读取差异', async (job) => setInspect(await call('diff', { path, token: p.token, job })))
  }
  const filtered = p
    ? (fileMode === 'files'
        ? p.files.map((f) => ({ path: f.path, detail: size(f.bytes) }))
        : fileMode === 'skipped'
          ? Object.entries(p.excluded).map(([path, reason]) => ({ path, detail: reason }))
          : p.changes.map((c) => ({ path: c.path, detail: captions[c.kind] }))
      ).filter((f) => f.path.toLowerCase().includes(query.toLowerCase()))
    : []
  const clip = p && p.changes.length > 0 && p.state !== 'initial'
  return (
    <section className="kb-card kb-preview">
      <div className="kb-illustration">
        <div className="kb-row">
          <h2>{title}</h2>
          <Chip>{p ? short(p.pin) : busy ? '读取中' : active ? '待检查' : '待初始化'}</Chip>
        </div>
        <LinkWave live={!!busy} left={left} right={active ? short(active.pin) : '本地知识库'} />
      </div>
      <div className="kb-preview-body kb-stack">
        {!p && projection ? (
          <>
            <div className="kb-row">
              <h3>{projection.shape.count} 条记录</h3>
              <Chip color="green" icon="table">
                {projection.fields.length} 个字段
              </Chip>
            </div>
            <div className="kb-stack kb-mapping">
              <small>记录位置</small>
              <b>{projection.shape.pointer || '根节点'}</b>
              <small>本次保留</small>
              <div className="kb-actions">
                {projection.fields.map((field) => (
                  <Chip key={field} icon={field === projection.key ? 'lock' : 'done'}>
                    {field}
                    {field === projection.key ? ' · 主键' : ''}
                  </Chip>
                ))}
              </div>
            </div>
            <Banner>
              其余 {projection.shape.fields.length - projection.fields.length}{' '}
              个可选字段不会写入知识库。预览后可逐条核对。
            </Banner>
          </>
        ) : !p ? (
          <>
            <h3>确认前，你会看到</h3>
            {[
              [
                repo ? '分支与文件' : '选择的内容',
                repo ? '收录路径、目标提交和自动排除的文件。' : '原文、记录主键和本次可见字段。',
                repo ? 'branch' : 'file',
              ],
              ['业务本体与 Wiki', '列出需要重新核对的词条和判断。', 'hub'],
              ['员工授权', '依据变化后，相关摘要暂停提供给员工。', 'shield'],
            ].map(([title, detail, icon]) => (
              <div key={title} className="kb-info">
                <span>
                  <Icon name={icon} size={19} />
                </span>
                <div>
                  <b>{title}</b>
                  <small>{detail}</small>
                </div>
              </div>
            ))}
          </>
        ) : (
          <>
            <div className="kb-row">
              <h3>
                {p.count} 份资料 · {size(p.bytes)}
              </h3>
              {p.from && (
                <code>
                  {short(p.from)} → {short(p.pin)}
                </code>
              )}
            </div>
            {p.head && p.head !== p.pin && <Banner>从历史提交初始化。当前分支指向 {short(p.head)}。</Banner>}
            {p.state === 'current' ? (
              <Banner>内容、范围与上次成功收录一致，不重复建立索引。</Banner>
            ) : (
              <>
                {clip && (
                  <div className="kb-actions">
                    {Object.entries(captions).map(([key, label]) => (
                      <Chip key={key}>
                        {label} {p.changes.filter((c) => c.kind === key).length}
                      </Chip>
                    ))}
                  </div>
                )}
                {p.impact.pages.length + p.impact.drafts.length + p.impact.grants > 0 && (
                  <Banner tone="warn">
                    <ImpactText impact={p.impact} />
                  </Banner>
                )}
                <div className="kb-inline-tabs">
                  {(['files', 'delta', 'skipped'] as const)
                    .filter((k) => k !== 'delta' || p.state !== 'initial')
                    .map((k) => (
                      <Hit
                        key={k}
                        aria-pressed={fileMode === k}
                        onClick={() => {
                          setQuery('')
                          setFileMode(k)
                        }}
                      >
                        {k === 'files'
                          ? '文件 ' + p.count
                          : k === 'delta'
                            ? '变化 ' + p.changes.length
                            : '已排除 ' + p.skipped}
                      </Hit>
                    ))}
                </div>
                {(fileMode === 'delta' ? p.changes.length : fileMode === 'skipped' ? p.skipped : p.count) >
                  10 && (
                  <input
                    aria-label="筛选文件"
                    placeholder="筛选路径"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                )}
                <div className="kb-files box-scroll">
                  {filtered.slice(0, 200).map((f) => (
                    <Hit
                      key={f.path}
                      disabled={fileMode === 'skipped' || !!busy}
                      onClick={() => open(f.path)}
                      title={f.path}
                    >
                      <Icon name={fileMode === 'skipped' ? 'shield' : 'file'} size={14} />
                      <span>{f.path}</span>
                      <small>{f.detail}</small>
                    </Hit>
                  ))}
                  {!filtered.length && <small>当前范围没有匹配的文件。</small>}
                  {filtered.length > 200 && <small>显示前 200 项，请筛选路径查找其他文件。</small>}
                  {fileMode === 'skipped' && p.skipped > 200 && <small>仅保留前 200 条排除原因。</small>}
                </div>
                {critical && (
                  <label className="kb-tick kb-critical">
                    <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} />
                    {!p.count
                      ? '明确移除当前来源中的全部文件'
                      : p.state === 'rebuild'
                        ? '历史已被改写或解析器有变化，同意重建并停用旧引用'
                        : '确认按新的目录范围更新索引'}
                  </label>
                )}
              </>
            )}
          </>
        )}
      </div>
      <div className="kb-bottom">
        <small>
          <Icon name="lock" size={14} />
          仅本机收录，不调用模型
        </small>
        {p?.state === 'current' && agreement ? (
          <Button className="primary" disabled={!!busy} onClick={() => apply(false)}>
            起草工作约定
          </Button>
        ) : p?.state === 'current' ? (
          <Button className="primary" onClick={() => show({ tab: 'search', source: active })}>
            查看原文
          </Button>
        ) : (
          <Button
            className="primary"
            icon="right"
            disabled={!p || !!busy || (critical && !ack) || (!p?.count && p?.state === 'initial')}
            onClick={() => apply(ack)}
          >
            {p?.state === 'rebuild' ? '重建索引' : active ? '确认更新' : repo ? '初始化知识库' : '确认收录'}
          </Button>
        )}
      </div>
      {inspect && (
        <Modal title="原文预览" icon="file" className="kb-modal" close={() => setInspect(undefined)}>
          <div className="kb-stack">
            <b>
              {inspect.path} · L{inspect.line} 起
            </b>
            {inspect.before && inspect.before !== inspect.after && (
              <>
                <Chip color="red">更新前</Chip>
                <pre>{inspect.before}</pre>
              </>
            )}
            {inspect.after ? (
              <>
                <Chip color="green">{inspect.before === inspect.after ? '内容未变' : '本次收录'}</Chip>
                <pre>{inspect.after}</pre>
              </>
            ) : (
              <Banner tone="warn">当前范围将移除这份资料。</Banner>
            )}
            <small>展示首处变化附近至多 50 行。</small>
          </div>
        </Modal>
      )}
    </section>
  )
}

function ImpactText({ impact }: { impact: KnowledgeImpact }) {
  return (
    <>
      <b>需要重新核对</b>
      <p>
        词条 {impact.pages.length} · 草稿 {impact.drafts.length} · 暂停授权 {impact.grants}
      </p>
      <p>{[...impact.pages, ...impact.drafts].join('、')}</p>
    </>
  )
}

function Manager() {
  const { data, show, call, busy, reload, run } = useKb()
  const [change, setChange] = useState<{
    source: Source
    action: string
    revision: number
    impact?: KnowledgeImpact
    removal?: KnowledgeResponse['removal']
  }>()
  function ask(source: Source, action: string) {
    run('正在检查影响', async () => {
      const revision = data.library.revision
      const removal = action === 'delete' ? await call('removal', { source: source.id }) : undefined
      const impact = action === 'revoke' ? await call('impact', { source: source.id }) : undefined
      setChange({ source, action, revision, impact, removal })
    })
  }
  function commit() {
    if (!change) return
    run('正在更新访问范围', async (job) => {
      await call('source', {
        action: change.action,
        source: change.source.id,
        revision: change.revision,
        confirm: true,
        job,
      })
      setChange(undefined)
      await reload()
    })
  }
  const verbs: Record<string, string> = {
    pause: '暂停更新',
    resume: '恢复更新',
    delete: '彻底删除',
    revoke: '撤销访问',
  }
  return (
    <>
      <Title
        subtitle="分支和资料独立更新，保留上次成功收录的版本。"
        actions={
          <Button className="primary" icon="add" onClick={() => show({ tab: 'sources', role: 'new' })}>
            添加来源
          </Button>
        }
      >
        数据源
      </Title>
      <div className="kb-card kb-list">
        {data.sources.map((s) => (
          <div key={s.id} className="kb-source">
            <div className="kb-item">
              <span className="kb-symbol">
                <Icon name={kinds[s.kind][1]} size={20} />
              </span>
              <div>
                <b>{titleOf(s)}</b>
                <small>
                  {s.kind === 'github' ? 'GitHub CLI' : kinds[s.kind][0]} · {s.files} 份 · {s.pieces} 段 ·{' '}
                  {s.versions} 个版本 · {stamp(s.updated)}
                </small>
              </div>
              <Chip color={s.status === 'revoked' ? 'red' : s.status === 'paused' ? 'amber' : 'green'}>
                {s.status === 'revoked' ? '已撤权' : s.status === 'paused' ? '暂停更新' : short(s.pin)}
              </Chip>
            </div>
            <div className="kb-actions">
              {s.status !== 'revoked' && (
                <>
                  <Button icon="eye" onClick={() => show({ tab: 'search', source: s })}>
                    查原文
                  </Button>
                  {s.status === 'active' && (
                    <Button
                      icon="refresh"
                      className="tonal"
                      onClick={() => show({ tab: 'sources', source: s })}
                    >
                      检查更新
                    </Button>
                  )}
                  <Button
                    className="ghost"
                    onClick={() => ask(s, s.status === 'active' ? 'pause' : 'resume')}
                  >
                    {s.status === 'active' ? '暂停更新' : '恢复更新'}
                  </Button>
                  <Button className="ghost" onClick={() => ask(s, 'revoke')}>
                    撤权
                  </Button>
                </>
              )}
              <IB icon="remove" label="删除来源" disabled={!!busy} onClick={() => ask(s, 'delete')} />
            </div>
          </div>
        ))}
        {!data.sources.length && <Empty title="没有来源" text="请添加资料。" />}
      </div>
      {change && (
        <Modal
          title={verbs[change.action]}
          icon="shield"
          className="kb-modal"
          close={() => setChange(undefined)}
          footer={
            <>
              <Button onClick={() => setChange(undefined)}>取消</Button>
              <Button disabled={!!busy} className="primary" onClick={commit}>
                确认{verbs[change.action]}
              </Button>
            </>
          }
        >
          <div className="kb-stack">
            <b>{titleOf(change.source)}</b>
            {change.action === 'pause' || change.action === 'resume' ? (
              <p>已收录的资料保留原有可见性，手动更新将{change.action === 'pause' ? '暂停' : '恢复'}。</p>
            ) : (
              <>
                <Banner tone="warn">
                  {change.action === 'revoke'
                    ? '将阻止新查询、分享和模型引用。保留本机版本，不能直接恢复访问。'
                    : '将永久删除本机来源和依赖它的版本、案例及摘要。若当前版本依赖此来源，整篇词条也会删除，以免旧版意外生效。此操作不能撤销。'}
                </Banner>
                {change.impact && <ImpactText impact={change.impact} />}
                {change.removal && (
                  <>
                    <b>将从本机移除</b>
                    <p>
                      完整词条 {change.removal.pages} 篇 · 修订版本共 {change.removal.revisions} 个 · 草稿{' '}
                      {change.removal.drafts} 份 · 授权记录 {change.removal.grants} 条
                    </p>
                    <small>已换用其他依据且不再依赖此来源的新版会保留。不会修改来源系统。</small>
                  </>
                )}
                <small>已经发送的消息、导出和备份无法追回。</small>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
