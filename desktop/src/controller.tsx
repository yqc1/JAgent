import { labelSession } from '../../sdk/shared/sessions'
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import type {
  Appearance,
  BackendHealth,
  BoardCommand,
  BoardInfo,
  Catalog,
  ConnectionKind,
  Panel,
  RunInfo,
  SessionSummary,
  Runtime,
  Task,
  View,
  WorkerInfo,
} from '../shared/contracts'
import { assignments, specialties } from '../shared/models'
import { errorText } from './ui'
import { roleLabel, taskBy, type Destination, type Draft } from './model'

export type Page = 'team' | 'messages' | 'chat' | 'panel' | 'inbox' | 'agents' | 'history'
export type Inspector = 'summary' | 'config' | 'messages'
export type Overlay =
  | {
      kind: 'new' | 'search' | 'settings' | 'models' | 'local' | 'roster' | 'templates' | 'examples'
    }
  | { kind: 'assign'; task?: string; role?: string; preset?: number }
  | { kind: 'artifact'; id: string }
  | { kind: 'run'; id: string }
  | { kind: 'review' | 'rework'; task: string }
  | { kind: 'teamPlan'; goal?: string }
  | { kind: 'recordPlan'; record: import('../shared/contracts').RecordReference }
  | { kind: 'confirmPlan'; intent: string }
