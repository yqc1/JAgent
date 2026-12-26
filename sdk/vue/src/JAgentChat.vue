<script setup lang="ts">
import { computed, ref, watch, nextTick, shallowRef, reactive } from 'vue'
import type { BeforeSend, ChatState } from './widget'
import type { SessionSummary, RunResult, Session, WorkerInfo, RecordReference } from '../../shared/protocol'
import { labelSession } from '../../shared/sessions'
import { useJAgent, type ComponentOptions } from './context'
import { JAgentError } from './client'
import { newId, stamp, useResource, useAction } from './state'
import Icon from './Icon.vue'
import Message from './Message.vue'
import Prose from './Prose.vue'
import JAgentRun from './JAgentRun.vue'
import portrait from './atlas.png'

const props = withDefaults(
  defineProps<
    ComponentOptions & {
      worker?: string
      workerLabel?: string
      model?: string
      models?: string[]
      sessionId?: string
      history?: boolean
      title?: string
      placeholder?: string
      suggestions?: string[]
      record?: RecordReference
      clearableRecord?: boolean
      beforeSend?: BeforeSend
      enterToSend?: boolean
    }
  >(),
  { history: true },
)
const emit = defineEmits<{
  'update:sessionId': [id: string]
  'update:worker': [worker: string]
  'update:model': [model: string]
  start: [runId: string, sessionId: string]
  complete: [result: RunResult, sessionId: string]
  unavailable: [id: string, status: number]
  clearRecord: []
  statusChange: [status: ChatState]
}>()
const client = useJAgent(props.client)
const recordKey = computed(() =>
  props.record ? JSON.stringify([props.worker, props.record.panelId, props.record.recordId]) : '',
)
const showHistory = computed(() => props.history && !props.record)
const session = ref((!props.record && props.sessionId) || newId('s')),
  saved = ref(!!props.sessionId && !props.record)
// Record questions are scoped to an in-memory thread and never mixed into general session history.
type LocalThread = { id: string; saved: boolean; run: string; submitted: string; pending: boolean }
const threads = new Map<string, LocalThread>()
const notes = reactive(new Map<string, Session['messages']>())
const recent = reactive(new Map<string, string[]>())
const recordQuestions = computed(() => recent.get(recordKey.value) ?? [])
const drafts = reactive(new Map<string, string>())
const draft = ref(''),
  search = ref(''),
  selected = ref(''),
  chosenModel = ref(props.model ?? '')
const showing = ref(false),
  limit = ref(40)
const input = ref<HTMLTextAreaElement>(),
  scroll = ref<HTMLElement>()
const run = ref(''),
  pending = ref(false),
  submitted = ref('')
