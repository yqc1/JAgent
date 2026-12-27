<script setup lang="ts">
import { computed, reactive, ref, watch, nextTick } from 'vue'
import type { Board, Post, BoardCommand } from '../../shared/protocol'
import { isPendingQuestion } from '../../shared/questions'
import Icon from './Icon.vue'
import Prose from './Prose.vue'
import { stamp } from './state'
const props = defineProps<{ board: Board; busy: boolean }>()
const emit = defineEmits<{ post: [command: BoardCommand, done: () => void] }>()
const to = ref('all'),
  editor = ref<HTMLTextAreaElement>(),
  feed = ref<HTMLElement>()
const drafts = reactive(new Map<string, { text: string; file: string; quote?: Post }>())
const recipient = computed(() => {
  const task = props.board.tasks.find((t) => t.id === to.value)
  return to.value + '@' + (task?.revision ?? 0)
})
const draft = computed(() => {
  const key = recipient.value
  if (!drafts.has(key)) drafts.set(key, { text: '', file: '' })
  return drafts.get(key)!
})
const outputs = computed(() =>
  props.board.files.filter((f) => props.board.tasks.some((t) => t.output === f.id)),
)
function name(id: string) {
  if (id === 'me') return '我'
  if (id === 'atlas') return '协调人'
  if (id === 'all') return '全体开放成员'
  return props.board.tasks.find((t) => t.id === id)?.spec.title ?? id
}
function canReply(m: Post) {
  if (m.from.id === 'me' || m.id === props.board.data.question) return false
  if (m.kind === 'question' && (m.to !== 'me' || !isPendingQuestion(props.board, m))) return false
  return (
    !m.from.revision || props.board.tasks.some((t) => t.id === m.from.id && t.revision === m.from.revision)
  )
}
const stale = computed(() => !!draft.value.quote && !canReply(draft.value.quote))
function reply(m: Post) {
  if (!canReply(m)) return
  to.value = m.from.id
  draft.value.quote = m
  void nextTick(() => editor.value?.focus({ preventScroll: true }))
}
function post() {
  const d = draft.value,
    key = recipient.value
  if (!d.text.trim() || props.busy || stale.value) return
  emit(
    'post',
    {
      type: 'post',
      input: {
        to: to.value,
        kind: to.value === 'all' ? 'broadcast' : d.quote ? 'reply' : 'message',
        text: d.text.trim(),
        quote: d.quote?.id,
        file: d.file || undefined,
      },
    },
    () => drafts.delete(key),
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
      <article v-for="m in board.messages" :key="m.id" class="jg-post">
        <div class="jg-row jg-wrap">
          <strong>{{ name(m.from.id) }}</strong><span class="jg-note">→ {{ name(m.to) }}</span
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
        <div v-if="m.quote" class="jg-quote jg-clip">
          {{ board.messages.find((p) => p.id === m.quote)?.text }}
        </div>
        <pre class="jg-pre">{{ m.text }}</pre>
        <details v-if="m.file" class="jg-details">
          <summary>{{ board.files.find((f) => f.id === m.file)?.title ?? '交付物' }}</summary>
          <Prose :text="board.files.find((f) => f.id === m.file)?.text ?? ''" />
        </details>
      </article>
    </div>
    <div class="jg-composer">
      <div class="jg-row jg-wrap">
        <select v-model="to" class="jg-select jg-picker" aria-label="收件人" :disabled="busy">
          <option value="all">全体开放成员</option>
          <option value="atlas">协调人</option>
          <option v-for="task in board.tasks" :key="task.id" :value="task.id">{{ task.spec.title }}</option>
        </select>
        <select
          v-if="outputs.length"
          v-model="draft.file"
          class="jg-select jg-picker"
          aria-label="附加交付物"
          :disabled="busy"
        >
          <option value="">附加交付物</option>
          <option v-for="file in outputs" :key="file.id" :value="file.id">
            {{ file.title }} · v{{ file.version }}
          </option>
        </select>
      </div>
      <div v-if="draft.quote" class="jg-row jg-quote">
        <span class="jg-clip jg-grow">{{ draft.quote.text }}</span>
        <button
          type="button"
          class="jg-btn jg-icon-btn"
          aria-label="取消引用"
          @click="draft.quote = undefined"
        >
          <Icon name="close" />
        </button>
      </div>
      <div v-if="stale" class="jg-note" role="alert">这条提问已结束，请选择最新问题。</div>
      <textarea
        ref="editor"
        v-model="draft.text"
        class="jg-plain"
        rows="2"
        maxlength="8000"
        aria-label="协作消息"
        :disabled="busy"
        :placeholder="draft.quote ? '输入回复…' : '输入消息…'"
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
          class="jg-btn jg-primary"
          :disabled="busy || !draft.text.trim() || stale"
          @click="post"
        >
          <Icon :name="to === 'all' ? 'broadcast' : 'send'" />{{
            to === 'all' ? '广播' : draft.quote ? '发送回复' : '发送消息'
          }}
        </button>
      </div>
    </div>
  </div>
</template>
