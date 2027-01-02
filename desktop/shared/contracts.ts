import type { ApiMethods, Topic, Notice } from '../../sdk/shared/protocol'
export type * from '../../sdk/shared/protocol'

export interface EmployeeSnapshot {
  revision: number
  entries: import('./employees').Employee[]
}

export interface Methods extends Omit<ApiMethods, 'act' | 'start'> {
  knowledge: [
    {
      namespace: string
      operation: import('../../sdk/shared/knowledge').KnowledgeOperation
      input: Record<string, unknown>
    },
    unknown,
  ]
  start: [
    ApiMethods['start'][0] & {
      displayedAccess?: import('./permissions').PermissionLevel
      knowledge?: import('../../sdk/shared/knowledge').KnowledgeScope & { namespace: string }
      vision?: { namespace: string; ticket: string }
      webEmployees?: import('./web-employee').WebProfile[]
    },
    ApiMethods['start'][1],
  ]
  act: [ApiMethods['act'][0], ApiMethods['act'][1] | { field: string; error: string }]
  runtime: [undefined, Runtime]
  employeeDirectory: [{ namespace: string }, EmployeeSnapshot]
  saveEmployees: [{ namespace: string; snapshot: EmployeeSnapshot }, EmployeeSnapshot]
}

export type ConnectionKind = 'config' | 'restart' | 'startup'
export interface Runtime {
  requiresKey?: boolean
  workspace?: import('./local').WorkspaceInfo
  rosterNamespace?: string
  localTasks?: import('./local').LocalSummary
  canRestore?: boolean
  localModel?: boolean
  personal?: boolean
  modelLabels?: Record<string, string>
  mode: 'config' | 'external'
  name: string
  platform: string
  namespace: string
}
export type Invoke = <K extends keyof Methods>(
  method: K,
  ...args: Methods[K][0] extends undefined ? [] : [Methods[K][0]]
) => Promise<Methods[K][1]>
export type Appearance = 'dark' | 'light'
export interface Bridge {
  vision: import('./vision').VisionInvoke
  web: import('./web-employee').WebCall
  access(): Promise<import('./access').AccessState>
  resume(manual?: { revision: number; autoStart: boolean }): Promise<Runtime | null>
  onLock(listener: () => void): () => void
  cliGuide(): Promise<void>
  identity(action: import('./identity').IdentityAction): Promise<import('./identity').IdentityState>
  pickLocal(kind: import('./local').LocalKind): Promise<import('./local').Picks | null>
  pickKnowledgeFile(namespace: string, database: boolean): Promise<string | null>
  openLocal(request: import('./local').LocalRequest | null): Promise<Runtime>
  sessionAccess(
    namespace: string,
    session: string,
    level?: import('./permissions').PermissionLevel,
  ): Promise<import('./permissions').PermissionLevel>
  showLocal(): Promise<void>
  clearLocal(): void
  modelBook(): Promise<import('./models').ModelBook>
  resetModels(): Promise<void>
  testModel(item: import('./models').ModelEntry): Promise<import('./models').ModelCheck>
  listModels(item: import('./models').ModelEntry): Promise<string[]>
  pickModelFile(kind: import('./models').FileKind): Promise<string | null>
  applyModels(settings: import('./models').ModelBook): Promise<Runtime | null>
  call: Invoke
  watch(topic: Topic, id: string, cursor: number, listener: (event: Notice) => void): () => void
  appearance(mode: Appearance): void
  connect(kind: ConnectionKind): Promise<Runtime | null>
}
declare global {
  interface Window {
    jagent: Bridge
  }
}
