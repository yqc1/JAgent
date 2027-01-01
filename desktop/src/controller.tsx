import type { PermissionLevel } from '../shared/permissions'
import { useKnowledgeDesk } from './knowledge/desk'
import { labelSession } from '../../sdk/shared/sessions'
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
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
import { assignments, providers, specialties, type Provider } from '../shared/models'
import { errorText } from './ui'
import { roleLabel, taskBy, type Destination, type Draft } from './model'

import { employeeRoute, protectDraft } from '../shared/employee-route'
import { loadEmployees, useRoster } from './web/roster'
import type { Employee, EmployeeIdea } from '../shared/employees'
import type { WebEmployee, WebMode } from '../shared/web-employee'

export type Page =
  'employees' | 'team' | 'messages' | 'chat' | 'panel' | 'inbox' | 'agents' | 'history' | 'knowledge'
export type Inspector = 'summary' | 'config' | 'messages'
export type Overlay =
  | {
      kind: 'new' | 'search' | 'settings' | 'models' | 'roster' | 'templates'
    }
  | { kind: 'local'; chatKey?: string }
  | { kind: 'assign'; task?: string; role?: string; preset?: number }
  | {
      kind: 'web'
      mode?: WebMode
      employee?: WebEmployee
      replace?: WebEmployee
      addresses?: Partial<Record<'source' | 'target', string>>
      text?: string
      chatKey?: string
    }
  | { kind: 'person'; person?: Employee; idea?: EmployeeIdea; chatKey?: string; sourceText?: string }
  | { kind: 'artifact'; id: string }
  | { kind: 'run'; id: string }
  | { kind: 'review' | 'rework'; task: string }
  | { kind: 'teamPlan'; goal?: string }
  | { kind: 'recordPlan'; record: import('../shared/contracts').RecordReference }
export type ChatNote = {
  text: string
  worker: string
  model: string
  solo?: boolean
  localOnly?: boolean
}
type SentMessage = {
  request: ChatNote
  run?: string
  access?: PermissionLevel
  before?: number
  usedKnowledge?: boolean
}
export interface Props {
  notes: Map<string, Map<string, ChatNote>>
  runtime: Runtime & { arrivalKey?: string }
  theme: Appearance
  mode: Appearance | 'system'
  setMode: (mode: Appearance | 'system') => void
  connect: (kind: ConnectionKind) => Promise<void>
  connected: (runtime: Runtime) => void
}
type Initial = {
  employees: Awaited<ReturnType<typeof loadEmployees>>
  health: BackendHealth
  catalog: Catalog
  panels: Panel[]
  workers: WorkerInfo[]
  view: View
}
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
  const [health, catalog, panels, workers, employees] = await Promise.all([
    api.call('health'),
    api.call('boards'),
    api.call('panels'),
    api.call('workers'),
    loadEmployees(runtime),
  ])
  const last = localStorage.getItem('active:' + runtime.namespace)
  const existing = catalog.boards.find((b) => b.id === last) ?? catalog.boards[0]
  const view = existing
    ? await api.call('board', { id: existing.id })
    : await api.call('create', {
        id: 'welcome',
        title: '我的协作任务',
        template: 'blank',
      })
  const ready = existing ? catalog : await api.call('boards')
  if (runtime.localTasks) {
    const meta: Record<string, [string, string]> = {
      assistant: [assignments.assistant, '文件与工具'],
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
    employees,
    catalog: ready,
    workers,
    view,
    panels,
  }
}

function initialTask(view: View) {
  if (view.projections?.review) return view.board.tasks.at(-1)?.id ?? ''
  return (
    (view.board.tasks.find((t) => ['waiting', 'review', 'queued'].includes(t.status)) ?? view.board.tasks[0])
      ?.id ?? ''
  )
}
type CrewMotion = 'system' | 'on' | 'off'

function useCrewMotion() {
  const reduced = useMedia('(prefers-reduced-motion: reduce)')
  const [preference, set] = useState<CrewMotion>(() => {
    const saved = localStorage.getItem('crew-motion')
    return saved === 'on' || saved === 'off' ? saved : 'system'
  })
  function change(next: CrewMotion) {
    set(next)
    localStorage.setItem('crew-motion', next)
  }
  return { preference, change, enabled: preference === 'system' ? !reduced : preference === 'on' }
}

