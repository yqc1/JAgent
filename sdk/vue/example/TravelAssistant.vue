<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import {
  JAgentWidget,
  JAgentProse,
  JAgentTeamReview,
  type ReviewProjection,
  type ReviewChange,
  type RecordReference,
  type View,
  type WidgetAction,
  type WidgetScope,
  type Theme,
  type PanelItem,
} from '@jagent/vue'
import TravelCheck from './TravelCheck.vue'
import TravelWelcome from './TravelWelcome.vue'
import '@jagent/vue/style.css'

const props = defineProps<{
  current?: PanelItem
  theme: Theme
  visible: boolean
  projects: string[]
  draftProject?: string
  setProject: (id: string, value: string, expected: string) => boolean
  locked: boolean
}>()
const emit = defineEmits<{ team: []; workspace: [id: string] }>()
const boards = reactive(new Map<string, string>())
const activeBoard = computed(() => (props.current ? boards.get(props.current.id) : undefined))
const decisions = reactive(new Map<string, boolean>())
const needAnswer = computed(() => props.current && decisions.get(props.current.id))
function updateReview(view: View) {
  const id = view.projections?.review?.recordId
  if (id)
    decisions.set(
      id,
      view.board.tasks.some((task) => task.status === 'waiting' || task.status === 'review'),
    )
}
function remember(id: string) {
  if (props.current) boards.set(props.current.id, id)
}
const lastPatch = ref<{ recordId: string; value: string }>()
function undo(record: RecordReference, changes: readonly ReviewChange[]) {
  const patch = lastPatch.value
  if (
    !patch ||
    patch.recordId !== record.recordId ||
    props.locked ||
    changes.length !== 1 ||
    changes[0].field !== 'project' ||
    changes[0].after !== patch.value
  )
    return false
  if (!props.setProject(patch.recordId, '', patch.value)) return false
  lastPatch.value = undefined
  return true
}
function apply(record: RecordReference, review: ReviewProjection) {
  if (
    record.recordId !== props.current?.id ||
    props.locked ||
    props.current.status !== '待处理' ||
    !props.projects.includes(review.project)
  )
    return false
  lastPatch.value = undefined
  if (props.draftProject === review.project) return true
  if (!props.setProject(record.recordId, review.project, '')) return false
  lastPatch.value = { recordId: record.recordId, value: review.project }
  return true
}
const evidence = ref('')
const selectedRecord = computed(() =>
  props.current ? { panelId: 'travel', recordId: props.current.id, title: props.current.title } : undefined,
)
const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 2 })
const actions: WidgetAction[] = [
  { id: 'receipt', label: '单据详情', icon: 'sheet', panel: true, placement: 'record' },
  { id: 'team', label: '组队复核', icon: 'users', placement: 'menu' },
  { id: 'rules', label: '差旅报销规则', icon: 'book', panel: true, placement: 'menu' },
]
function team(scope: WidgetScope) {
  if (props.current?.metadata.reviewPreset) {
    scope.api.showPanel('review', '小岚 · 团队协作')
    return
  }
  scope.api.close()
  emit('team')
}
function widgetAction(action: WidgetAction, scope: WidgetScope) {
  if (action.id === 'team') team(scope)
}
function showSource(message: string, scope: WidgetScope) {
  evidence.value = message
  scope.api.showPanel('source', '核对依据')
}
watch(
  () => props.current?.id,
  () => {
    evidence.value = ''
    lastPatch.value = undefined
  },
)
</script>
<template>
  <JAgentWidget
    title="小岚"
    worker="finance"
    worker-label="财务核对员"
    skin="water"
    history
    :theme="theme"
    :badge="needAnswer ? 1 : undefined"
    :visible="visible && !!current"
    :record="selectedRecord"
    :actions="actions"
    placeholder="继续问小岚…"
    @action="widgetAction"
  >
    <template #welcome="slot">
      <TravelWelcome
        @check="slot.ask('这张单还缺什么？')"
        @team="team(slot)"
        @rule="slot.api.showPanel('rules', '差旅报销规则')"
      />
    </template>
    <template #message="slot">
      <template v-if="slot.message.role === 'USER'">{{ slot.message.text }}</template>
      <TravelCheck
        v-else-if="
          slot.last &&
          current &&
          current.status === '待处理' &&
          current.metadata.projectRequired === 'true' &&
          slot.message.text.startsWith('## ' + current.title + '\n\n**' + current.id + '**') &&
          projects.length
        "
        :key="current.id"
        :item="current"
        :choices="projects"
        :project="draftProject"
        :set-project="setProject"
        :locked="locked"
        @team="team(slot)"
        @source="showSource(slot.message.text, slot)"
      />
      <JAgentProse v-else :text="slot.message.text" controls />
    </template>
    <template #panel="{ id, api, client }">
      <JAgentTeamReview
        v-if="id === 'review' && current && selectedRecord && current.metadata.reviewPreset"
        :key="current.id"
        :client="client"
        :record="selectedRecord"
        :preset="current.metadata.reviewPreset"
        title="成都差旅复核"
        goal="对照出差申请和培训通知，确认费用归属后整理复核意见。"
        :board-id="activeBoard"
        choice-label="选用此项目"
        :fill-draft="apply"
        :icons="['plane', 'sheet', 'blocks']"
        :undo-draft="lastPatch ? undo : undefined"
        show-workspace
        @change="updateReview"
        @update:board-id="remember"
        @workspace="
          (board) => {
            api.close()
            emit('workspace', board)
          }
        "
      />
      <article v-if="current && (id === 'source' || id === 'rules')" class="portal-ticket">
        <JAgentProse v-if="id === 'source'" :text="evidence" controls />
        <template v-else>
          <h3>项目归属</h3>
          <p>{{ current.metadata.projectRule || '请查看业务系统的最新报销规则。' }}</p>
          <small>当前单据 · {{ current.id }}</small>
        </template>
        <button class="jg-btn jg-stroke" type="button" @click="api.back">返回核对结果</button>
      </article>
      <article v-if="id === 'receipt' && current" class="portal-ticket" aria-label="宿主单据详情">
        <header>
          <div>
            <small>{{ current.id }}</small>
            <h3>{{ current.title }}</h3>
          </div>
          <span>{{ current.status }}</span>
        </header>
        <strong>{{ money.format(Number(current.values.amount)) }}</strong>
        <dl>
          <dt>费用类型</dt>
          <dd>{{ current.values.category }}</dd>
          <dt>所属部门</dt>
          <dd>{{ current.metadata.team }}</dd>
          <dt>归属项目</dt>
          <dd>{{ current.values.project || '尚未选择' }}</dd>
          <dt>补充说明</dt>
          <dd>{{ current.values.memo || '暂未填写' }}</dd>
        </dl>
        <button
          type="button"
          class="jg-btn jg-primary"
          @click="api.setDraft('请核对这张单的项目归属和所需材料。')"
        >
          带着单据提问
        </button>
        <button type="button" class="jg-btn jg-stroke" @click="api.close()">回到业务页面</button>
        <small>取自当前业务系统，仅显示已保存的内容。</small>
      </article>
    </template>
  </JAgentWidget>
</template>
<style scoped>
/* The portal owns the business content in the assistant's panel slot. */
.portal-ticket {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 6px;
}
.portal-ticket header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.portal-ticket header span {
  color: var(--jg-accent);
  background: var(--jg-soft);
  border-radius: 12px;
  padding: 4px 10px;
  font-size: 12px;
}
.portal-ticket small,
.portal-ticket dt {
  color: var(--jg-muted);
  font-size: 12px;
}
.portal-ticket strong {
  font-variant-numeric: tabular-nums;
  font-size: 28px;
  letter-spacing: -0.025em;
}
.portal-ticket dl {
  display: grid;
  grid-template-columns: 78px 1fr;
  gap: 14px 12px;
  background: var(--jg-base);
  margin: 4px 0 12px;
  padding: 18px 16px;
  border-radius: 15px;
  font-size: 13px;
}
.portal-ticket dd {
  margin: 0;
}
.portal-ticket small:last-child {
  text-align: center;
}
</style>
