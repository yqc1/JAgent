import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type {
  BoardCommand,
  Catalog,
  RecordReference,
  ReviewProjection,
  ReviewChange,
  ReworkPlan,
  TeamPlan,
  View,
} from '../../shared/protocol'
import { isPendingQuestion } from '../../shared/questions'
import { useJAgent, type ComponentOptions } from './context'
import { planCommand, planTitle } from '../../shared/plan'
import { errorText, newId } from './state'

export interface TeamReviewProps extends ComponentOptions {
  record: RecordReference
  preset: string
  goal: string
  boardId?: string
  title?: string
  locale?: 'zh' | 'en'
  showWorkspace?: boolean
  allowRework?: boolean
  /** Optional task icons in plan order. */
  icons?: string[]
  /** Wording for choosing a value while reading its evidence. */
  choiceLabel?: string
  /** Allow picking individual draft fields. Delivery acceptance still covers the complete version. */
  selectable?: boolean
  undoDraft?: (record: RecordReference, changes: readonly ReviewChange[]) => boolean
  /** A local host callback, separate from approving the team's delivery. No server write is implied. */
  fillDraft?: (
    record: RecordReference,
    review: ReviewProjection,
    selected: readonly ReviewChange[],
  ) => boolean
}
type Events = {
  bound: (id: string) => void
  changed: (view: View) => void
}
export function useTeamReview(props: Readonly<TeamReviewProps>, events: Events) {
  const client = useJAgent(props.client)
  const id = ref(''),
    draft = ref<TeamPlan>(),
    view = shallowRef<View>(),
    catalog = shallowRef<Catalog>()
  const busy = ref(false),
    problem = ref(''),
    reconnecting = ref(false)
  const impact = shallowRef<ReworkPlan>()
  const board = computed(() => view.value?.board)
  const review = computed(() => view.value?.projections?.review)
  const tasks = computed(() => board.value?.tasks ?? [])
  const final = computed(() => tasks.value.at(-1))
  const question = computed(() => {
    const last = final.value
    if (last?.status !== 'waiting') return
    const snapshot = board.value
    if (!snapshot) return
    return snapshot.messages.findLast(
      (m) => m.to === 'me' && m.from.id === last.id && isPendingQuestion(snapshot, m),
    )
  })
  const en = computed(() => props.locale === 'en')
  let current: AbortController | undefined
  let stop: () => void = () => {}
  let poll: ReturnType<typeof setInterval> | undefined
  let refreshing: Promise<void> | undefined
  let wanted = 0
  function cleanup() {
    current?.abort()
    stop()
    clearInterval(poll)
    refreshing = undefined
    wanted = 0
  }
  onScopeDispose(cleanup)
  function accept(next: View) {
    if (next.board.id !== id.value) throw Error(en.value ? 'Unexpected board' : '任务板编号不匹配')
    if (next.board.version < (board.value?.version ?? -1)) return
    // External versions can change while the board itself is parked.
    if (
      next.board.version === board.value?.version &&
      next.projections?.review?.revision === review.value?.revision &&
      next.projections?.review?.submitted === review.value?.submitted
    )
      return
    const projection = next.projections?.review
    if (
      next.board.preset !== props.preset ||
      (next.board.binding &&
        (next.board.binding.recordId !== props.record.recordId ||
          next.board.binding.panelId !== props.record.panelId)) ||
      !projection ||
      projection.panelId !== props.record.panelId ||
      projection.recordId !== props.record.recordId ||
      !Array.isArray(projection.sources) ||
      projection.sources.some((source) => source.recordId !== props.record.recordId)
    ) {
      throw Error(en.value ? 'Record and team do not match' : '任务板与当前单据不匹配')
    }
    if (
      projection.changes &&
      (!Array.isArray(projection.changes) ||
        projection.changes.some(
          (c) =>
            !c ||
            typeof c.field !== 'string' ||
            typeof c.label !== 'string' ||
            typeof c.before !== 'string' ||
            typeof c.after !== 'string',
        ) ||
        new Set(projection.changes.map((c) => c.field)).size !== projection.changes.length)
    ) {
      throw Error(en.value ? 'Invalid draft patch' : '业务字段变更无效')
    }
    if (next.board.tasks.length) draft.value = undefined
    view.value = next
    events.changed(next)
  }
  async function sync(signal: AbortSignal) {
    if (signal.aborted || !id.value) return
    if (refreshing) return refreshing
    refreshing = (async () => {
      try {
        do {
          const target = wanted
          const snapshot = await client.call('board', { id: id.value }, { signal })
          if (signal.aborted) return
          accept(snapshot)
          reconnecting.value = false
          if (wanted === target) break
        } while (!signal.aborted)
      } catch (e) {
        if (!signal.aborted) {
          reconnecting.value = true
          if (!board.value) problem.value = errorText(e)
        }
      } finally {
        if (!signal.aborted) refreshing = undefined
      }
    })()
    return refreshing
  }
  function track(signal: AbortSignal) {
    stop()
    clearInterval(poll)
    stop = client.watch('boards', id.value, board.value?.version ?? 0, (n) => {
      if (signal.aborted) return
      if ('version' in n) {
        wanted = Math.max(wanted, n.version)
        if (wanted > (board.value?.version ?? -1)) void sync(signal)
      } else if ('gap' in n || 'error' in n) void sync(signal)
    })
    let sinceCheck = Date.now()
    poll = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return
      const active = tasks.value.some((t) => ['active', 'blocked'].includes(t.status))
      const parked = tasks.value.some((t) => ['waiting', 'review'].includes(t.status))
      if (reconnecting.value || active || (parked && Date.now() - sinceCheck >= 30000)) {
        sinceCheck = Date.now()
        void sync(signal)
      }
    }, 3500)
  }
  function fail(e: unknown) {
    problem.value = en.value
      ? 'Could not update this review. Refresh and check the latest state.'
      : errorText(e)
  }
  async function run(fn: (signal: AbortSignal) => Promise<void>) {
    if (busy.value || !current || current.signal.aborted) return false
    const signal = current.signal
    busy.value = true
    problem.value = ''
    try {
      await fn(signal)
      return !signal.aborted
    } catch (e) {
      if (!signal.aborted) {
        fail(e)
        if (id.value) await sync(signal)
      }
      return false
    } finally {
      if (!signal.aborted) busy.value = false
    }
  }
  async function load() {
    cleanup()
    const signal = (current = new AbortController()).signal
    id.value = props.boardId ?? ''
    view.value = undefined
    draft.value = undefined
    impact.value = undefined
    catalog.value = undefined
    busy.value = true
    problem.value = ''
    reconnecting.value = false
    try {
      // The authorized host directory, never localStorage, owns the record-to-board association.
      const directory = await client.call('boards', undefined, { signal })
      if (signal.aborted) return
      catalog.value = directory
      if (!id.value) {
        const matches = directory.boards.filter(
          (entry) =>
            entry.preset === props.preset &&
            entry.binding?.panelId === props.record.panelId &&
            entry.binding.recordId === props.record.recordId,
        )
        if (matches.length > 1)
          throw Error(en.value ? 'Multiple reviews for this record' : '当前单据有多份复核，请指定任务板')
        id.value = matches[0]?.id ?? ''
      }
      if (id.value) {
        const snapshot = await client.call('board', { id: id.value }, { signal })
        if (signal.aborted) return
        accept(snapshot)
        if (id.value !== props.boardId) events.bound(id.value)
        track(signal)
        if (snapshot.board.tasks.length) return
      }
      // A network interruption can leave a board created but not yet dispatched.
      const plan = await client.call(
        'plan',
        {
          record: props.record,
          goal: props.goal,
          ...(id.value ? { boardId: id.value } : { preset: props.preset }),
        },
        { signal },
      )
      if (!signal.aborted && !tasks.value.length) draft.value = plan
    } catch (e) {
      if (!signal.aborted) fail(e)
    } finally {
      if (!signal.aborted) busy.value = false
    }
  }
  watch([() => props.record.panelId, () => props.record.recordId, () => props.preset], load, {
    immediate: true,
  })
  watch(
    () => props.boardId,
    (value) => {
      if ((value ?? '') !== id.value) void load()
    },
  )
  async function command(cmd: BoardCommand, version = board.value?.version) {
    if (!id.value || !version) return false
    const commandId = newId('cmd')
    return run(async (signal) => {
      const next = await client.call(
        'command',
        { id: id.value, commandId, expectedVersion: version, ...cmd },
        { signal },
      )
      if (!signal.aborted) accept(next)
    })
  }
  async function launch() {
    const plan = draft.value
    if (!plan || busy.value) return
    const key = id.value || newId('review')
    await run(async (signal) => {
      if (!id.value) {
        const created = await client.call(
          'create',
          { id: key, title: props.title || planTitle(plan.goal), template: 'blank', preset: props.preset },
          { signal },
        )
        if (signal.aborted) return
        // Another tab may have won the race. Adopt the server id after validating the projection.
        id.value = created.board.id
        accept(created)
        events.bound(id.value)
        track(signal)
      }
      if (tasks.value.length) return
      const next = await client.call(
        'command',
        {
          id: id.value,
          expectedVersion: plan.expectedVersion,
          commandId: newId('cmd'),
          ...planCommand(plan, true),
        },
        { signal },
      )
      if (!signal.aborted) accept(next)
    })
  }
  async function resume(taskId: string) {
    const task = tasks.value.find((t) => t.id === taskId)
    if (!task || task.managed || !['failed', 'paused', 'stopped'].includes(task.status)) return false
    const allowed = catalog.value?.library.tools
    if (
      !allowed ||
      !task.spec.tools.every((name) =>
        allowed.some((t) => t.id === name && ['READ', 'DRAFT'].includes(t.risk)),
      )
    )
      return false
    return command({ type: task.status === 'paused' ? 'resume' : 'retry', input: { task: task.id } })
  }
  async function answer(value: string) {
    const q = question.value
    if (
      !q ||
      review.value?.staleTasks?.length ||
      !review.value?.sources.some((s) => (s.value ?? s.project) === value)
    )
      return false
    return command({ type: 'post', input: { to: q.from.id, kind: 'reply', quote: q.id, text: value } })
  }
  async function inspect(task: string) {
    impact.value = undefined
    return run(async (signal) => {
      const result = await client.call('impact', { id: id.value, task }, { signal })
      if (!signal.aborted && result.boardId === id.value && result.root === task) impact.value = result
    })
  }
  async function rework(feedback: string) {
    const plan = impact.value
    if (!plan || plan.expectedVersion !== board.value?.version || !feedback.trim()) return false
    return command(
      { type: 'rework', input: { task: plan.root, feedback: feedback.trim(), rerun: plan.rerun } },
      plan.expectedVersion,
    )
  }
  async function approve() {
    const t = final.value
    if (!t || t.status !== 'review' || !t.output || review.value?.staleTasks?.length) return false
    return command({ type: 'review', input: { task: t.id, file: t.output, verdict: 'pass' } })
  }
  return {
    id,
    draft,
    view,
    board,
    catalog,
    review,
    tasks,
    final,
    question,
    impact,
    busy,
    problem,
    reconnecting,
    load,
    launch,
    resume,
    inspect,
    rework,
    answer,
    approve,
  }
}