export function useWorkbench(props: Props, initial: Initial) {
  const crewMotion = useCrewMotion()
  const { runtime } = props
  const roster = useRoster(runtime, initial.employees)
  const refreshRoster = roster.refresh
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
  const workspaceName = health.backend?.workspace || runtime.name
  function modelName(alias: string) {
    const binding = health.backend?.models.find((m) => m.alias === alias)
    const label = runtime.modelLabels?.[alias]
    if (binding && label && label !== binding.model) return label + ' · ' + binding.model
    return binding ? binding.model : alias
  }
  function modelDetails(alias: string) {
    const model = health.backend?.models.find((item) => item.alias === alias)
    if (!model) return { icon: 'cube' }
    const name = runtime.modelLabels?.[alias] || model.model
    const provider = Object.hasOwn(providers, model.provider)
      ? providers[model.provider as Provider].title
      : model.provider
    const note = name === model.model ? provider : model.model
    return { icon: model.provider === 'llama' ? 'monitor' : 'cube', name, note }
  }
  const [view, setView] = useState(initial.view)
  const board = view.board
  const [catalog, setCatalog] = useState(initial.catalog)
  const review = view.projections?.review
  const scoped = (catalog.presets?.blank ?? []).filter((p) => p.roles?.length)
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
    if (runtime.arrivalKey) return 'chat'
    const last = localStorage.getItem('personal-page:' + runtime.namespace)
    return board.tasks.length && last === 'team' ? 'team' : 'chat'
  })
  useEffect(() => {
    if (page === 'employees' || page === 'knowledge') void refreshRoster()
  }, [page, refreshRoster])
  useEffect(() => {
    if (runtime.personal && (page === 'chat' || page === 'team'))
      localStorage.setItem('personal-page:' + runtime.namespace, page)
  }, [runtime.personal, runtime.namespace, page])
  const [panel, setPanel] = useState(review ? '' : (panels[0]?.id ?? ''))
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
  const [selectedSession, setSession] = useState<string>()
  const autoKey = 'autoTeam:' + (runtime.rosterNamespace ?? runtime.namespace)
  const [autoTeam, setAutoTeam] = useState(() => localStorage.getItem(autoKey) !== 'off')
  useEffect(() => {
    if (runtime.personal) localStorage.setItem(autoKey, autoTeam ? 'on' : 'off')
  }, [autoKey, autoTeam, runtime.personal])
  const [chatKey, setChatKey] = useState(() => runtime.arrivalKey ?? newSessionId())
  const session = selectedSession ?? (sessions.includes(chatKey) ? chatKey : undefined)
  const knowledge = useKnowledgeDesk(runtime, page, go, session ?? chatKey)
  const [chatDrafts, setChatDrafts] = useState(
    () => props.notes.get(runtime.namespace) ?? new Map<string, ChatNote>(),
  )
  const { entries, people, damaged } = roster
  const personal = !!runtime.personal
  const protect = useCallback(
    (note: ChatNote) => {
      if (note.localOnly || !note.text) return note
      const route = employeeRoute(personal ? { entries, people, damaged } : undefined, note.text, {
        auto: autoTeam,
        solo: !!note.solo,
        allowModel: false,
      })
      return protectDraft(route) ? { ...note, localOnly: true } : note
    },
    [personal, entries, people, damaged, autoTeam],
  )
  // A new recipe can turn any open draft into local business data even without typing.
  // Reclassify background drafts as well, before any other window can reuse their text.
  useLayoutEffect(() => {
    setChatDrafts((prev) => {
      let next = prev
      for (const [key, note] of prev) {
        const guarded = protect(note)
        if (guarded === note) continue
        if (next === prev) next = new Map(prev)
        next.set(key, guarded)
      }
      return next
    })
  }, [protect])
  const editDraft = useCallback(
    (key: string, value: ChatNote, expected?: ChatNote | null) => {
      setChatDrafts((prev) => {
        if (expected === null ? prev.has(key) : expected && prev.get(key) !== expected) return prev
        const next = new Map(prev)
        if (value.text.length) next.set(key, protect(value))
        else next.delete(key)
        return next
      })
    },
    [protect],
  )
  const [sent, setSent] = useState(new Map<string, SentMessage>())
  useLayoutEffect(() => {
    // Switching workspaces restarts the service. Carry only editable text, never stale run IDs.
    const drafts = new Map(chatDrafts)
    for (const [key, flight] of sent) {
      if (!flight.run || drafts.has(key)) continue
      const run = runs.find((r) => r.id === flight.run)
      if (run && !['SUCCEEDED', 'RUNNING', 'WAITING_APPROVAL'].includes(run.status))
        drafts.set(key, protect(flight.request))
    }
    if (drafts.size) props.notes.set(runtime.namespace, drafts)
    else props.notes.delete(runtime.namespace)
  }, [chatDrafts, sent, runs, protect, props.notes, runtime.namespace])
  // The server commits a new session only on success. Keep first turns reachable during
  // execution, on cancellation and on failure, even after the user navigates away.
  const pendingChats = [...new Set([...sent.keys(), ...chatDrafts.keys()])]
    .filter((key) => !sessions.includes(key))
    .map((key) => {
      const draft = chatDrafts.get(key)
      const flight = sent.get(key)
      const run = flight?.run && runs.find((r) => r.id === flight.run)
      const executing = flight && (!run || ['RUNNING', 'WAITING_APPROVAL'].includes(run.status))
      const note = draft ?? flight!.request
      const title = note.localOnly
        ? '本机草稿'
        : note.text.trim().split('\n', 1)[0].slice(0, 100) || '继续编辑'
      const label = executing
        ? '进行中'
        : draft
          ? '草稿'
          : run && run.status === 'SUCCEEDED'
            ? '已完成'
            : '可重编'
      return { key, title, label }
    })
  const markSent = useCallback((key: string, message: SentMessage) => {
    setSent((prev) => new Map(prev).set(key, message))
  }, [])
  const keepSolo = useCallback((key: string, run: string) => {
    setSent((prev) => {
      const flight = prev.get(key)
      if (!flight || flight.run !== run) return prev
      return new Map(prev).set(key, { ...flight, request: { ...flight.request, solo: true } })
    })
  }, [])
  const clearSent = useCallback((key: string, run?: string) => {
    setSent((prev) => {
      if (!prev.has(key) || prev.get(key)?.run !== run) return prev
      const next = new Map(prev)
      next.delete(key)
      return next
    })
  }, [])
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
  const dismissToast = useCallback((text: string) => {
    setNotice((notice) => (notice?.text === text ? null : notice))
  }, [])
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
  const refreshRuns = useCallback(
    async (background = false) => {
      const generation = ++refreshGeneration.current
      const list = await api.call('runs')
      if (generation !== refreshGeneration.current) return
      setRuns(list)
      const signature = list.map((r) => r.id + ':' + r.status).join(',')
      if (
        background &&
        signature === lastIndex.current.signature &&
        Date.now() - lastIndex.current.updated < 15000
      )
        return
      const [index, summary] = await Promise.all([
        // Older Java hosts expose just session identifiers.
        api.call('summaries').catch(async () => {
          const ids = await api.call('sessions')
          return ids.toReversed().map((id) => ({ id, title: id, revision: 0, updated: 0, turns: 0 }))
        }),
        api.call('boards').catch(() => undefined),
        refreshRoster(),
      ])
      if (generation !== refreshGeneration.current) return
      lastIndex.current = { updated: Date.now(), signature }
      setSessionIndex(index.map(labelSession))
      if (summary)
        setCatalog((c) => {
          // Keep labels from the personal workspace. An active board event can be newer than this snapshot.
          const byId = new Map(c.boards.map((info) => [info.id, info]))
          for (const info of summary.boards) {
            if ((byId.get(info.id)?.version ?? -1) < info.version) byId.set(info.id, info)
          }
          return { ...c, boards: [...byId.values()] }
        })
    },
    [refreshRoster],
  )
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
    if (
      !working &&
      modal?.kind !== 'assign' &&
      modal?.kind !== 'web' &&
      modal?.kind !== 'person' &&
      !chatDrafts.size &&
      !props.notes.size
    )
      return
    const guard = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [working, modal?.kind, chatDrafts, props.notes])

  async function command(cmd: BoardCommand, expectedVersion = board.version): Promise<View | null> {
    if (operation.current || current.current.board.id !== board.id) return null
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
    boardRequest.current++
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
    setPanel(next.projections?.review ? '' : (panels[0]?.id ?? ''))
    setSession(undefined)
    setChatKey(newSessionId())
    go('team')
  }
  const boardRequest = useRef(0)
  async function switchBoard(id: string) {
    const ticket = ++boardRequest.current
    try {
      if (id === board.id) {
        go('team')
        return
      }
      const next = await api.call('board', { id })
      if (ticket === boardRequest.current) enter(next)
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
  function switchFolder(next: Runtime, note?: ChatNote) {
    if (
      !note?.text.trim() ||
      note.localOnly ||
      next.namespace === runtime.namespace ||
      !runtime.rosterNamespace ||
      next.rosterNamespace !== runtime.rosterNamespace
    )
      return props.connected(next)
    const id = newSessionId()
    const drafts = new Map(props.notes.get(next.namespace))
    drafts.set(id, { ...note, worker: 'assistant', model: next.modelLabels?.[note.model] ? note.model : '' })
    props.notes.set(next.namespace, drafts)
    const destination = { ...next, arrivalKey: id }
    props.connected(destination)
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
    crewMotion,
    switchFolder,
    roster,
    board,
    health,
    setHealth,
    identity,
    setIdentity,
    modelName,
    modelDetails,
    workspaceName,
    supply: view.projections?.replenishment,
    review,
    reworkable: view.reworkable ?? [],
    variables: view.variables,
    panels,
    workers,
    library,
    boards: catalog.boards,
    planners: catalog.planners ?? [],
    page,
    knowledge,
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
    dismissToast,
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
    pendingChats,
    sent,
    markSent,
    keepSolo,
    clearSent,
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
