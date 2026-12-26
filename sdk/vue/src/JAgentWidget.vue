<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, useId, watch } from 'vue'
import type { RunResult } from '../../shared/protocol'
import { useJAgent } from './context'
import JAgentChat from './JAgentChat.vue'
import WidgetRobot from './WidgetRobot.vue'
import waterDrop from './water-drop.webp?inline'
import Icon from './Icon.vue'
import { useWidgetPosition } from './useWidgetPosition'
import type {
  WidgetProps,
  WidgetHandle,
  WidgetScope,
  WidgetAction,
  ChatState,
  WidgetPlacement,
  WidgetSlots,
} from './widget'

defineOptions({ inheritAttrs: false })
const props = withDefaults(defineProps<WidgetProps>(), {
  title: 'JAgent 助手',
  skin: 'water',
  visible: true,
  draggable: true,
  enterToSend: true,
  history: false,
  placement: 'bottom-right',
  teleport: 'body',
})
const visible = defineModel<boolean>('open', { default: false })
const emit = defineEmits<{
  'update:sessionId': [id: string]
  'update:worker': [worker: string]
  'update:model': [model: string]
  clearRecord: []
  action: [action: WidgetAction, scope: WidgetScope]
  start: [runId: string, sessionId: string]
  complete: [result: RunResult, sessionId: string]
  unavailable: [id: string, status: number]
  statusChange: [status: ChatState]
  move: [placement: WidgetPlacement, bottom: number]
}>()
const slots = defineSlots<WidgetSlots>()
const client = useJAgent(props.client)
const id = 'jg-widget-' + useId()
const chat = shallowRef<InstanceType<typeof JAgentChat>>()
const shell = ref<HTMLElement>(),
  launcher = ref<HTMLButtonElement>(),
  drawer = ref<HTMLElement>()
const ready = ref(false),
  visited = ref(false),
  expanded = ref(false),
  unread = ref(false)
const custom = ref<{ id: string; title: string }>()
const inPanel = ref(false)
const status = ref<ChatState>('idle')
const isShown = computed(() => props.visible && visible.value)
const chatActive = computed(() => isShown.value && !inPanel.value)
const { style, side, shortView, dragStyle, down, move, up, cancel, keys, consume, reset } = useWidgetPosition(
  props,
  (where, bottom) => emit('move', where, bottom),
)
const water = computed(() => props.skin === 'water')
const showDrop = computed(() => water.value && !slots.launcher && !expanded.value && !shortView.value)
const popover = ref<'more' | 'recent' | 'record'>()
const barActions = computed(() =>
  (props.actions ?? []).filter((item) => !water.value || !item.placement || item.placement === 'bar'),
)
const menuActions = computed(() =>
  (props.actions ?? []).filter(
    (item) => item.placement === 'menu' || (item.placement === 'record' && !props.record),
  ),
)
const recordAction = computed(() => props.actions?.find((item) => item.placement === 'record'))
function showExtra(value: 'more' | 'recent' | 'record') {
  popover.value = popover.value === value ? undefined : value
}
function recordInfo() {
  if (recordAction.value) choose(recordAction.value)
  else showExtra('record')
}
function onBlur(e: FocusEvent) {
  if (e.relatedTarget instanceof Node && !shell.value?.contains(e.relatedTarget)) popover.value = undefined
}
function dismissExtra(e: Event) {
  if (!(e.target as Element)?.closest?.('.jg-drop-pop,.jg-drop-trigger')) popover.value = undefined
}
function resize() {
  expanded.value = !expanded.value
  popover.value = undefined
}
watch([isShown, inPanel, () => props.skin], () => {
  popover.value = undefined
})
const statusLabel = computed(
  () => ({ idle: '', sending: '正在发送', running: '正在处理', approval: '等待审批' })[status.value],
)
const mark = computed(() => (status.value === 'approval' ? '!' : props.badge || (unread.value ? '1' : '')))
const badgeText = computed(() =>
  typeof mark.value === 'number' && mark.value > 99 ? '99+' : String(mark.value).slice(0, 4),
)
const accessibleLabel = computed(
  () =>
    (visible.value ? '收起' : '打开') +
    props.title +
    (statusLabel.value ? '，' + statusLabel.value : unread.value ? '，有新回复' : ''),
)
const tips = computed(() => props.suggestions ?? (props.record ? ['这张单还缺什么？', '适用什么规则？'] : []))
let returnTo: HTMLElement | undefined
onMounted(() => {
  ready.value = true
})

