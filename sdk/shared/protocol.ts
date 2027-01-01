export type Risk = 'READ' | 'DRAFT' | 'WRITE' | 'EXTERNAL' | 'EXECUTE' | 'DENY'
export type Status =
  'queued' | 'active' | 'blocked' | 'waiting' | 'paused' | 'review' | 'done' | 'failed' | 'stopped'
export type Format = 'summary' | 'markdown' | 'table' | 'json'
export type Action = 'pause' | 'accept' | 'retry' | 'stop' | 'resume'
export type PostKind = 'message' | 'reply' | 'question' | 'broadcast' | 'delivery'
export interface Role {
  id: string
  label: string
  avatar: string
  specialty: string
  models: string[]
  tools: string[]
  skills: string[]
  defaultTools: string[]
  defaultSkills: string[]
  prompt: string
}
export interface Capability {
  id: string
  label: string
  description: string
  risk: Risk
}
export interface Skill {
  id: string
  label: string
  description: string
  version: string
  requires: string[]
}
export interface Library {
  roles: Role[]
  tools: Capability[]
  skills: Skill[]
  contexts: Record<string, string>
}
export interface Assignment {
  title: string
  goal: string
  agent: string
  model: string
  tools: string[]
  skills: string[]
  prompt: string
  context: string[]
  deps: string[]
  channel: 'team' | 'limited' | 'lead'
  recipients: string[]
  reviewer: string
  format: Format
  maxCalls: number
  deadline: number
  onError: 'pause' | 'retry' | 'notify'
}
export interface PendingQuestion {
  id: string
  expiresAt: number
  revision: string | null
  choices: string[]
}
/** The owner explicitly saved this note for one assignment on one board. */
export interface TaskMemory {
  id: string
  revision: number
  text: string
  at: number
}
/** Input receipt at dispatch. Original messages and artifacts remain on the board. */
export interface Handoff {
  revision: number
  beforeChars: number
  afterChars: number
  dependencies: {
    task: string
    revision: number
    file: string
    excerpt: boolean
    /** The two retained slices of this artifact and the separator used in Work.input(). */
    cut?: { prefixEnd: number; suffixStart: number; marker: string } | null
  }[]
  messages: string[]
  memory: string[]
  omitted: number
  /** Exact UTF-16 cuts in the original messages. Empty on legacy receipts. */
  excerpts?: { message: string; prefixEnd: number; suffixStart: number }[]
  /** IDs of the latest 24 eligible omissions in delivery order at dispatch. */
  omittedMessages?: string[]
  memoryId?: string | null
}
export interface Task {
  memory?: TaskMemory | null
  /** Last edit of this note, including an explicit clear. Absent on older servers. */
  memoryVersion?: number
  handoff?: Handoff | null
  /** Undefined only on servers older than v0.6. Null marks a closed question. */
  pendingQuestion?: PendingQuestion | null
  decision?: { questionId: string; revision: string; choices: string[]; value: string } | null
  id: string
  spec: Assignment
  status: Status
  summary: string
  resolved: string
  skillVersions: Record<string, string>
  revision: number
  attempts: number
  feedback: string
  run: string | null
  output: string | null
  accepted: boolean
  managed: boolean
  waitingFor: string[]
}
export interface Revision {
  id: string
  revision: number
  spec: Assignment
  resolved: string
  skills: Record<string, string>
  at: number
}
export interface Address {
  id: string
  agent: string
  revision: number
}
export interface Artifact {
  id: string
  title: string
  text: string
  by: Address
  version: number
  at: number
}
export interface Post {
  id: string
  at: number
  from: Address
  to: string
  audience: Address[]
  kind: PostKind | 'review' | 'handoff' | 'decision' | 'return' | 'pass'
  text: string
  quote: string | null
  file: string | null
}
export interface BoardEvent {
  sequence: number
  at: number
  actor: string
  text: string
  kind: string
}
export interface Board {
  id: string
  title: string
  template: 'blank' | 'retail'
  preset?: string
  binding?: RecordReference | null
  version: number
  updated: number
  data: Record<string, string>
  sequence: number
  tasks: Task[]
  messages: Post[]
  files: Artifact[]
  events: BoardEvent[]
  history: Revision[]
}
export interface BoardInfo {
  preset?: string
  binding?: RecordReference | null
  id: string
  title: string
  template: string
  version: number
  updated: number
  tasks: number
  pending: number
}
export interface ReplenishmentData {
  warehouse: string
  sku: string
  product: string
  orderId: string
  units: number
  inbound: number
  orders: number[]
  dailyAverage: string
  demand: number
  include: number
  exclude: number
  periods: number[]
  sources: {
    inventory: string
    forecast: string
    purchase: string
    proposal: string
  }
}