const lastResult = shallowRef<RunResult>()
const { busy, perform, failure, reset } = useAction()
const locked = computed(() => busy.value || pending.value)
const waiting = ref(false)
const chatStatus = computed<ChatState>(() =>
  pending.value ? (waiting.value ? 'approval' : 'running') : busy.value ? 'sending' : 'idle',
)
watch(chatStatus, (value) => emit('statusChange', value))
watch(
  run,
  () => {
    waiting.value = false
  },
  { flush: 'sync' },
)
const {
  value: workers,
  error: workerError,
  refresh: loadWorkers,
} = useResource(
  (signal) =>
    props.worker ? Promise.resolve([] as WorkerInfo[]) : client.call('workers', undefined, { signal }),
  [() => props.worker],
)
const name = computed(() => props.worker || selected.value || workers.value?.[0]?.name || '')
const {
  value: index,
  error: indexError,
  refresh: loadIndex,
  loading: listing,
} = useResource(
  async (signal) => {
    if (!showHistory.value) return []
    let rows: SessionSummary[]
    try {
      rows = await client.call('summaries', undefined, { signal })
    } catch (e) {
      if (!(e instanceof JAgentError && e.status === 404)) throw e
      rows = (await client.call('sessions', undefined, { signal }))
        .reverse()
        .map((id) => ({ id, title: id, updated: 0, revision: 0, turns: 0 }))
    }
    return rows.map(labelSession)
  },
  [showHistory],
)
const {
  value: conversation,
  error,
  loading,
  refresh,
} = useResource(
  (signal) =>
    saved.value
      ? client.call('session', { id: session.value }, { signal })
      : Promise.resolve(undefined as Session | undefined),
  [session],
)
const title = computed(() => index.value?.find((s) => s.id === session.value)?.title)
const matches = computed(() => {
  const records = index.value ?? []
  const ids = new Set(records.map((item) => item.id))
  const unsent = Array.from(drafts)
    .reverse()
    .filter(([key, text]) => !ids.has(key) && !notes.has(key) && text.trim())
    .map(([id, text]) => ({ id, title: Array.from(text.trim()).slice(0, 56).join(''), updated: 0 }))
  return [...unsent, ...records].filter((s) =>
    (s.title + ' ' + s.id).toLowerCase().includes(search.value.trim().toLowerCase()),
  )
})
const messages = computed(() =>
  ((props.record ? notes.get(session.value) : conversation.value?.messages) ?? []).filter(
    (m) => ['USER', 'ASSISTANT'].includes(m.role) && m.text,
  ),
)
const quick = computed(() => props.suggestions ?? (props.record ? ['这张单还缺什么？'] : []))
watch(recordKey, (key, prev) => {
  threads.set(prev, {
    id: session.value,
    saved: saved.value,
    run: run.value,
    submitted: submitted.value,
    pending: pending.value,
  })
  const next = threads.get(key)
  const controlled = !key ? props.sessionId : undefined
  const target = controlled || next?.id || newId('s')
  open(target, controlled ? true : (next?.saved ?? false), false)
  if (key && !notes.has(target)) notes.set(target, [])
  if (next && next.id === target) {
    run.value = next.run
    submitted.value = next.submitted
    pending.value = next.pending
  }
})
if (props.record) notes.set(session.value, [])
watch(
  () => props.sessionId,
  (id) => {
    if (!props.record && id !== session.value) open(id || newId('s'), !!id, false)
  },
)
watch(
  () => props.model,
  (v) => (chosenModel.value = v ?? ''),
)
watch(
  draft,
  (text) => {
    if (text) drafts.set(session.value, text)
    else drafts.delete(session.value)
  },
  { flush: 'sync' },
)
watch(
  () => [messages.value.length, run.value, submitted.value],
  () => bottom(),
  { flush: 'post' },
)
function bottom() {
  void nextTick(() => {
    if (scroll.value) scroll.value.scrollTop = scroll.value.scrollHeight
  })
}
function open(id: string, persisted = true, notify = true) {
  showing.value = false
  if (id === session.value) return
  reset()
  run.value = submitted.value = ''
  lastResult.value = undefined
  pending.value = false
  saved.value = persisted
  session.value = id
  draft.value = drafts.get(id) ?? ''
  limit.value = 40
  if (props.record) notes.set(id, notes.get(id) ?? [])
  else if (notify) emit('update:sessionId', id)
  bottom()
}
function startNew() {
  if (locked.value) return
  if (!saved.value && !draft.value && !run.value && !messages.value.length) {
    showing.value = false
    input.value?.focus({ preventScroll: true })
    return
  }
  if (props.record) {
    notes.delete(session.value)
    drafts.delete(session.value)
    threads.delete(recordKey.value)
  }
  open(newId('s'), false)
}
function focus() {
  input.value?.focus({ preventScroll: true })
}
function suggest(value: string) {
  if (busy.value) return
  draft.value = value
  focus()
}
function ask(text: string) {
  if (locked.value || !text.trim()) return
  suggest(text)
  send()
}
function selectWorker(e: Event) {
  selected.value = (e.target as HTMLSelectElement).value
  emit('update:worker', selected.value)
}
function send() {
  if (!name.value || !draft.value.trim() || locked.value || loading.value || error.value) return
  let task = draft.value.trim()
  const id = session.value,
    worker = name.value
  const model = props.record ? undefined : chosenModel.value || undefined
  const record = props.record ? { panelId: props.record.panelId, recordId: props.record.recordId } : undefined
  void perform(
    async (signal) => {
      if (props.beforeSend) {
        const next = await props.beforeSend({
          text: task,
          worker,
          record: record && { ...record },
          model,
          signal,
        })
        if (signal.aborted || next === false) return
        if (typeof next === 'string') task = next.trim()
        if (!task || task.length > 128000) throw new JAgentError('消息需在 1 到 128000 个字符之间')
      }
      if (signal.aborted || session.value !== id) return
      return client.call(
        'start',
        { worker, session: record ? undefined : id, record, model, task },
        { signal },
      )
    },
    (result) => {
      if (!result) {
        focus()
        return
      }
      run.value = result.id
      lastResult.value = undefined
      submitted.value = task
      draft.value = ''
      pending.value = true
      if (!record) emit('update:sessionId', id)
      emit('start', result.id, id)
    },
  )
}
function finished(result: RunResult) {
  if (result.id !== run.value || !pending.value) return
  lastResult.value = result
  const id = session.value
  if (props.record && result.status === 'SUCCEEDED') {
    if (props.history && recordKey.value) {
      const question = submitted.value
      recent.set(
        recordKey.value,
        [question, ...recordQuestions.value.filter((t) => t !== question)].slice(0, 6),
      )
    }
    const history = notes.get(id) ?? []
    history.push({ role: 'USER', text: submitted.value }, { role: 'ASSISTANT', text: result.text })
    notes.set(id, history.slice(-80))
    submitted.value = run.value = ''
    pending.value = false
    bottom()
  } else if (result.status === 'SUCCEEDED') {
    saved.value = true
    void loadIndex()
    void refresh().then(() => {
      if (session.value !== id || run.value !== result.id) return
      if (conversation.value?.messages.length) {
        submitted.value = run.value = ''
      }
      pending.value = false
      bottom()
    })
  } else pending.value = false
  emit('complete', result, id)
}
function unavailable(id: string, status: number) {
  if (run.value !== id) return
  pending.value = false
  if (!draft.value && submitted.value) draft.value = submitted.value
  emit('unavailable', id, status)
}
function fork() {
  if (locked.value || !messages.value.length) return
  const destination = newId('fork')
  void perform(
    (signal) => client.call('fork', { id: session.value, destination }, { signal }),
    (result) => {
      open(result.session)
      void loadIndex()
    },
  )
}
function toggle() {
  showing.value = !showing.value
  if (showing.value) void loadIndex(true)
}
function handleKeys(e: KeyboardEvent) {
  if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229) return
  if (e.ctrlKey || e.metaKey || (props.enterToSend && !e.shiftKey && !e.altKey)) {
    e.preventDefault()
    if (!e.repeat) send()
  }
}
defineExpose({
  focus,
  newSession: startNew,
  refresh: async () => {
    await Promise.all([loadIndex(), refresh()])
  },
  setDraft: suggest,
})
</script>
<template>
  <section class="jg-kit jg-page jg-chat" :data-theme="theme" aria-label="智能会话">
    <div class="jg-toolbar">
      <slot name="identity" :session-id="session" :status="chatStatus"
        ><img class="jg-avatar" :src="portrait" width="30" height="30" alt="" />
        <div class="jg-grow jg-clip">
          <h2 class="jg-title jg-clip" :title="title">{{ title || props.title || '新会话' }}</h2>
          <span v-if="saved" class="jg-note"
            >{{ messages.filter((m) => m.role === 'USER').length }} 轮对话</span
          >
        </div>
      </slot>
      <slot name="toolbar" :session-id="session" />
      <template v-if="showHistory">
        <button
          v-if="messages.length"
          type="button"
          class="jg-btn jg-icon-btn"
          aria-label="创建会话分支"
          title="创建会话分支"
          :disabled="locked"
          @click="fork"
        >
          <Icon name="branch" />
        </button>
        <button
          type="button"
          class="jg-btn jg-icon-btn"
          title="历史会话"
          aria-label="历史会话"
          :aria-expanded="showing"
          :disabled="locked"
          @click="toggle"
        >
          <Icon name="clock" />
        </button>
        <button
          type="button"
          class="jg-btn jg-icon-btn"
          title="新建会话"
          aria-label="新建会话"
          :disabled="locked"
          @click="startNew"
        >
          <Icon name="new" />
        </button>
      </template>
      <slot name="toolbar-end" :session-id="session" :status="chatStatus" :recent="recordQuestions" />
    </div>
    <div v-if="record && !$slots.context" class="jg-record" aria-label="当前单据">
      <Icon name="blocks" :size="16" /><strong class="jg-grow"
        >{{ record.recordId }} {{ record.title ? '· ' + record.title : '' }}</strong
      >
      <span class="jg-note">只核对本单</span>
      <button
        v-if="clearableRecord"
        type="button"
        class="jg-btn jg-icon-btn"
        aria-label="解除单据关联"
        title="解除单据关联"
        :disabled="locked"
        @click="emit('clearRecord')"
      >
        <Icon name="close" />
      </button>
    </div>
    <div v-if="showHistory && showing" class="jg-list jg-history">
      <input
        v-model="search"
        class="jg-input"
        aria-label="查找会话"
        type="search"
        placeholder="按标题或编号搜索"
        @keydown.esc.stop="showing = false"
      />
      <Message
        :loading="listing"
        :error="indexError"
        :empty="!matches.length ? '没有匹配的会话' : ''"
        @retry="loadIndex()"
      />

      <button
        v-for="s in matches"
        :key="s.id"
        class="jg-item"
        type="button"
        :aria-pressed="s.id === session"
        @click="open(s.id, !!index?.some((r) => r.id === s.id))"
      >
        <span class="jg-row"
          ><span class="jg-clip jg-grow">{{ s.title }}</span
          ><span v-if="drafts.has(s.id)" class="jg-pill">草稿</span
          ><span class="jg-note">{{ stamp(s.updated) }}</span></span
        >
      </button>
    </div>
    <Message :error="workerError" @retry="loadWorkers()" />
    <Message :error="error" :loading="loading && !conversation && !run" @retry="refresh()" />
    <div ref="scroll" class="jg-scroll" role="log" aria-label="对话记录" aria-relevant="additions">
      <div v-if="!messages.length && !run && !loading && !error" class="jg-welcome">
        <slot name="empty" :suggest="suggest" :ask="ask">
          <div class="jg-spark"><Icon name="spark" :size="24" /></div>
          <h3>{{ title || props.title || '今天想处理什么？' }}</h3>
          <div v-if="quick.length" class="jg-row jg-wrap">
            <button v-for="q in quick" :key="q" type="button" class="jg-btn jg-stroke" @click="suggest(q)">
              {{ q }}
            </button>
          </div>
        </slot>
      </div>
      <button v-if="messages.length > limit" type="button" class="jg-btn" @click="limit += 40">
        更早的消息
      </button>
      <div
        v-for="(m, i) in messages.slice(-limit)"
        :key="[session, messages.length - Math.min(limit, messages.length) + i].join('-')"
        :class="m.role === 'USER' ? 'jg-bubble' : 'jg-answer'"
      >
        <slot name="message" :message="m" :last="!run && i === Math.min(limit, messages.length) - 1">
          <template v-if="m.role === 'USER'">{{ m.text }}</template>
          <Prose v-else :text="m.text" controls />
        </slot>
      </div>
      <div v-if="submitted" class="jg-bubble">{{ submitted }}</div>
      <JAgentRun
        v-if="run"
        :key="run"
        :client="client"
        :run-id="run"
        compact
        @change="(view) => (waiting = view.run.approvals.length > 0)"
        @complete="finished"
        @unavailable="unavailable"
      >
        <template v-if="$slots.approval" #approval="payload"
          ><slot name="approval" v-bind="payload"
        /></template>
      </JAgentRun>
      <button
        v-if="lastResult && lastResult.status !== 'SUCCEEDED' && submitted && !draft"
        type="button"
        class="jg-btn jg-soft"
        @click="suggest(submitted)"
      >
        将问题放回输入框
      </button>
    </div>
    <Message :error="failure" />
    <slot name="actions" :session-id="session" :suggest="suggest" :status="chatStatus" />
    <div class="jg-composer">
      <textarea
        ref="input"
        v-model="draft"
        rows="3"
        class="jg-plain"
        aria-label="会话输入"
        :placeholder="placeholder || '输入任务，Ctrl / ⌘ + Enter 发送'"
        maxlength="128000"
        :disabled="busy"
        @keydown="handleKeys"
      />
      <div class="jg-row jg-wrap">
        <slot name="context" :locked="locked" />
        <select
          v-if="!worker && workers?.length"
          class="jg-select jg-picker"
          aria-label="选择角色"
          :value="name"
          :disabled="locked"
          @change="selectWorker"
        >
          <option v-for="w in workers" :key="w.name" :value="w.name">{{ w.name }}</option>
        </select>
        <span v-else-if="!record || !$slots.context" class="jg-note" :title="name">{{
          (name && workerLabel) || name || (workers ? '暂无可用角色' : '正在加载角色')
        }}</span>
        <select
          v-if="models?.length && !record"
          v-model="chosenModel"
          class="jg-select jg-picker"
          :disabled="locked"
          aria-label="会话模型"
          @change="emit('update:model', chosenModel)"
        >
          <option value="">默认模型</option>
          <option v-for="m in models" :key="m" :value="m">{{ m }}</option>
        </select>
        <span v-else-if="model && !record" class="jg-note">{{ model }}</span>
        <slot name="composer" :suggest="suggest" :status="chatStatus" :session-id="session" />
        <span class="jg-grow" />
        <button
          type="button"
          class="jg-btn jg-primary jg-send"
          title="发送"
          aria-label="发送"
          :disabled="locked || !name || !draft.trim() || loading || !!error"
          @click="send"
        >
          <Icon name="send" :size="19" />
        </button>
      </div>
    </div>
  </section>
</template>
