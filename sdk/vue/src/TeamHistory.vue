<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Address, Board } from '../../shared/protocol'
import { assigned, assignmentTitle } from '../../shared/messages'
import { reviewFiles, reviewDetail } from './review-files'
import Icon from './Icon.vue'

const props = defineProps<{
  board: Board
  recordId: string
  stale: string[]
  person: (id: string) => string
  label: (zh: string, en: string) => string
}>()
const expanded = ref('')
const detail = computed(() => {
  const file = props.board.files.find((f) => f.id === expanded.value)
  return file && reviewDetail(file, props.recordId)
})
const groups = computed(() => {
  const rows = reviewFiles(props.board, props.stale)
  return [
    { title: props.label('待重新核对', 'Needs rechecking'), rows: rows.filter((row) => row.stale) },
    {
      title: props.label('当前交付', 'Current deliveries'),
      rows: rows.filter((row) => row.current && !row.stale),
    },
    {
      title: props.label('历史交付', 'Earlier deliveries'),
      rows: rows.filter((row) => !row.current).reverse(),
    },
  ].filter((group) => group.rows.length)
})
const messages = computed(() =>
  props.board.messages.filter((m) =>
    ['reply', 'question', 'message', 'broadcast', 'return', 'pass', 'decision'].includes(m.kind),
  ),
)
function who(id: string, address?: Address) {
  if (id === 'all') return props.label('全体成员', 'Everyone')
  if (!address || assigned(props.board, address)) return props.person(id)
  return [
    assignmentTitle(props.board, address) || id,
    'v' + address.revision,
    props.label('历史指派', 'Earlier assignment'),
  ].join(' · ')
}
</script>
<template>
  <div class="jr-trail">
    <p v-if="stale.length" role="alert" class="jr-file-warning">
      {{
        label(
          '凭证有更新，旧结论已停用。请返回复核，重新核对受影响的交付。',
          'Sources changed. The previous conclusion is inactive. Return to review to recheck affected work.',
        )
      }}
    </p>
    <section v-for="group in groups" :key="group.title" :aria-label="group.title" class="jr-files">
      <h4>
        {{ group.title }} <small>{{ group.rows.length }}</small>
      </h4>
      <article v-for="{ file, stale: outdated, inputs } in group.rows" :key="file.id" :data-file="file.id">
        <button
          type="button"
          class="jr-file"
          :aria-expanded="expanded === file.id"
          @click="expanded = expanded === file.id ? '' : file.id"
        >
          <Icon name="file" :size="16" />
          <span>{{ file.title }}</span>
          <small>{{ file.id }} · v{{ file.version }}</small>
          <Icon :name="expanded === file.id ? 'down' : 'right'" :size="14" />
        </button>
        <p v-if="expanded === file.id && !detail" role="alert">
          {{
            label(
              '这份文件与当前单据或任务不符，未显示内容。',
              'This file does not match the record or task.',
            )
          }}
        </p>
        <div v-else-if="expanded === file.id && detail" class="jr-file-detail">
          <b v-if="outdated">{{ label('依据有更新，请重新核对', 'Source changed. Check again.') }}</b>
          <small v-for="input in inputs" :key="input.task.id">
            {{ input.task.spec.title }} ·
            {{
              input.excerpt
                ? label('输入含摘录', 'Excerpt in input')
                : label('输入含原文', 'Full text in input')
            }}
          </small>
          <div v-for="(change, index) in detail.changes" :key="index" class="jr-delivered-value">
            <small>{{ change.label }}</small>
            <strong>{{ change.value || label('未填写', 'Empty') }}</strong>
          </div>
          <p v-if="detail.summary && !outdated">{{ detail.summary }}</p>
          <details>
            <summary>{{ label('查看文件原文', 'View original file') }}</summary>
            <pre tabindex="0">{{ file.text }}</pre>
          </details>
        </div>
      </article>
    </section>
    <div v-if="messages.length" class="jr-events">
      <h4>{{ label('交接消息', 'Messages') }}</h4>
      <div v-for="m in messages" :key="m.id" class="jr-entry">
        <b
          >{{ who(m.from.id, m.from) }} →
          {{
            who(
              m.to,
              m.audience.find((a) => a.id === m.to),
            )
          }}</b
        >
        <p>{{ m.text }}</p>
      </div>
    </div>
    <p v-else-if="!groups.length" class="jr-note">{{ label('暂无交接消息', 'No handoffs yet') }}</p>
  </div>
</template>