export interface BackendHealth {
  inference?: 'ready' | 'unavailable'
  status: string
  api: string
  java?: number
  port?: number
  backend?: {
    mode: 'demo' | 'configured' | 'embedded'
    workspace: string
    models: { alias: string; provider: string; model: string }[]
  }
}

export interface ReviewEvidence {
  recordId: string
  sourceId: string
  source: string
  taskId?: string
  revision?: string
  value?: string
  project: string
  excerpt: string
}
export interface DraftPatch {
  field: string
  before: string
  after: string
}

export interface ReviewChange extends DraftPatch {
  label: string
  unit?: string
  /** The same field in the previous delivery. Null on first delivery. */
  previous?: string | null
}
export interface ReviewProjection {
  note?: string
  changes?: ReviewChange[]
  staleTasks?: string[]
  recomputed?: string[]
  retained?: string[]
  panelId: string
  recordId: string
  revision: string
  sources: ReviewEvidence[]
  project: string
  submitted: boolean
}
export interface DeliveryVersion {
  task: string
  file: string | null
  version: number
  title: string
}
export interface ReworkPlan {
  boardId: string
  expectedVersion: number
  root: string
  rerun: DeliveryVersion[]
  retained: DeliveryVersion[]
}
export interface View {
  board: Board
  reworkable?: string[]
  projections?: { replenishment?: ReplenishmentData; review?: ReviewProjection; [key: string]: unknown }
  variables: Record<string, string>
}
export interface TeamStep {
  id: string
  spec: Assignment
  skillVersions: Record<string, string>
}
export interface TeamPlan {
  boardId: string | null
  expectedVersion: number
  goal: string
  engine: string
  steps: TeamStep[]
}
export interface Catalog {
  planners?: string[]
  presets?: Record<
    string,
    {
      id: string
      label: string
      suggestedTitle?: string
      binding?: RecordReference | null
      roles?: string[]
    }[]
  >
  boards: BoardInfo[]
  library: Library
}
export type BoardCommand =
  | { type: 'taskMemory'; input: { task: string; revision: number; text: string } }
  | { type: `host.${string}`; input: Record<string, unknown> }
  | { type: 'rework'; input: { task: string; rerun: DeliveryVersion[]; feedback: string } }
  | { type: 'assignTeam'; input: { steps: TeamStep[]; start: boolean } }
  | {
      type: 'assign'
      input: { task?: string; spec: Assignment; confirmed: boolean }
    }
  | {
      type: 'post'
      input: {
        to: string
        text: string
        kind: PostKind
        quote?: string
        file?: string
      }
    }
  | { type: Action; input: { task: string } }
  | {
      type: 'review'
      input: {
        task: string
        file: string
        verdict: 'pass' | 'return'
        feedback?: string
      }
    }
  | {
      type: 'decide'
      input: { question: string; choice: 'include' | 'exclude' }
    }
  | { type: 'reopen'; input: Record<string, never> }
  | { type: 'period'; input: { days: number } }
  | { type: 'request'; input: { note: string } }
  | { type: 'approve' | 'reject'; input: { intent: string } }
