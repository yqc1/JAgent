<script setup lang="ts">
import { computed, reactive, ref, watch, nextTick } from 'vue'
import type { Fields, PanelView, RunResult, View, RecordReference } from '../../shared/protocol'
import { useJAgent, type ComponentOptions, type JAgentPage } from './context'
import Icon from './Icon.vue'
import JAgentActivity from './JAgentActivity.vue'
import JAgentBoard from './JAgentBoard.vue'
import JAgentChat from './JAgentChat.vue'
import JAgentPanel from './JAgentPanel.vue'
const props = defineProps<
  ComponentOptions & {
    page?: JAgentPage
    pages?: JAgentPage[]
    title?: string
    worker?: string
    model?: string
    models?: string[]
    sessionId?: string
    panelId?: string
    recordId?: string
    record?: RecordReference
    clearableRecord?: boolean
    values?: Fields
    readonlyFields?: string[]
    disabledActions?: string[]
    boardId?: string
    runId?: string
    suggestions?: string[]
  }
>()
const emit = defineEmits<{
  'update:page': [page: JAgentPage]
  'update:sessionId': [id: string]
  'update:boardId': [id: string]
  'update:runId': [id: string]
  'update:model': [id: string]
  'update:worker': [name: string]
  unavailable: [id: string, status: number]
  start: [id: string, page: JAgentPage]
  complete: [result: RunResult, page: JAgentPage]
  clearRecord: []
  panelPendingChange: [pending: boolean]
  panelLoaded: [page: PanelView]
  panelUnavailable: [panelId: string, status: number]
  boardChange: [view: View]
}>()
const client = useJAgent(props.client)
const all: Record<JAgentPage, [string, string]> = {
  chat: ['会话', 'msg'],
  panels: ['业务面板', 'blocks'],
  board: ['协作', 'users'],
  runs: ['运行', 'waveform'],
}
const pages = computed(() =>
  (props.pages ?? (Object.keys(all) as JAgentPage[])).filter(
    (p, i, a) => Object.hasOwn(all, p) && a.indexOf(p) === i,
  ),
)
const selected = ref(props.page)
const active = computed(() =>
  selected.value && pages.value.includes(selected.value) ? selected.value : pages.value[0],
)
const visited = reactive(new Set<JAgentPage>())
const boardPage = ref<InstanceType<typeof JAgentBoard>>()
async function planTeam(goal = '') {
  if (!pages.value.includes('board')) return
  open('board')
  await nextTick()
  boardPage.value?.planTeam(goal)
}
defineExpose({ planTeam })
const activity = ref<InstanceType<typeof JAgentActivity>>()
watch(
  () => props.page,
  (page) => (selected.value = page),
)
watch(
  active,
  (page) => {
    if (page) visited.add(page)
    if (page === 'runs') void activity.value?.refresh()
  },
  { immediate: true },
)
watch(pages, (allowed) => {
  for (const page of visited) if (!allowed.includes(page)) visited.delete(page)
})
function open(page: JAgentPage) {
  selected.value = page
  emit('update:page', page)
}
</script>
<template>
  <section class="jg-kit jg-workbench" :data-theme="theme" :aria-label="title ?? 'JAgent 工作台'">
    <header class="jg-header">
      <div class="jg-brand">
        <span class="jg-symbol"><Icon name="orbit" :size="21" /></span
        ><strong>{{ title ?? 'JAgent' }}</strong>
      </div>
      <nav v-if="pages.length > 1" class="jg-nav" aria-label="工作台页面">
        <button
          v-for="p in pages"
          :key="p"
          type="button"
          class="jg-btn"
          :aria-current="active === p ? 'page' : undefined"
          @click="open(p)"
        >
          <Icon :name="all[p][1]" />{{ all[p][0] }}
        </button>
      </nav>
      <slot name="header" :page="active" :open="open" />
    </header>
    <slot name="before" :page="active" />
    <JAgentChat
      v-if="visited.has('chat')"
      v-show="active === 'chat'"
      :client="client"
      :worker="worker"
      :record="record"
      :clearable-record="clearableRecord"
      @clear-record="emit('clearRecord')"
      :session-id="sessionId"
      :model="model"
      :models="models"
      :suggestions="suggestions"
      @update:session-id="emit('update:sessionId', $event)"
      @update:model="emit('update:model', $event)"
      @update:worker="emit('update:worker', $event)"
      @unavailable="(id, status) => emit('unavailable', id, status)"
      @start="emit('start', $event, 'chat')"
      @complete="emit('complete', $event, 'chat')"
    >
      <template v-if="$slots.empty" #empty="data"><slot name="empty" v-bind="data" /></template>
    </JAgentChat>
    <JAgentPanel
      v-if="visited.has('panels')"
      v-show="active === 'panels'"
      :client="client"
      :panel-id="panelId"
      :record-id="recordId"
      :values="values"
      :readonly-fields="readonlyFields"
      :disabled-actions="disabledActions"
      @pending-change="emit('panelPendingChange', $event)"
      @loaded="emit('panelLoaded', $event)"
      @panel-unavailable="(id, status) => emit('panelUnavailable', id, status)"
      @unavailable="(id, status) => emit('unavailable', id, status)"
      @start="emit('start', $event, 'panels')"
      @complete="emit('complete', $event, 'panels')"
    >
      <template v-if="$slots.record" #record="data"><slot name="record" v-bind="data" /></template>
      <template v-if="$slots.fields" #fields="data"><slot name="fields" v-bind="data" /></template>
      <template v-if="$slots.actions" #actions="data"><slot name="actions" v-bind="data" /></template>
      <template v-if="$slots.result" #result="data"><slot name="result" v-bind="data" /></template>
    </JAgentPanel>
    <JAgentBoard
      v-if="visited.has('board')"
      v-show="active === 'board'"
      :client="client"
      ref="boardPage"
      :record="record"
      :board-id="boardId"
      @update:board-id="emit('update:boardId', $event)"
      @change="emit('boardChange', $event)"
    >
      <template v-if="$slots.artifact" #artifact="data"><slot name="artifact" v-bind="data" /></template>
    </JAgentBoard>
    <JAgentActivity
      v-if="visited.has('runs')"
      v-show="active === 'runs'"
      ref="activity"
      :client="client"
      :run-id="runId"
      @update:run-id="emit('update:runId', $event)"
    />
    <div v-if="!pages.length" class="jg-placeholder">暂无可用页面</div>
    <slot name="footer" :page="active" />
  </section>
</template>
