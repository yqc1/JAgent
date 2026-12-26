import type { VNodeChild } from 'vue'
import type { Approval, Session, RecordReference, RunResult } from '../../shared/protocol'
import type { JAgentClient } from './client'
import type { ComponentOptions } from './context'

export interface ChatRequest {
  text: string
  worker: string
  model?: string
  record?: RecordReference
  signal: AbortSignal
}
/** Return false to leave the draft in place, a string to replace it, or nothing to continue. */
export type BeforeSend = (request: ChatRequest) => string | false | void | Promise<string | false | void>
export type ChatState = 'idle' | 'sending' | 'running' | 'approval'
export type WidgetPlacement = 'bottom-left' | 'bottom-right'

export interface WidgetAction {
  id: string
  label: string
  icon?:
    | 'spark'
    | 'users'
    | 'sheet'
    | 'book'
    | 'file'
    | 'board'
    | 'bolt'
    | 'search'
    | 'link'
    | 'tool'
    | 'clock'
    | 'msg'
    | 'box'
    | 'shield'
    | 'chart'
    | 'out'
  disabled?: boolean
  /** Water layout. A record action lives on its record chip, a menu action under the plus button. */
  placement?: 'bar' | 'menu' | 'record'
  /** Fill the composer. The user still presses send. */
  prompt?: string
  /** Activate the host's panel slot using this action's id. */
  panel?: boolean
}

export interface WidgetProps extends ComponentOptions {
  skin?: 'water' | 'classic'
  visible?: boolean
  title?: string
  greeting?: string
  description?: string
  worker?: string
  workerLabel?: string
  model?: string
  models?: string[]
  history?: boolean
  sessionId?: string
  record?: RecordReference
  clearableRecord?: boolean
  suggestions?: string[]
  actions?: WidgetAction[]
  placeholder?: string
  placement?: WidgetPlacement
  /** Horizontal and vertical edge clearances in CSS pixels. */
  offset?: readonly [number, number]
  zIndex?: number
  draggable?: boolean
  teleport?: string | HTMLElement | false
  enterToSend?: boolean
  beforeSend?: BeforeSend
  badge?: string | number
}

export interface WidgetHandle {
  open: (draft?: string) => void
  close: () => void
  toggle: () => void
  focus: () => void
  setDraft: (text: string) => void
  newSession: () => void
  showPanel: (id: string, title?: string) => void
  back: () => void
  resetPosition: () => void
}
export interface WidgetScope {
  api: WidgetHandle
  client: JAgentClient
  record?: RecordReference
  status: ChatState
  unread: boolean
  expanded: boolean
}
export interface WidgetSlots {
  launcher?: (scope: WidgetScope) => VNodeChild
  avatar?: (scope: WidgetScope) => VNodeChild
  toolbar?: (scope: WidgetScope) => VNodeChild
  welcome?: (scope: WidgetScope & { ask: (text: string) => void }) => VNodeChild
  actions?: (
    scope: WidgetScope & { actions: WidgetAction[]; choose: (action: WidgetAction) => void },
  ) => VNodeChild
  composer?: (scope: WidgetScope & { sessionId: string }) => VNodeChild
  message?: (scope: WidgetScope & { message: Session['messages'][number]; last: boolean }) => VNodeChild
  approval?: (scope: WidgetScope & { approval: Approval }) => VNodeChild
  panel?: (scope: WidgetScope & { id: string }) => VNodeChild
}
export interface MountWidgetOptions extends WidgetProps {
  slots?: WidgetSlots
  onMove?: (placement: WidgetPlacement, bottom: number) => void
  onWorkerChange?: (worker: string) => void
  onModelChange?: (model: string) => void
  open?: boolean
  onAction?: (action: WidgetAction, scope: WidgetScope) => void
  onStart?: (runId: string, sessionId: string) => void
  onComplete?: (result: RunResult, sessionId: string) => void
  onClearRecord?: () => void
  onUnavailable?: (id: string, status: number) => void
  onOpenChange?: (open: boolean) => void
  onStatusChange?: (status: ChatState) => void
  onSessionChange?: (id: string) => void
  class?: string
  style?: Record<string, string>
}

export interface MountedWidget extends WidgetHandle {
  update: (options: Partial<MountWidgetOptions>) => void
  unmount: () => void
}
