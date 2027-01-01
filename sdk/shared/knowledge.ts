/** Host-bound knowledge operations. An integration must supply its own authenticated, scoped transport. */
export type SourceKind = 'git' | 'github' | 'file' | 'web' | 'db' | 'api' | 'record' | 'message' | 'note'
export interface Book {
  id: string
  name: string
  revision: number
  updated: number
}
export interface BookList {
  libraries: Book[]
  workspace: string
  git: boolean
  github: boolean
  connectors: { id: string; title: string }[]
}
export interface Source {
  id: string
  kind: SourceKind
  address: string
  branch: string
  status: 'active' | 'paused' | 'revoked'
  snapshot: number
  pin: string
  scope: string[] | { paths?: string[]; key?: string; fields?: string[]; method?: string; pointer?: string }
  updated: number
  files: number
  pieces: number
  versions: number
}
export interface Evidence {
  ref: string
  source: string
  kind: SourceKind
  address: string
  branch: string
  pin: string
  path: string
  start: number
  end: number
  symbol: string
  body: string
  digest: string
  current: boolean
  collected: number
}
export interface Citation {
  ref: string
  quote: string
}
export interface Fact {
  ref: string
  type: string
  key: string
  field: string
  value: string
  targetType: string
  targetKey: string
  from: string
  until: string
  source?: string
}
export type Condition = {
  field: string
  op: 'is' | 'isNot' | 'present' | 'absent' | 'since' | 'before'
  value: string
}
export interface Rule {
  source: string
  metric: string
  conditions: Condition[]
  yes: string
  no: string
  event: string
  from: string
  until: string
  minutes?: number | null
}
export type Check = { ref: string; fields: Record<string, string>; expected: string }
export interface WikiContent {
  title: string
  body: string
  notes: string
  purpose: string
  citations: Citation[]
  facts: Fact[]
  rule: Rule | null
  checks: Check[]
  links: Record<string, number>
  restored: number
  caseRevision: string
}
export interface WikiPage {
  page: string
  version: number
  at: number
  content: WikiContent
  stale: boolean
}
export interface WikiDraft extends Omit<WikiPage, 'version'> {
  id: string
  base: number
}
export interface Grant {
  id: string
  employee: string
  page: string
  version: number
  task: string
  model: string
  summary: string
  expires: number
  active: boolean
  purpose: string
}
export interface Overview {
  library: Book
  sources: Source[]
  pages: WikiPage[]
  drafts: WikiDraft[]
  grants: Grant[]
  log: { revision: number; action: string; ref: string; at: number }[]
}
export interface Outcome {
  value: string
  reason: string
}
export interface KnowledgeReview {
  unverifiedCalls: string[]
  revision: number
  draft: WikiDraft
  previous: WikiPage | null
  blockers: string[]
  dependents: string[]
  suspended: number
  comparison: {
    results: {
      ref: string
      key: string
      before: Outcome
      after: Outcome
      status: 'unknown' | 'same' | 'changed'
    }[]
    failures: string[]
    checks: Check[]
  }
}
export interface KnowledgeImpact {
  pages: string[]
  drafts: string[]
  grants: number
}
export interface ImportPreview {
  token: string
  revision: number
  state: 'initial' | 'current' | 'rebuild' | 'scope' | 'update' | 'checkpoint'
  source: string
  from: string
  pin: string
  head: string
  count: number
  bytes: number
  skipped: number
  excluded: Record<string, string>
  folders: Record<string, number>
  files: { path: string; bytes: number }[]
  changes: {
    kind: 'added' | 'modified' | 'renamed' | 'deleted'
    path: string
    previous: string
    bytes: number
  }[]
  impact: KnowledgeImpact
}
export type Branch = { name: string; commit: string; primary: boolean }
export type DomainGraph = {
  facts: { page: string; version: number; recorded: number; title: string; purpose: string; fact: Fact }[]
  types: { name: string; fields: string[]; instances: number }[]
}
interface KnowledgeContext<Evaluated extends boolean> {
  title: string
  wiki: string
  version: number
  activeVersion: number
  purpose: string
  evaluated: Evaluated
  evidence: {
    number: number
    ref: string
    path: string
    branch: string
    version: string
    start: number
    end: number
    text: string
  }[]
}
export interface KnowledgeDecision {
  page: string
  ref: string
  purpose: string
  version: number
  activeVersion: number
  revision: number
  result: Outcome
  basis: Citation[]
  context?: KnowledgeContext<true> | null
}
export type KnowledgeScope = {
  library: string
  revision: number
  model: string
  refs?: string[]
  page?: string
  decision?: Pick<KnowledgeDecision, 'ref' | 'purpose' | 'version'>
  grant?: string
  confirm: true
  propose?: boolean
}
export interface KnowledgeResponse {
  status: { state: 'current' | 'changed' | 'unavailable' }
  recheck:
    | { state: 'current'; library: Book; context: KnowledgeContext<false> }
    | { state: 'changed' | 'unavailable' }
  inspection: {
    revision: number
    pages: number
    sources: number
    drafts: number
    findings: {
      kind: 'wiki' | 'review' | 'source'
      id: string
      title: string
      detail: string
      needsReview: boolean
    }[]
  }
  directories: Record<string, number>
  inbox: { library: string; name: string; draft: string; title: string; stale: boolean }[]
  list: BookList
  create: Book
  overview: Overview
  branches: { address: string; branches: Branch[]; login: string }
  tables: { name: string; key: string; fields: string[] }[]
  preview: ImportPreview
  diff: { path: string; before: string; after: string; line: number }
  apply: { snapshot: number; pin: string; duplicate: boolean; indexed: number; reused: number }
  cancel: { cancelled: boolean }
  source: Book
  impact: KnowledgeImpact
  schema: { pointer: string; count: number; fields: string[]; keys: string[] }[]
  removal: { pages: number; revisions: number; drafts: number; grants: number }
  versions: { snapshot: number; pin: string; at: number; files: number }[]
  search: Evidence[]
  read: Evidence
  fields: string[]
  records: { ref: string; key: string }[]
  graph: DomainGraph
  related: { page: string; version: number; title: string; reason: string; ref: string }[]
  compose: { draft: WikiDraft; inputTokens: number; outputTokens: number }
  draft: WikiDraft
  discard: Book
  review: KnowledgeReview
  publish: WikiPage
  rollback: WikiDraft
  history: WikiPage[]
  reviewset: { revision: number; reviews: KnowledgeReview[] }
  publishset: WikiPage[]
  export: { markdown: string }
  share: Grant
  revoke: Book
  decide: KnowledgeDecision
  usage: {
    at: number
    actor: string
    task: string
    ref: string
    model: string
    input: number
    output: number
  }[]
}
export type KnowledgeOperation = keyof KnowledgeResponse
export type KnowledgeRequest = Record<string, unknown>
export type KnowledgeCall = <K extends KnowledgeOperation>(
  operation: K,
  payload?: KnowledgeRequest,
) => Promise<KnowledgeResponse[K]>
export interface KnowledgeAttachment {
  session: string
  label: string
  scope: KnowledgeScope
  details: string
}
export type KnowledgeTransport = (
  operation: KnowledgeOperation,
  payload: KnowledgeRequest,
) => Promise<unknown>
export function createKnowledgeClient(transport: KnowledgeTransport): KnowledgeCall {
  return async <K extends KnowledgeOperation>(operation: K, payload: KnowledgeRequest = {}) => {
    const value = await transport(operation, payload)
    if (!value || typeof value !== 'object') throw Error('知识服务未返回有效结果')
    return value as KnowledgeResponse[K]
  }
}
