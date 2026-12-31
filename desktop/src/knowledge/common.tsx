import { createContext, useContext, useState, type ReactNode } from 'react'
import { Icon, IB, Select } from '../ui'
import { AgentArt } from '../AgentArt'
import { useDesk } from '../controller'
import type {
  BookList,
  Evidence,
  KnowledgeCall,
  KnowledgeDecision,
  Overview,
  Source,
  SourceKind,
  WikiDraft,
  WikiPage,
  Grant,
} from '../../../sdk/shared/knowledge'

export type Tab = 'home' | 'search' | 'sources' | 'wiki' | 'graph' | 'review' | 'grants' | 'log'
export type EditTarget = { article?: WikiPage; draft?: WikiDraft; parts?: Evidence[]; agreement?: string }
export type Screen = {
  tab: Tab
  role?: 'new' | 'manage' | 'edit'
  source?: Source
  id?: string
  term?: string
  edit?: EditTarget
}
export type Selection = { hits?: Evidence[]; article?: WikiPage; grant?: Grant; decision?: KnowledgeDecision }
export type KbState = {
  list: BookList
  data: Overview
  screen: Screen
  model: string
  models: string[]
  chooseModel: (value: string) => void
  call: KnowledgeCall
  reload: () => Promise<Overview>
  show: (screen: Screen) => void
  inspect: (ref: string) => void
  run: (label: string, work: (job: string) => Promise<void>) => void
  busy: string
  confirmUse: (selection: Selection) => void
  make: (parts: Evidence[], article?: WikiPage) => void
}
export const KbContext = createContext<KbState | null>(null)
export function useKb() {
  const state = useContext(KbContext)
  if (!state) throw Error('知识库未连接')
  return state
}
export const kinds: Record<SourceKind, [string, string]> = {
  file: ['文件', 'folder'],
  web: ['网页', 'monitor'],
  db: ['数据库', 'table'],
  api: ['API', 'code'],
  git: ['代码仓库', 'git'],
  github: ['代码仓库', 'git'],
  record: ['业务记录', 'panel'],
  message: ['会话消息', 'msg'],
  note: ['回答笔记', 'book'],
}
export const stamp = (at: number) =>
  new Date(at).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
export const short = (value: string) => value.slice(0, 8)
export const size = (bytes: number) =>
  bytes < 1024
    ? bytes + ' B'
    : bytes < 1048576
      ? (bytes / 1024).toFixed(1) + ' KiB'
      : (bytes / 1048576).toFixed(1) + ' MiB'