export type ChatNote = { text: string; worker: string; model: string }
export interface Props {
  notes: Map<string, Map<string, ChatNote>>
  runtime: Runtime
  theme: Appearance
  mode: Appearance | 'system'
  setMode: (mode: Appearance | 'system') => void
  connect: (kind: ConnectionKind) => Promise<void>
  connected: (runtime: Runtime) => void
}
type Initial = { health: BackendHealth; catalog: Catalog; panels: Panel[]; workers: WorkerInfo[]; view: View }
export const api = window.jagent
export function media(query: string) {
  const value = matchMedia(query)
  return value.matches
}
export function useMedia(query: string) {
  const [value, setValue] = useState(() => media(query))
  useEffect(() => {
    const mq = matchMedia(query)
    const update = () => setValue(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [query])
  return value
}
export async function load(runtime: Runtime): Promise<Initial> {
  const [health, catalog, panels, workers] = await Promise.all([
    api.call('health'),
    api.call('boards'),
    api.call('panels'),
    api.call('workers'),
  ])
  const last = localStorage.getItem('active:' + runtime.namespace)
  const existing = catalog.boards.find((b) => b.id === last) ?? catalog.boards[0]
  const demo = (health.backend?.mode ?? runtime.mode) === 'demo'
  const home = catalog.presets?.retail?.[0]
  const view = existing
    ? await api.call('board', { id: existing.id })
    : await api.call('create', {
        id: 'welcome',
        title: demo ? home?.suggestedTitle || '库存补货计划' : '我的协作任务',
        template: demo ? 'retail' : 'blank',
      })
  const ready = existing ? catalog : await api.call('boards')
  if (runtime.localTasks) {
    const meta: Record<string, [string, string]> = {
      assistant: [assignments.assistant, '文件与工具'],
      researcher: ['资料核对', '只读核对'],
      writer: ['文稿整理', '汇总撰稿'],
    }
    ready.library.roles = ready.library.roles.map((role) => {
      const labels = meta[role.id]
      return labels ? { ...role, label: labels[0], specialty: labels[1] } : role
    })
  } else if (runtime.personal) {
    ready.library.roles = ready.library.roles.map((role) => {
      if (!Object.hasOwn(assignments, role.id)) return role
      const key = role.id as keyof typeof assignments
      return { ...role, label: assignments[key], specialty: specialties[key] }
    })
  }
  return {
    health,
    catalog: ready,
    workers,
    view,
    panels:
      runtime.personal && !runtime.localTasks
        ? panels.map((p) => ({ ...p, title: p.title + ' · 内置示例' }))
        : panels,
  }
}

function initialTask(view: View) {
  if (view.projections?.review) return view.board.tasks.at(-1)?.id ?? ''
  return (
    (view.board.tasks.find((t) => ['waiting', 'review', 'queued'].includes(t.status)) ?? view.board.tasks[0])
      ?.id ?? ''
  )
}
export function useWorkbench(props: Props, initial: Initial) {
  const { runtime } = props
  const { panels, workers } = initial
  const [health, setHealth] = useState(initial.health)
  const [identity, setIdentity] = useState<import('../shared/identity').IdentityState>()
  useEffect(() => {
    let live = true
    api
      .identity('current')
      .then((value) => {
        if (live) setIdentity(value)
      })
      .catch(() => {})
    return () => {
      live = false
    }
  }, [])
  const demo = (health.backend?.mode ?? runtime.mode) === 'demo'
  const workspaceName = health.backend?.workspace || runtime.name
  function modelName(alias: string) {
    const binding = health.backend?.models.find((m) => m.alias === alias)
    const label = runtime.modelLabels?.[alias]
    if (binding && label && label !== binding.model) return label + ' · ' + binding.model
    return binding ? binding.model : demo && ['offline', 'workflow'].includes(alias) ? '离线规则' : alias
  }
  const [view, setView] = useState(initial.view)
  const board = view.board
  const [catalog, setCatalog] = useState(initial.catalog)
  const review = view.projections?.review
  const scoped = (catalog.presets?.blank ?? []).filter((p) => p.roles?.length)
  const exercises =
    demo && runtime.mode === 'demo' && scoped.some((p) => ['evidence-review', 'stock-review'].includes(p.id))
  const fixed = scoped.find((p) => p.id === board.preset && !!board.binding)
  const reserved = new Set(scoped.flatMap((p) => p.roles ?? []))
  const roles = catalog.library.roles.filter((r) =>
    fixed ? fixed.roles!.includes(r.id) : !reserved.has(r.id),
  )
  const tools = new Set(roles.flatMap((r) => r.tools))
  const skills = new Set(roles.flatMap((r) => r.skills))
  const library = !scoped.length
    ? catalog.library
    : {
        ...catalog.library,
        roles,
        tools: catalog.library.tools.filter((t) => tools.has(t.id)),
        skills: catalog.library.skills.filter((s) => skills.has(s.id)),
      }
  const [page, setPage] = useState<Page>(() => {
    if (!runtime.personal) return 'team'
    const last = localStorage.getItem('personal-page:' + runtime.namespace)
    return board.tasks.length && last === 'team' ? 'team' : 'chat'
  })
  useEffect(() => {
    if (runtime.personal && (page === 'chat' || page === 'team'))
      localStorage.setItem('personal-page:' + runtime.namespace, page)
  }, [runtime.personal, runtime.namespace, page])
  const [panel, setPanel] = useState(
    review ? '' : board.template === 'retail' ? 'plan' : (panels[0]?.id ?? ''),
  )
  const [modal, setModal] = useState<Overlay | null>(null)
  const [selected, setSelected] = useState(() => initialTask(view))
  const [tab, setTab] = useState<Inspector>('summary')
  const [rail, setRail] = useState(true)
  const [navOpen, setNavOpen] = useState(false)
  const [inspector, setInspector] = useState(true)
  const [draw, setDraw] = useState(false)
  const [destination, setDestination] = useState<Destination>({ to: 'atlas' })
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [filter, setFilter] = useState('all')
  const [feedTab, setFeedTab] = useState<'messages' | 'events' | 'files'>('messages')
  const [notice, setNotice] = useState<{ text: string; error: boolean } | null>(null)
  const [boardOffline, setBoardOffline] = useState(false)
  const [pollOffline, setPollOffline] = useState(false)
  const disconnected = boardOffline || pollOffline
  const [runs, setRuns] = useState<RunInfo[]>([])
  const [sessionIndex, setSessionIndex] = useState<SessionSummary[]>([])
  const sessions = sessionIndex.map((s) => s.id)
  const titles = new Map(sessionIndex.map((s) => [s.id, s.title]))
  const sessionTitle = (id: string) => titles.get(id) || id
  const lastIndex = useRef({ updated: 0, signature: '' })
  const refreshGeneration = useRef(0)
  const [session, setSession] = useState<string>()
  const autoKey = 'autoTeam:' + runtime.namespace
  const [autoTeam, setAutoTeam] = useState(() => localStorage.getItem(autoKey) !== 'off')
  useEffect(() => {
    if (runtime.personal) localStorage.setItem(autoKey, autoTeam ? 'on' : 'off')
  }, [autoKey, autoTeam, runtime.personal])
  const [chatKey, setChatKey] = useState(() => newSessionId())
  const [chatDrafts, setChatDrafts] = useState(
    () => props.notes.get(runtime.namespace) ?? new Map<string, ChatNote>(),
  )
  const editDraft = useCallback((key: string, value: ChatNote) => {
    setChatDrafts((prev) => {
      const next = new Map(prev)
      if (value.text.length) next.set(key, value)
      else next.delete(key)
      return next
    })
  }, [])
  useEffect(() => {
    if (chatDrafts.size) props.notes.set(runtime.namespace, chatDrafts)
    else props.notes.delete(runtime.namespace)
  }, [chatDrafts, props.notes, runtime.namespace])
  const [busy, setBusy] = useState(false)
  const operation = useRef(false)
  const current = useRef(view)
  const origin = useRef<HTMLElement | null>(null)
  const navOrigin = useRef<HTMLElement | null>(null)
  const composer = useRef<HTMLTextAreaElement | null>(null)
  const narrow = useMedia('(width < 1140px)')
  const compact = useMedia('(width < 960px)')
  const focus = taskBy(board, selected)
  const inspectorOpen = !!focus && page === 'team' && (narrow ? draw : inspector)
  const approvals = runs.flatMap((run) => run.approvals.map((approval) => ({ run, approval })))
  const pending = board.tasks.filter((t) => ['waiting', 'review', 'queued', 'failed'].includes(t.status))
  const label = (id: string) => roleLabel(library.roles, id)
  const addr = (id: string) => label(taskBy(board, id)?.spec.agent ?? id)
  const toast = useCallback((text: string, error = false) => setNotice({ text, error }), [])
  const report = useCallback((reason: unknown) => toast(errorText(reason), true), [toast])

  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(null), notice.error ? 5200 : 2800)
    return () => clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!narrow) setDraw(false)
  }, [narrow])
  useEffect(() => {
    if (!compact) setNavOpen(false)
  }, [compact])
  const update = useCallback((next: View, force = false) => {
    const old = current.current.board
    if (!force && (next.board.id !== old.id || next.board.version < old.version)) return
    current.current = next
    setView(next)
    setCatalog((c) => {
      const b = next.board
      const entry: BoardInfo = {
        id: b.id,
        title: b.title,
        template: b.template,
        preset: b.preset,
        binding: b.binding,
        version: b.version,
        updated: b.updated,
        tasks: b.tasks.length,
        pending: b.tasks.filter((t) => ['waiting', 'review', 'failed', 'queued'].includes(t.status)).length,
      }
      return { ...c, boards: [entry, ...c.boards.filter((item) => item.id !== b.id)] }
    })
  }, [])
  const refreshRuns = useCallback(async (background = false) => {
    const generation = ++refreshGeneration.current
    const list = await api.call('runs')
    if (generation !== refreshGeneration.current) return
    setRuns(list)
    const signature = list
      .filter((r) => r.session && r.status === 'SUCCEEDED')
      .map((r) => r.id)
      .join(',')
    if (
      background &&
      signature === lastIndex.current.signature &&
      Date.now() - lastIndex.current.updated < 15000
    )
      return
    // Older Java hosts expose just session identifiers.
    const index = await api.call('summaries').catch(async () => {
      const ids = await api.call('sessions')
      return ids.toReversed().map((id) => ({ id, title: id, revision: 0, updated: 0, turns: 0 }))
    })
    if (generation !== refreshGeneration.current) return
    lastIndex.current = { updated: Date.now(), signature }
    setSessionIndex(index.map(labelSession))
  }, [])
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      try {
        await refreshRuns(true)
        if (live) setPollOffline(false)
      } catch {
        if (live) setPollOffline(true)
      }
      if (live) timer = setTimeout(tick, 1400)
    }
    void tick()
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [refreshRuns])
  useEffect(() => {
    const id = board.id
    localStorage.setItem('active:' + runtime.namespace, id)
    let off: (() => void) | undefined, timer: ReturnType<typeof setTimeout> | undefined
    let active = true,
      syncing = false,
      target = 0
    const retry = () => {
      if (!active) return
      off?.()
      setBoardOffline(true)
      clearTimeout(timer)
      timer = setTimeout(subscribe, 2000)
    }
    const sync = async () => {
      if (syncing || !active) return
      syncing = true
      try {
        while (active && current.current.board.id === id && current.current.board.version < target) {
          const next = await api.call('board', { id })
          if (!active) return
          update(next)
        }
        if (active) setBoardOffline(false)
      } catch {
        retry()
      } finally {
        syncing = false
      }
    }
    function subscribe() {
      off = api.watch('boards', id, 0, (notice) => {
        if (!active) return
        if ('error' in notice) retry()
        else if ('version' in notice) {
          target = notice.version
          void sync()
        }
      })
    }
    subscribe()
    return () => {
      active = false
      off?.()
      clearTimeout(timer)
    }
  }, [board.id, runtime.namespace, update])
  const working = runs.some((r) => ['RUNNING', 'WAITING_APPROVAL'].includes(r.status))
  useEffect(() => {
    if (!working && modal?.kind !== 'assign' && !chatDrafts.size && !props.notes.size) return
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [working, modal?.kind, chatDrafts, props.notes])

  async function command(cmd: BoardCommand, expectedVersion = board.version): Promise<View | null> {
    if (operation.current) return null
    operation.current = true
    setBusy(true)
    try {
      const response = await api.call('command', {
        id: board.id,
        expectedVersion,
        commandId: crypto.randomUUID(),
        ...cmd,
      })
      if (current.current.board.id !== response.board.id) return null
      update(response)
      void refreshRuns().catch(() => {})
      return response
    } catch (e) {
      report(e)
      try {
        update(await api.call('board', { id: board.id }))
      } catch {
        setBoardOffline(true)
      }
      return null
    } finally {
      setBusy(false)
      operation.current = false
    }
  }

  function go(next: Page) {
    setPage(next)
    setNavOpen(false)
    setDraw(false)
    setModal(null)
  }
  function inspect(id: string, next: Inspector = 'summary', trigger?: HTMLElement) {
    origin.current =
      trigger ?? (document.activeElement instanceof HTMLElement ? document.activeElement : null)
    go('team')
    setSelected(id)
    setTab(next)
    if (media('(width < 1140px)')) setDraw(true)
    else setInspector(true)
  }
  function showPanel(id: string) {
    setPanel(id)
    go('panel')
  }
  function message(to: string, quote?: string, full = false) {
    setDestination({ to, quote })
    setFeedTab('messages')
    if (full || page !== 'team') go('messages')
    else setDraw(false)
    setModal(null)
    setNavOpen(false)
    requestAnimationFrame(() => composer.current?.focus())
  }
  function assignment(t?: Task, role?: string) {
    if (review) {
      const assigned = role && board.tasks.find((task) => task.spec.agent === role)
      if (assigned) inspect(assigned.id, 'config')
      else setModal({ kind: 'new' })
      return
    }
    if (!library.roles.length) {
      toast('当前服务没有可动态指派的 Agent。', true)
      return
    }
    setNavOpen(false)
    setModal({ kind: 'assign', task: t?.id, role })
  }
  function enter(next: View) {
    update(next, true)
    setSelected(initialTask(next))
    setInspector(true)
    setTab('summary')
    setDestination({ to: 'atlas' })
    setFilter('all')
    setFeedTab('messages')
    setPanel(
      next.projections?.review ? '' : next.board.template === 'retail' ? 'plan' : (panels[0]?.id ?? ''),
    )
    setSession(undefined)
    setChatKey(newSessionId())
    go('team')
  }
  async function switchBoard(id: string) {
    try {
      if (id === board.id) {
        go('team')
        return
      }
      enter(await api.call('board', { id }))
    } catch (e) {
      report(e)
    }
  }
  function openFile(id: string) {
    setModal({ kind: 'artifact', id })
  }
  function openRun(id: string) {
    setModal({ kind: 'run', id })
  }
  function newSessionId() {
    return 's-' + crypto.randomUUID().slice(0, 12)
  }
  function resumeDraft(id: string) {
    setSession(sessions.includes(id) ? id : undefined)
    setChatKey(id)
    go('chat')
  }
  function openChat(id?: string) {
    setSession(id)
    setChatKey(id ?? newSessionId())
    go('chat')
  }
  return {
    ...props,
    board,
    health,
    setHealth,
    identity,
    setIdentity,
    demo,
    modelName,
    workspaceName,
    supply: view.projections?.replenishment,
    review,
    exercises,
    reworkable: view.reworkable ?? [],
    presets: catalog.presets ?? {},
    variables: view.variables,
    panels,
    workers,
    library,
    boards: catalog.boards,
    planners: catalog.planners ?? [],
    page,
    go,
    panel,
    showPanel,
    modal,
    setModal,
    focus,
    inspect,
    tab,
    setTab,
    rail,
    setRail,
    navOpen,
    setNavOpen,
    narrow,
    compact,
    inspector,
    inspectorOpen,
    setInspector,
    draw,
    setDraw,
    origin,
    navOrigin,
    composer,
    filter,
    setFilter,
    destination,
    setDestination,
    drafts,
    setDrafts,
    feedTab,
    setFeedTab,
    notice,
    toast,
    report,
    disconnected,
    runs,
    approvals,
    sessions,
    session,
    setSession,
    autoTeam,
    setAutoTeam,
    chatKey,
    chatDrafts,
    editDraft,
    resumeDraft,
    sessionIndex,
    sessionTitle,
    openChat,
    refreshRuns,
    busy,
    working,
    pending,
    label,
    addr,
    command,
    enter,
    switchBoard,
    openFile,
    openRun,
    assignment,
    message,
  }
}
export type Desk = ReturnType<typeof useWorkbench>
export const Context = createContext<Desk | null>(null)
export function useDesk() {
  const context = useContext(Context)
  if (!context) throw Error('Missing workbench')
  return context
}