function open(text?: string) {
  if (typeof text === 'string') inPanel.value = false
  visible.value = true
  void nextTick(() => {
    if (!isShown.value) return
    if (typeof text === 'string' && chat.value) chat.value.setDraft(text)
    focus()
  })
}
function close() {
  visible.value = false
}
function toggle() {
  if (visible.value) close()
  else open()
}
function focus() {
  if (!isShown.value) return
  if (inPanel.value) drawer.value?.focus({ preventScroll: true })
  else chat.value?.focus()
}
function back() {
  inPanel.value = false
  open()
}
function newSession() {
  popover.value = undefined
  inPanel.value = false
  open()
  void nextTick(() => {
    chat.value?.newSession()
    focus()
  })
}
function showPanel(key: string, title?: string) {
  if (!slots.panel || !key.trim()) return
  custom.value = { id: key, title: title || props.actions?.find((a) => a.id === key)?.label || props.title }
  inPanel.value = true
  open()
}
const api: WidgetHandle = {
  open,
  close,
  toggle,
  focus,
  setDraft: open,
  newSession,
  showPanel,
  back,
  resetPosition: reset,
}
defineExpose(api)
const scope = computed<WidgetScope>(() => ({
  api,
  client,
  record: props.record,
  status: status.value,
  unread: unread.value,
  expanded: expanded.value,
}))
function choose(action: WidgetAction) {
  if (action.disabled) return
  popover.value = undefined
  if (action.panel) showPanel(action.id, action.label)
  else if (action.prompt !== undefined) open(action.prompt)
  emit('action', action, scope.value)
}
function complete(result: RunResult, session: string) {
  if (!chatActive.value) unread.value = true
  emit('complete', result, session)
}
function state(value: ChatState) {
  status.value = value
  emit('statusChange', value)
}
function escape(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing) return
  event.stopPropagation()
  if (popover.value) {
    popover.value = undefined
    focus()
  } else if (inPanel.value) back()
  else if (expanded.value) expanded.value = false
  else close()
}
watch([() => props.record?.panelId, () => props.record?.recordId, () => props.worker], () => {
  custom.value = undefined
  popover.value = undefined
  inPanel.value = false
  unread.value = false
})
watch(chatActive, (v) => {
  if (v) unread.value = false
})
watch(
  isShown,
  (now, previous) => {
    if (now) visited.value = true
    if (typeof document === 'undefined') return
    const active = document.activeElement
    if (now) {
      if (active instanceof HTMLElement && active !== document.body) returnTo = active
      void nextTick(() => {
        if (ready.value) focus()
      })
    } else if (previous && (!active || active === document.body || shell.value?.contains(active))) {
      void nextTick(() => {
        if (isShown.value || !props.visible) return
        const target = returnTo?.isConnected ? returnTo : launcher.value
        target?.focus({ preventScroll: true })
      })
    }
  },
  { immediate: true },
)
</script>
<template>
  <Teleport v-if="ready" :to="teleport || 'body'" :disabled="teleport === false">
    <div
      ref="shell"
      v-show="props.visible"
      class="jg-kit jg-widget"
      :data-theme="theme"
      :data-side="side"
      :data-open="visible"
      :data-skin="skin"
      :data-docked="visible && showDrop"
      :data-short="shortView"
      @pointerdown.capture="dismissExtra"
      @focusout="onBlur"
      :style="style"
      v-bind="$attrs"
      @keydown.esc="escape"
    >
      <span class="jg-widget-live" role="status" aria-live="polite">{{
        visible ? '' : status === 'approval' ? '有操作等待审批' : unread ? '助手有新回复' : ''
      }}</span>
      <button
        v-show="!visible || showDrop"
        ref="launcher"
        class="jg-widget-launcher"
        type="button"
        :style="dragStyle"
        :data-moving="!!dragStyle"
        :data-drag="draggable"
        :data-default-launcher="!$slots.launcher"
        :aria-label="accessibleLabel"
        aria-haspopup="dialog"
        aria-keyshortcuts="Enter"
        :aria-expanded="visible"
        :aria-controls="visited ? id : undefined"
        :title="visible ? '收起助手' : draggable ? title + ' · 可拖动或用方向键移位' : title"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up($event, toggle)"
        @pointercancel="cancel"
        @lostpointercapture="cancel"
        @keydown="keys"
        @click="
          (e) => {
            if (!consume(e)) toggle()
          }
        "
      >
        <slot name="launcher" v-bind="scope">
          <img v-if="water" :src="waterDrop" alt="" draggable="false" class="jg-drop-img" />
          <WidgetRobot v-else />
        </slot>
        <span v-if="mark" class="jg-widget-badge" aria-hidden="true">{{ badgeText }}</span>
        <span v-else-if="status !== 'idle'" class="jg-widget-pending" aria-hidden="true" />
      </button>
      <section
        v-if="visited"
        v-show="visible"
        :id="id"
        :aria-label="title"
        role="dialog"
        aria-modal="false"
        class="jg-widget-window"
        :data-expanded="expanded"
      >
        <div v-if="water" class="jg-drop-sky" aria-hidden="true"><i /><i /><i /></div>
        <JAgentChat
          v-show="!inPanel"
          ref="chat"
          :client="client"
          :theme="theme"
          :worker="worker"
          :worker-label="workerLabel"
          :record="record"
          :clearable-record="clearableRecord"
          :session-id="sessionId"
          :history="history"
          :model="model"
          :models="models"
          :enter-to-send="enterToSend"
          :before-send="beforeSend"
          :placeholder="
            placeholder ||
            (water && enterToSend
              ? '输入问题…'
              : enterToSend
                ? '输入问题，Enter 发送'
                : '输入问题，Ctrl / ⌘ + Enter 发送')
          "
          @update:worker="emit('update:worker', $event)"
          @update:model="emit('update:model', $event)"
          @update:session-id="emit('update:sessionId', $event)"
          @start="(run, s) => emit('start', run, s)"
          @complete="complete"
          @status-change="state"
          @unavailable="(run, code) => emit('unavailable', run, code)"
          @clear-record="emit('clearRecord')"
        >
          <template #identity>
            <span class="jg-widget-avatar" aria-hidden="true"
              ><slot name="avatar" v-bind="scope">
                <svg
                  v-if="water"
                  width="25"
                  height="25"
                  viewBox="0 0 26 26"
                  fill="currentColor"
                  class="jg-drop-mark"
                >
                  <path
                    d="M2.2 12.8C2.2 6.9 7 2 13 2c1.1 0 2.2.16 3.2.48C14 5.4 14.7 8.88 10.38 10.52c-3.9 1.48-4.34 5.49-6.72 7.54a10.7 10.7 0 0 1-1.46-5.26Z"
                  />
                  <path
                    opacity=".74"
                    d="M5.4 20.6c3.9-1.52 3.52-6.29 8.04-7.91 5.17-1.86 4.23-6.12 6.36-8.38a10.84 10.84 0 0 1 3.94 6.37c-1.13 4.58-5.55 4.93-7.64 7.07-2.16 2.22-2.23 4.21-3.85 6.05A10.57 10.57 0 0 1 5.4 20.6Z"
                  />
                  <path
                    opacity=".48"
                    d="M16.52 23.26c2.45-5.37 4.45-4.26 6.76-7.08a10.67 10.67 0 0 1-6.76 7.08Z"
                  /></svg
                ><WidgetRobot v-else /> </slot
            ></span>
            <div class="jg-grow jg-clip">
              <h2 class="jg-title jg-clip" :title="title">{{ title }}</h2>
              <span v-if="statusLabel" class="jg-note" role="status">{{ statusLabel }}</span>
            </div>
          </template>
          <template #toolbar><slot name="toolbar" v-bind="scope" /></template>
          <template #toolbar-end="{ recent }">
            <button
              v-if="water && history && record"
              type="button"
              class="jg-btn jg-icon-btn jg-drop-trigger"
              aria-label="本单最近提问"
              title="本单最近提问"
              :aria-expanded="popover === 'recent'"
              @click="showExtra('recent')"
            >
              <svg
                class="jg-icon"
                viewBox="0 0 24 24"
                width="17"
                height="17"
                fill="none"
                stroke="currentColor"
                stroke-width="1.75"
                stroke-linecap="round"
                stroke-linejoin="round"
              >
                <path d="M3 4v5h5M3.7 9A8.5 8.5 0 1 1 4 16M12 7.5V12l3.5 2" />
              </svg>
            </button>
            <div
              v-if="water && popover === 'recent'"
              class="jg-drop-pop jg-drop-recent"
              role="group"
              aria-label="本单提问记录"
            >
              <b>本单最近提问</b>
              <small v-if="!recent.length">还没有提问记录</small>
              <button
                v-for="q in recent"
                :key="q"
                type="button"
                class="jg-btn"
                @click="
                  () => {
                    popover = undefined
                    open(q)
                  }
                "
              >
                <Icon name="msg" /><span class="jg-clip">{{ q }}</span>
              </button>
            </div>
            <button
              v-if="!history || record"
              type="button"
              class="jg-btn jg-icon-btn"
              :disabled="status !== 'idle'"
              title="新建会话"
              aria-label="新建会话"
              @click="newSession"
            >
              <Icon name="new" />
            </button>
            <button
              type="button"
              v-if="!water || expanded"
              class="jg-btn jg-icon-btn jg-widget-enlarge"
              :aria-label="expanded ? '恢复大小' : '放大助手'"
              :title="expanded ? '恢复大小' : '放大助手'"
              @click="resize"
            >
              <Icon :name="expanded ? 'shrink' : 'expand'" />
            </button>
            <button
              type="button"
              class="jg-btn jg-icon-btn"
              aria-label="收起助手"
              title="收起助手"
              @click="close"
            >
              <Icon name="minus" :size="19" />
            </button>
          </template>
          <template #empty="{ suggest, ask }">
            <slot name="welcome" v-bind="scope" :ask="ask">
              <div class="jg-widget-intro">
                <span v-if="!water" class="jg-widget-emblem" aria-hidden="true"
                  ><slot name="avatar" v-bind="scope"><WidgetRobot /></slot
                ></span>
                <h3>{{ greeting || '有什么可以帮你？' }}</h3>
                <p v-if="description" class="jg-note">{{ description }}</p>
              </div>
              <div v-if="tips.length" class="jg-widget-tips">
                <button v-for="q in tips" :key="q" class="jg-btn" type="button" @click="suggest(q)">
                  <Icon name="spark" :size="16" /><span class="jg-grow">{{ q }}</span
                  ><Icon name="right" :size="15" />
                </button>
              </div>
            </slot>
          </template>
          <template v-if="$slots.message" #message="{ message, last }"
            ><slot name="message" v-bind="scope" :message="message" :last="last"
          /></template>
          <template v-if="$slots.approval" #approval="{ approval }"
            ><slot name="approval" v-bind="scope" :approval="approval"
          /></template>
          <template #actions>
            <div
              v-if="$slots.actions || barActions.length"
              class="jg-widget-actions"
              role="group"
              aria-label="快捷操作"
            >
              <slot name="actions" v-bind="scope" :actions="actions ?? []" :choose="choose">
                <button
                  v-for="a in barActions"
                  :key="a.id"
                  class="jg-btn jg-stroke"
                  type="button"
                  :disabled="a.disabled || (a.panel && !$slots.panel)"
                  @click="choose(a)"
                >
                  <Icon v-if="a.icon" :name="a.icon" :size="15" />{{ a.label }}
                </button>
              </slot>
            </div>
          </template>
          <template v-if="water" #context="{ locked }">
            <button
              type="button"
              class="jg-btn jg-icon-btn jg-drop-trigger jg-drop-plus"
              aria-label="更多操作"
              title="更多操作"
              :aria-expanded="popover === 'more'"
              @click="showExtra('more')"
            >
              <Icon name="add" :size="20" />
            </button>
            <div v-if="record" class="jg-record jg-drop-ref">
              <button
                type="button"
                class="jg-btn jg-drop-trigger"
                :disabled="!!recordAction?.disabled || (!!recordAction?.panel && !$slots.panel)"
                :aria-label="recordAction?.label || '当前单据'"
                :title="[record.recordId, record.title].filter(Boolean).join(' · ')"
                @click="recordInfo"
              >
                <Icon name="sheet" :size="14" /><span class="jg-clip">{{ record.recordId }}</span
                ><Icon name="down" :size="13" />
              </button>
              <button
                v-if="clearableRecord"
                type="button"
                aria-label="解除单据关联"
                class="jg-btn jg-icon-btn"
                :disabled="locked"
                @click="emit('clearRecord')"
              >
                <Icon name="close" :size="13" />
              </button>
            </div>
            <div v-if="popover === 'more'" class="jg-drop-pop" role="group" aria-label="助手菜单">
              <button
                v-for="a in menuActions"
                :key="a.id"
                type="button"
                class="jg-btn"
                :disabled="a.disabled || (!!a.panel && !slots.panel)"
                @click="choose(a)"
              >
                <Icon :name="a.icon || 'bolt'" />{{ a.label }}
              </button>
              <button
                v-if="recordAction && record"
                class="jg-btn"
                type="button"
                :disabled="recordAction.disabled || (!!recordAction.panel && !slots.panel)"
                @click="recordInfo"
              >
                <Icon name="sheet" />查看单据
              </button>
              <button type="button" class="jg-btn" @click="resize">
                <Icon :name="expanded ? 'shrink' : 'expand'" />{{ expanded ? '恢复大小' : '放大助手' }}
              </button>
            </div>
            <div v-if="record && popover === 'record'" class="jg-drop-pop jg-drop-info">
              <b>{{ record.title || record.recordId }}</b>
              <small>{{ record.recordId }} · 只核对本单</small>
            </div>
          </template>
          <template #composer="{ sessionId: current }"
            ><slot name="composer" v-bind="scope" :session-id="current"
          /></template>
        </JAgentChat>
        <div v-if="custom && slots.panel" v-show="inPanel" class="jg-widget-custom">
          <div class="jg-toolbar">
            <button type="button" class="jg-btn jg-icon-btn" aria-label="返回对话" @click="back">
              <Icon name="back" />
            </button>
            <h2 class="jg-title jg-grow jg-clip">{{ custom.title }}</h2>
            <span v-if="unread || status === 'approval'" class="jg-pill">{{
              status === 'approval' ? '待审批' : '新回复'
            }}</span>
            <button
              type="button"
              class="jg-btn jg-icon-btn"
              aria-label="收起助手"
              title="收起助手"
              @click="close"
            >
              <Icon name="minus" />
            </button>
          </div>
          <div :key="custom.id" ref="drawer" class="jg-widget-detail" tabindex="-1">
            <slot name="panel" :id="custom.id" v-bind="scope" />
          </div>
        </div>
      </section>
    </div>
  </Teleport>
</template>