export type Fields = Record<string, string>
export interface Field {
  id: string
  label: string
  kind: 'TEXT' | 'MULTILINE' | 'CHOICE' | 'INTEGER' | 'DECIMAL' | 'DATE'
  required: boolean
  choices: string[]
  hint: string
}
export interface RecordReference {
  panelId: string
  recordId: string
  /** Display only. Requests contain just the identifiers. */
  title?: string
}
export interface OperationPreview {
  summary: string
  revision: string
  changes: { label: string; before: string | null; after: string }[]
  evidence: string[]
}
export interface PanelItem {
  id: string
  title: string
  subtitle: string
  status: string
  values: Fields
  metadata: Fields
  indicator: string
}
export interface PanelAction {
  requiresApproval?: boolean
  id: string
  label: string
  risk: Risk
}
export interface Panel {
  id: string
  title: string
  description: string
  fields: Field[]
  actions: PanelAction[]
  flow: Record<string, string[]>
  nodeLabels: Fields
  assistant?: string | null
  /** The host binds this required text field to the selected record's ID. */
  recordField?: string | null
}
export interface PanelView {
  spec: Panel
  items: PanelItem[]
}
export interface WorkerInfo {
  name: string
  kind: string
  tools: string[]
  graph: Record<string, string[]>
}
export interface Approval {
  id: string
  path: string
  tool: string
  risk: Risk
  arguments: string
  preview?: OperationPreview | null
}
export interface Usage {
  /** False when the external chat transport does not report usage. */
  measured?: boolean
  modelCalls: number
  toolCalls: number
  inputTokens: number
  outputTokens: number
}
export interface RunInfo {
  model?: string | null
  id: string
  worker: string
  session: string | null
  status: string
  usage: Usage
  approvals: Approval[]
}
export interface RunResult {
  id: string
  status: string
  text: string
  error: string | null
  usage: Usage
  elapsedMillis: number
  outputs: { path: string; text: string }[]
}
export interface RunView {
  run: RunInfo
  result: RunResult | null
}
export interface RunEvent {
  sequence: number
  timestamp: number
  runId: string
  path: string
  type: string
  data: Record<string, unknown>
}
export interface HistoryReduction {
  availableTurns: number
  retainedTurns: number
  omittedToolResults: number
  lastAnswerExcerpt: boolean
  answerCut?: {
    prefixEnd: number
    suffixStart: number
    originalChars: number
    marker: string
  }
}
export interface TurnReceipt {
  runId: string
  worker: string
  firstMessage: number
  messageCount: number
  savedAt: number
  usage: Usage
  historyReduction?: HistoryReduction
}
export interface Session {
  id: string
  revision: number
  receipts?: TurnReceipt[]
  messages: {
    role: string
    text: string
    calls?: { id: string; name: string }[]
    callId?: string | null
    localReferences?: string[]
  }[]
}
export interface SessionSummary {
  id: string
  title: string
  updated: number
  revision: number
  turns: number
}
export interface ApiMethods {
  health: [undefined, BackendHealth]
  boards: [undefined, Catalog]
  create: [
    {
      id: string
      title: string
      template: Board['template']
      preset?: string
    },
    View,
  ]
  board: [{ id: string }, View]
  impact: [{ id: string; task: string }, ReworkPlan]
  plan: [
    { boardId?: string; goal: string; record?: RecordReference; model?: string; preset?: string },
    TeamPlan,
  ]
  command: [
    {
      id: string
      commandId: string
      expectedVersion: number
    } & BoardCommand,
    View,
  ]
  panels: [undefined, Panel[]]
  panel: [{ id: string }, PanelView]
  act: [
    { id: string; action: string; fields: Fields; session?: string; record?: RecordReference },
    { id: string },
  ]
  workers: [undefined, WorkerInfo[]]
  runs: [undefined, RunInfo[]]
  run: [{ id: string }, RunView]
  start: [
    {
      worker: string
      task: string
      session?: string
      model?: string
      record?: RecordReference
      autoTeam?: boolean
      employees?: { id: string; name: string; brief: string }[]
    },
    { id: string },
  ]
  approve: [{ id: string; approval: string; allow: boolean }, { accepted: boolean }]
  cancel: [{ id: string }, { cancelled: boolean }]
  summaries: [undefined, SessionSummary[]]
  sessions: [undefined, string[]]
  session: [{ id: string }, Session]
  fork: [{ id: string; destination: string }, { session: string }]
}
export type Topic = 'boards' | 'runs'
export type Notice = { version: number } | RunEvent | { error: string } | { gap: true }