export const gitKind = (kind: SourceKind) => kind === 'git' || kind === 'github'
export const titleOf = (s: Pick<Source, 'address' | 'branch' | 'kind'>) => {
  const address =
    s.address === 'workspace' ? '当前工作区' : s.address.replace(/^https?:\/\//, '').replace(/\.git$/, '')
  return address + (s.branch ? ' · ' + s.branch : '')
}
export const range = (hit: Evidence) => 'L' + hit.start + (hit.end !== hit.start ? '–' + hit.end : '')
export const iso = (value: string) => (value ? new Date(value).toISOString() : '')
export const localDate = (value: string | number) => {
  if (!value) return ''
  const date = new Date(value)
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function Chip({ children, color = '', icon }: { children: ReactNode; color?: string; icon?: string }) {
  return (
    <span className={'kb-chip ' + color}>
      <Icon name={icon} size={13} />
      {children}
    </span>
  )
}
export function Title({
  children,
  subtitle,
  actions,
}: {
  children: ReactNode
  subtitle?: ReactNode
  actions?: ReactNode
}) {
  return (
    <div className="kb-title">
      <div>
        <h1>{children}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="kb-actions">{actions}</div>}
    </div>
  )
}
export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="kb-field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </div>
  )
}
export function Empty({
  icon = 'book',
  title,
  text,
  action,
}: {
  icon?: string
  title: string
  text: string
  action?: ReactNode
}) {
  return (
    <div className="kb-empty">
      <span>
        <Icon name={icon} size={25} />
      </span>
      <b>{title}</b>
      <p>{text}</p>
      {action}
    </div>
  )
}
export function Banner({
  children,
  tone = '',
  onClose,
}: {
  children: ReactNode
  tone?: string
  onClose?: () => void
}) {
  return (
    <div role={tone ? 'alert' : 'status'} className={'kb-banner ' + tone}>
      <Icon name={tone ? 'triangle' : 'info'} />
      <div>{children}</div>
      {onClose && <IB label="关闭提示" icon="close" onClick={onClose} />}
    </div>
  )
}
export function ModelChoice({ locked = false }: { locked?: boolean }) {
  const { model, models, chooseModel } = useKb()
  const { modelName, modelDetails } = useDesk()
  return (
    <Select
      label="使用模型"
      value={model}
      disabled={locked || !models.length}
      items={models.map((id) => [id, modelName(id)])}
      describe={modelDetails}
      change={chooseModel}
    />
  )
}
export function LinkWave({
  left,
  right,
  index = 0,
  live = false,
}: {
  left: string
  right: string
  index?: number
  live?: boolean
}) {
  return (
    <div className={'kb-wave' + (live ? ' live' : '')}>
      <div>
        <Icon name="git" size={19} />
        <b>{left}</b>
      </div>
      <svg className="kb-flowlines" preserveAspectRatio="none" viewBox="0 0 240 90" aria-hidden="true">
        {[27, 0, -27, 13, -13].map((n, i) => (
          <path
            key={n}
            d={
              'M1 45 C57 ' + (45 + n * 2) + ' 80 ' + (45 - n * 2) + ' 120 45 S185 ' + (45 + n * 2) + ' 239 45'
            }
            fill="none"
            stroke={i % 2 ? '#8e62ff' : '#529dfa'}
            strokeWidth={i === 0 ? 1.6 : 1}
          />
        ))}
      </svg>
      <span className="kb-orbit">
        <AgentArt size={60} index={index} />
      </span>
      <div>
        <Icon name="book" size={19} />
        <b>{right}</b>
      </div>
    </div>
  )
}
const recordLabels = new Map(
  Object.entries({
    id: '记录 ID',
    number: '编号',
    state: '状态',
    title: '标题',
    tag_name: '标签',
    merged: '已合并',
    merged_at: '合并时间',
    target_commitish: '发布目标',
    created_at: '创建时间',
    updated_at: '更新时间',
    published_at: '发布时间',
    merge_commit_sha: '合并提交',
    html_url: '记录页面',
    prerelease: '预发行',
    closed_at: '关闭时间',
    draft: '草稿',
  }),
)
function recordValues(text: string) {
  try {
    const rows = Object.entries(JSON.parse(text) as Record<string, unknown>)
    if (
      rows.some(
        ([, value]) =>
          (typeof value === 'number' && !Number.isSafeInteger(value)) || typeof value === 'object',
      )
    ) {
      // Preserve exact numeric literals, including database IDs outside JavaScript's safe range.
      return
    }
    return rows
  } catch {
    return
  }
}
function RecordTable({ rows, labels = false }: { rows: [string, unknown][]; labels?: boolean }) {
  return (
    <dl className="kb-record">
      {rows.map(([key, value]) => (
        <div key={key}>
          <dt title={key}>{labels ? (recordLabels.get(key) ?? key) : key}</dt>
          <dd>{String(value)}</dd>
        </div>
      ))}
    </dl>
  )
}

export function DecisionText({ text, first }: { text: string; first: boolean }) {
  const [raw, setRaw] = useState(false)
  const [projected, ...quotes] = text.split('\n…\n')
  const rows = first ? recordValues(projected) : undefined
  if (!rows) return <pre>{text}</pre>
  return (
    <>
      <div className="kb-row kb-projection">
        <small>用于判断的字段</small>
        <button type="button" className="kb-raw" aria-pressed={raw} onClick={() => setRaw((v) => !v)}>
          {raw ? '查看字段' : '原始 JSON'}
        </button>
      </div>
      {raw ? (
        <pre>{projected}</pre>
      ) : rows.length ? (
        <RecordTable rows={rows} />
      ) : (
        <small>记录缺少判断所需的字段</small>
      )}
      {!!quotes.length && (
        <div className="kb-projection">
          <small>已核对引文</small>
          {quotes.map((text, i) => (
            <blockquote key={i}>{text}</blockquote>
          ))}
        </div>
      )}
    </>
  )
}
export function Quote({ hit, compact = false }: { hit: Evidence; compact?: boolean }) {
  const [raw, setRaw] = useState(false)
  const rows = ['db', 'api', 'record'].includes(hit.kind) ? recordValues(hit.body) : undefined
  const github = hit.address.startsWith('https://api.github.com/repos/')
  return (
    <div className={'kb-quote' + (compact ? ' compact' : '')}>
      <div className="kb-location">
        <Icon name={kinds[hit.kind][1]} />
        <span>{hit.path}</span>
        {rows ? (
          <button className="kb-raw" type="button" aria-pressed={raw} onClick={() => setRaw((v) => !v)}>
            {raw ? '查看字段' : '原始 JSON'}
          </button>
        ) : (
          <code>{range(hit)}</code>
        )}
      </div>
      {rows && !raw ? (
        <RecordTable rows={rows} labels={github} />
      ) : (
        <div className="kb-lines">
          {hit.body
            .replace(/\r?\n$/, '')
            .split(/\r?\n/)
            .map((line, i) => (
              <div key={i}>
                <span aria-hidden="true">{i + hit.start}</span>
                <code>{line || ' '}</code>
              </div>
            ))}
        </div>
      )}
      <div className="kb-footnote">
        <span>
          {hit.address}
          {hit.branch ? ' · ' + hit.branch : ''}
        </span>
        <code title={hit.pin}>{short(hit.pin)}</code>
      </div>
    </div>
  )
}
