<script setup lang="ts">
import { computed, reactive, ref, watch, nextTick, useId } from 'vue'
import type { Address, Board, Post, BoardCommand, Role } from '../../shared/protocol'
import { isPendingQuestion } from '../../shared/questions'
import {
  archivedOptions,
  assigned,
  assignmentTitle,
  canAttach,
  current,
  destinationFor,
  draftKey,
  expiredDestination,
  taskBy,
  type Destination,
  type Draft,
  type SavedDraft,
} from '../../shared/messages'
import { audienceChanges, broadcastAudience, draftAudience, type Recipient } from '../../shared/broadcast'
import BroadcastAudience from './BroadcastAudience.vue'
import Icon from './Icon.vue'
import Prose from './Prose.vue'
import { stamp } from './state'
const props = defineProps<{ board: Board; busy: boolean; roles: Role[] }>()
const emit = defineEmits<{ post: [command: BoardCommand, done: () => void] }>()
const group = useId()
const answers = reactive<Record<string, string>>({})
const editor = ref<HTMLTextAreaElement>(),
  feed = ref<HTMLElement>()
// This component is keyed by board and never shares drafts with another instance.
const destination = ref<Destination>({ to: 'all' })
const drafts = reactive<Record<string, SavedDraft>>({})
const to = computed(() => destination.value.to)
const key = computed(() => draftKey('vue', props.board, destination.value))
const entry = computed(() => drafts[key.value])
const draft = computed<Draft>(
  () =>
    entry.value?.draft ?? {
      text: '',
      kind: destination.value.quote ? 'reply' : to.value === 'all' ? 'broadcast' : 'message',
    },
)
const posts = computed(() => new Map(props.board.messages.map((m) => [m.id, m])))
const original = computed(() => posts.value.get(destination.value.quote ?? ''))
const expired = computed(() => expiredDestination(props.board, destination.value))
const archived = computed(() => archivedOptions('vue', props.board, drafts, destination.value))
const selected = computed({
  get: () => archived.value.find((item) => item.id === key.value)?.value ?? to.value,
  set: (value: string) => {
    destination.value =
      archived.value.find((item) => item.value === value)?.destination ?? destinationFor(props.board, value)
  },
})
const audience = computed(() => broadcastAudience(props.board))
const changed = computed(
  () => to.value === 'all' && audienceChanges(entry.value?.audience, audience.value).changed,
)
function edit(patch: Partial<Draft>, confirmed?: Recipient[]) {
  if (expired.value || props.busy) return
  const next = { ...draft.value, ...patch }
  drafts[key.value] = {
    destination: destination.value,
    draft: next,
    audience:
      to.value === 'all'
        ? draftAudience(next, confirmed ?? entry.value?.audience, audience.value)
        : undefined,
  }
}
const text = computed({ get: () => draft.value.text, set: (value: string) => edit({ text: value }) })
const attachment = computed({
  get: () => draft.value.file ?? '',
  set: (value: string) => edit({ file: value || undefined }),
})
const outputs = computed(() => props.board.files.filter((f) => canAttach(props.board, f.id, to.value)))
const invalidFile = computed(
  () => !!draft.value.file && !outputs.value.some((f) => f.id === draft.value.file),
)
function name(id: string, address?: Address) {
  if (id === 'me') return '我'
  if (id === 'atlas') return '协调人'
  if (id === 'all') return '全体开放成员'
  if (address?.revision && !assigned(props.board, address)) {
    return [assignmentTitle(props.board, address), id, 'v' + address.revision, '历史指派']
      .filter(Boolean)
      .join(' · ')
  }
  const task = taskBy(props.board, id)
  return task ? task.spec.title + ' · ' + task.id + ' v' + task.revision : id
}
function choices(m: Post) {
  if (
    m.kind !== 'question' ||
    m.to !== 'me' ||
    m.id === props.board.data.question ||
    !current(props.board, m)
  )
    return []
  const question = taskBy(props.board, m.from.id)?.pendingQuestion
  return question?.id === m.id ? question.choices : []
}
function answer(m: Post) {
  const value = answers[m.id]
  if (props.busy || !value || !choices(m).includes(value)) return
  emit('post', { type: 'post', input: { kind: 'reply', to: m.from.id, quote: m.id, text: value } }, () => {
    delete answers[m.id]
  })
}
function canReply(m: Post) {
  return (
    m.from.id !== 'me' &&
    m.id !== props.board.data.question &&
    !choices(m).length &&
    (m.kind !== 'question' || m.to === 'me') &&
    current(props.board, m)
  )
}
function reply(m: Post) {
  if (props.busy || !canReply(m)) return
  destination.value = destinationFor(props.board, m.from.id, m.id)
  void nextTick(() => editor.value?.focus({ preventScroll: true }))
}
function locate(id: string) {
  const post = Array.from(feed.value?.querySelectorAll<HTMLElement>('[data-post]') ?? []).find(
    (el) => el.dataset.post === id,
  )
  post?.focus({ preventScroll: true })
  post?.scrollIntoView({ block: 'center' })
}
const canSend = computed(
  () => !!draft.value.text.trim() && !props.busy && !expired.value && !changed.value && !invalidFile.value,
)
function post() {
  if (!canSend.value) return
  const d = draft.value,
    sentKey = key.value,
    target = destination.value
  emit(
    'post',
    {
      type: 'post',
      input: {
        to: target.to,
        kind: d.kind,
        text: d.text.trim(),
        quote: target.quote,
        file: d.file,
      },
    },
    () => {
      delete drafts[sentKey]
      if (target.quote && key.value === sentKey)
        destination.value = { to: target.to, recipient: target.recipient }
    },
  )
}
watch(
  () => props.board.messages.length,
  async () => {
    const el = feed.value
    const follow = !el || el.scrollHeight - el.scrollTop - el.clientHeight < 70
    await nextTick()
    if (follow && feed.value) feed.value.scrollTop = feed.value.scrollHeight
  },
  { immediate: true },
)
defineExpose({ reply })
</script>
<template>
  <div class="jg-stack">
    <div ref="feed" class="jg-feed">
      <div v-if="!board.messages.length" class="jg-placeholder">向团队广播进展，或指定收件人单独沟通</div>
      <article v-for="m in board.messages" :key="m.id" class="jg-post" :data-post="m.id" tabindex="-1">
        <div class="jg-row jg-wrap">
          <strong>{{ name(m.from.id, m.from) }}</strong><span class="jg-note"
            >→
            {{
              name(
                m.to,
                m.audience.find((a) => a.id === m.to),
              )
            }}</span
          ><span
            v-if="m.kind === 'question'"
            class="jg-pill"
            :data-tone="isPendingQuestion(board, m) ? 'warn' : undefined"
            >{{ isPendingQuestion(board, m) ? '提问' : '已结束' }}</span
          >
          <span class="jg-grow" /><span class="jg-note">{{ stamp(m.at) }}</span>
          <button v-if="canReply(m)" type="button" class="jg-btn jg-small" :disabled="busy" @click="reply(m)">
            <Icon name="reply" :size="14" />回复
          </button>
        </div>
        <button
          type="button"
          v-if="m.quote && posts.has(m.quote)"
          class="jg-quote jg-clip jg-source"
          :aria-label="'查看原消息 ' + m.quote"
          @click="locate(m.quote)"
        >
          {{ posts.get(m.quote)?.text }}
        </button>
        <pre class="jg-pre">{{ m.text }}</pre>
        <div v-if="choices(m).length" class="jg-approval jg-question" role="group" aria-label="选择答复">
          <label v-for="choice in choices(m)" :key="choice" class="jg-check">
            <input
              type="radio"
              :name="group + '-' + m.id"
              v-model="answers[m.id]"
              :value="choice"
              :disabled="busy"
            />{{ choice }}
          </label>
          <div class="jg-row jg-end">
            <button
              type="button"
              class="jg-btn jg-primary"
              :disabled="busy || !answers[m.id]"
              @click="answer(m)"
            >
              答复并继续
            </button>
          </div>
        </div>
        <details v-if="m.file" class="jg-details">
          <summary>{{ board.files.find((f) => f.id === m.file)?.title ?? '交付物' }}</summary>
          <Prose :text="board.files.find((f) => f.id === m.file)?.text ?? ''" />
        </details>
      </article>
    </div>
    <div class="jg-composer">
      <div class="jg-row jg-wrap">
        <select v-model="selected" class="jg-select jg-picker" aria-label="收件人" :disabled="busy">
          <option value="all">全体开放成员</option>
          <option value="atlas">协调人</option>
          <option v-for="task in board.tasks" :key="task.id" :value="task.id">{{ name(task.id) }}</option>
          <optgroup v-if="archived.length" label="只读">
            <option v-for="item in archived" :key="item.id" :value="item.value">
              {{ item.saved ? '旧草稿' : '原收件人' }} ·
              {{ name(item.destination.to, item.destination.recipient)
              }}{{ item.destination.quote ? ' · 回复 ' + item.destination.quote : '' }}
            </option>
          </optgroup>
        </select>
        <select
          v-if="!expired && (outputs.length || invalidFile)"
          v-model="attachment"
          class="jg-select jg-picker"
          aria-label="附加交付物"
          :disabled="busy"
        >
          <option value="">附加交付物</option>
          <option v-if="invalidFile" :value="draft.file" disabled>原交付已失效</option>
          <option v-for="file in outputs" :key="file.id" :value="file.id">
            {{ file.title }} · v{{ file.version }}
          </option>
        </select>
      </div>
      <BroadcastAudience
        v-if="to === 'all'"
        :roles="roles"
        :current="audience"
        :previous="entry?.audience"
        :busy="busy"
        @remember="edit({}, $event)"
      />
      <div v-if="expired" class="jg-note jg-archive" role="status">
        <span
          >{{ expired }} · {{ name(to, destination.recipient)
          }}{{ destination.quote ? ' · 回复 ' + destination.quote : ''
          }}{{ draft.file ? ' · 原附件 ' + draft.file : '' }} · 只读</span
        >
        <button type="button" class="jg-btn jg-small" :disabled="busy" @click="selected = to">
          写给 {{ name(to) }}
        </button>
      </div>
      <div v-else-if="invalidFile" class="jg-note" role="alert">请移除或重新选择附件。</div>
      <div v-if="original" class="jg-row jg-quote">
        <button
          class="jg-clip jg-source jg-grow"
          type="button"
          :aria-label="'查看原消息 ' + original.id"
          @click="locate(original.id)"
        >
          回复 {{ original.id }} · {{ original.text }}
        </button>
        <button
          type="button"
          class="jg-btn jg-icon-btn"
          v-if="!expired"
          aria-label="取消引用"
          :disabled="busy"
          @click="selected = to"
        >
          <Icon name="close" />
        </button>
      </div>
      <textarea
        ref="editor"
        v-model="text"
        class="jg-plain"
        rows="2"
        maxlength="8000"
        aria-label="协作消息"
        :disabled="busy"
        :readonly="!!expired"
        :placeholder="expired ? '原收件人已失效' : original ? '输入回复…' : '输入消息…'"
        @keydown="
          (e) => {
            if (!e.isComposing && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
              e.preventDefault()
              post()
            }
          }
        "
      />
      <div class="jg-row jg-end">
        <button
          type="button"
          class="jg-btn jg-small"
          aria-label="查看旧草稿"
          v-if="!expired && archived.length"
          :disabled="busy"
          @click="selected = archived[0].value"
        >
          旧草稿 {{ archived.length }}
        </button>
        <button type="button" class="jg-btn jg-primary" :disabled="!canSend" @click="post">
          <Icon :name="to === 'all' ? 'broadcast' : 'send'" />{{
            to === 'all' ? '广播' : destination.quote ? '发送回复' : '发送消息'
          }}
        </button>
      </div>
    </div>
  </div>
</template>
