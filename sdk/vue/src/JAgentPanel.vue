<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, watch } from 'vue'
import type {
  DraftPatch,
  Fields,
  Panel,
  PanelAction,
  PanelItem,
  PanelView,
  RunResult,
} from '../../shared/protocol'
import { amendField, needsReview, recordChanged, serverValue, type Patch } from '../../shared/panel-drafts'
import { JAgentError } from './client'
import { useJAgent, type ComponentOptions } from './context'
import { useResource, useAction, riskNames, sensitive, fieldErrors } from './state'
import Icon from './Icon.vue'
import Message from './Message.vue'
import JAgentRun from './JAgentRun.vue'
import ApprovalDetails from './ApprovalDetails.vue'
import Prose from './Prose.vue'
const props = defineProps<
  ComponentOptions & {
    panelId?: string
    recordId?: string
    values?: Fields
    sessionId?: string
    hideRecords?: boolean
    readonlyFields?: string[]
    disabledActions?: string[]
  }
>()
const emit = defineEmits<{
  unavailable: [id: string, status: number]
  select: [item: PanelItem]
  loaded: [page: PanelView]
  panelUnavailable: [panelId: string, status: number]
  'update:panelId': [id: string]
  pendingChange: [pending: boolean]
  start: [runId: string, action: PanelAction]
  complete: [result: RunResult, action: PanelAction, item: PanelItem | undefined]
}>()
const uid = useId(),
  client = useJAgent(props.client)
const {
  value: panels,
  error: listError,
  loading: listLoading,
  refresh: loadPanels,
} = useResource(
  (signal) => (props.panelId ? Promise.resolve([] as Panel[]) : client.call('panels', undefined, { signal })),
  [() => props.panelId],
)
const choice = ref('')
const id = computed(() => props.panelId || choice.value || panels.value?.[0]?.id || '')
const {
  value: page,
  loading,
  error,
  refresh,
} = useResource(
  (signal) => (id.value ? client.call('panel', { id: id.value }, { signal }) : Promise.resolve(undefined)),
  [id],
  0,
  (status) => {
    reconcile(undefined)
    query.value = ''
    emit('panelUnavailable', id.value, status)
  },
)
const chosen = ref(''),
  query = ref(''),
  values = ref<Fields>(Object.create(null))
const reviewing = ref(false),
  submitted = ref(false),
  form = ref<HTMLElement>(),
  runId = ref(''),
  running = ref(false)
const action = shallowRef<PanelAction>(),
  target = shallowRef<PanelItem>()
const { busy, failure, perform, reset } = useAction()
const pending = computed(() => running.value || busy.value)
const refreshing = computed(() => loading.value || listLoading.value)
const locked = computed(() => pending.value || refreshing.value || !!error.value || !!listError.value)
// Lock the host's record selector before awaiting the run ID, even on a slow gateway.
watch(pending, (value) => emit('pendingChange', value), { flush: 'sync' })
onBeforeUnmount(() => {
  if (pending.value) emit('pendingChange', false)
})
const items = computed(() => page.value?.items ?? [])
const item = computed(() => {
  const key = props.recordId ?? chosen.value
  if (key) return items.value.find((i) => i.id === key)
  if (!props.values) return items.value[0]
  return undefined
})
const missing = computed(() => {
  const bound = page.value?.spec.recordField
  if (!item.value) return !!(props.recordId ?? chosen.value) || (!!bound && !props.values)
  return !!bound && serverValue(item.value, bound) !== item.value.id
})
const showList = computed(() => !props.recordId && !props.hideRecords && items.value.length > 0)
const matches = computed(() =>
  items.value.filter((i) =>
    [i.title, i.subtitle, i.id, i.status].join(' ').toLowerCase().includes(query.value.trim().toLowerCase()),
  ),
)
const fields = computed(() => page.value?.spec.fields ?? [])
const remoteErrors = ref<Fields>({})
const errors = computed(() => ({ ...remoteErrors.value, ...fieldErrors(fields.value, values.value) }))
type Draft = { panel: string; record?: string; initial?: Fields; edits: Patch }
const drafts = new Map<string, Draft>()
const edits = shallowRef<Patch>()
const conflicts = computed(() =>
  fields.value.filter(({ id }) => needsReview(edits.value?.get(id), sourceValue(id))),
)
const blocked = computed(() => locked.value || missing.value || conflicts.value.length > 0)
const previousInput = shallowRef<Fields>()
const staleRead = computed(() => {
  if (!runId.value || running.value || action.value?.risk !== 'READ') return ''
  if (recordChanged(target.value, item.value)) return '单据已更新，以下是此前的分析'
  if (
    previousInput.value &&
    Object.entries(previousInput.value).some(([key, value]) => values.value[key] !== value)
  )
    return '表单已修改，以下是此前的分析'
  return ''
})
const recordKey = computed(() =>
  JSON.stringify([
    id.value,
    props.recordId ?? item.value?.id ?? null,
    props.sessionId ?? null,
    Object.entries(props.values ?? {}).sort(([a], [b]) => a.localeCompare(b)),
  ]),
)
function fixed(field: string) {
  return (!!item.value && page.value?.spec.recordField === field) || !!props.readonlyFields?.includes(field)
}
function initialValue(item: PanelItem | undefined, initial: Fields | undefined, field: string) {
  return initial && Object.hasOwn(initial, field) ? initial[field] : serverValue(item, field)
}
function sourceValue(field: string) {
  if (item.value && page.value?.spec.recordField === field) return item.value.id
  return initialValue(item.value, props.values, field)
}
function remember(patch: Patch) {
  edits.value = patch
  if (patch.size)
    drafts.set(recordKey.value, {
      panel: id.value,
      record: item.value?.id,
      initial: props.values && { ...props.values },
      edits: patch,
    })
  else drafts.delete(recordKey.value)
}
// Reconcile off-screen rows too. An edit already saved elsewhere must never reappear later.
function reconcile(view: PanelView | undefined) {
  const records = new Map(view?.items.map((row) => [row.id, row]))
  const keys = new Set(view?.spec.fields.map((f) => f.id))
  for (const [key, draft] of drafts) {
    if (draft.panel !== id.value) continue
    const row = draft.record ? records.get(draft.record) : undefined
    if (!view || (draft.record ? !row : !draft.initial && records.size > 0)) {
      drafts.delete(key)
      continue
    }
    const retained = new Map(
      [...draft.edits].filter(
        ([field, edit]) =>
          keys.has(field) &&
          field !== view.spec.recordField &&
          initialValue(row, draft.initial, field) !== edit.value,
      ),
    )
    if (retained.size) draft.edits = retained
    else drafts.delete(key)
  }
}
// A draft is a patch. Server refreshes must update fields that were never edited.
function fill() {
  remoteErrors.value = {}
  const patch = missing.value ? undefined : drafts.get(recordKey.value)?.edits
  const usable = new Map([...(patch ?? [])].filter(([key]) => !fixed(key)))
  if (patch && patch.size !== usable.size) remember(usable)
  else edits.value = usable
  values.value = Object.fromEntries(
    fields.value.map(({ id }) => [id, usable.get(id)?.value ?? sourceValue(id)]),
  )
}
function clear() {
  reset()
  reviewing.value = false
  submitted.value = false
  runId.value = ''
  action.value = target.value = undefined
  previousInput.value = undefined
  running.value = false
}
function restore() {
  clear()
  fill()
}
watch(id, () => {
  chosen.value = query.value = ''
  clear()
})
watch([recordKey, () => !!page.value], restore)
watch(page, (view) => {
  if (!view) {
    fill()
    return
  }
  if (!chosen.value && !props.recordId && !props.values) chosen.value = view.items[0]?.id ?? ''
  reconcile(view)
  fill()
  emit('loaded', view)
})
watch(() => props.readonlyFields?.join('\0'), fill)
watch(
  () => [props.recordId, props.sessionId],
  () => {
    chosen.value = ''
    restore()
  },
)
function edit(field: string, text: string) {
  applyEdit(field, text, false)
}
function applyEdit(field: string, text: string, keep: boolean) {
  if (locked.value || missing.value || fixed(field) || !fields.value.some((f) => f.id === field)) return
  remoteErrors.value = {}
  values.value[field] = text
  remember(amendField(edits.value, field, sourceValue(field), text, keep))
}
function change(event: Event, field: string) {
  edit(field, (event.target as HTMLInputElement).value)
}
function select(entry: PanelItem) {
  if (locked.value) return
  chosen.value = entry.id
  emit('select', entry)
}
function switchPanel(event: Event) {
  choice.value = (event.target as HTMLSelectElement).value
  emit('update:panelId', choice.value)
}
function resetFields() {
  drafts.delete(recordKey.value)
  restore()
}
function submit(selected: PanelAction) {
  const op = page.value?.spec.actions.find((a) => a.id === selected.id)
  if (!op || blocked.value || op.risk === 'DENY' || props.disabledActions?.includes(op.id)) return
  submitted.value = true
  remoteErrors.value = {}
  if (Object.keys(errors.value).length) {
    void nextTick(() =>
      form.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus({ preventScroll: true }),
    )
    return
  }
  const fields = Object.fromEntries(Object.entries(values.value).map(([k, v]) => [k, v.trim()]))
  const bound = page.value?.spec.recordField
  const record = bound && item.value ? { panelId: id.value, recordId: item.value.id } : undefined
  if (bound && record && fields[bound] !== record.recordId) {
    remoteErrors.value = { [bound]: '操作目标与所选记录不一致，请重新选择单据' }
    return
  }
  target.value = item.value
  previousInput.value = { ...values.value }
  action.value = op
  runId.value = ''
  void perform(
    (signal) =>
      client.call(
        'act',
        { id: id.value, action: op.id, fields, session: props.sessionId, record },
        { signal },
      ),
    (run) => {
      runId.value = run.id
      running.value = true
      emit('start', run.id, op)
    },
    (e) => {
      if (!(e instanceof JAgentError && e.field && page.value?.spec.fields.some((f) => f.id === e.field)))
        return false
      remoteErrors.value = { [e.field]: e.message }
      void nextTick(() => form.value?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
      return true
    },
  )
}
function unavailable(id: string, status: number) {
  if (id !== runId.value) return
  running.value = reviewing.value = false
  emit('unavailable', id, status)
}
function finish(result: RunResult) {
  if (result.id !== runId.value || !running.value || !action.value) return
  running.value = false
  if (result.status === 'SUCCEEDED') {
    if (sensitive(action.value.risk)) {
      drafts.delete(recordKey.value)
      submitted.value = false
    }
    void refresh()
  }
  emit('complete', result, action.value, target.value)
}
// A host can fill one draft field without submitting an operation. Check the current record at click time.
function draftValue(recordId: string, field: string) {
  if (!page.value || missing.value || item.value?.id !== recordId || !Object.hasOwn(values.value, field))
    return undefined
  return values.value[field]
}
function canFill(recordId: string, field: string, value: string, expected?: string): boolean {
  const current = draftValue(recordId, field)
  const definition = fields.value.find((f) => f.id === field)
  if (
    current === undefined ||
    !definition ||
    blocked.value ||
    fixed(field) ||
    (expected !== undefined && current !== expected) ||
    typeof value !== 'string' ||
    value.length > 16000
  )
    return false
  if (value && Object.keys(fieldErrors([definition], { [field]: value })).length) return false
  return true
}
function setDraftField(recordId: string, field: string, value: string, expected?: string): boolean {
  if (!canFill(recordId, field, value, expected)) return false
  edit(field, value)
  return true
}
/** Apply the entire selection or nothing. A later manual edit also invalidates undo. */
function patchDraft(recordId: string, changes: readonly DraftPatch[], reverse = false): boolean {
  if (!Array.isArray(changes) || changes.length === 0 || changes.length > fields.value.length) return false
  const seen = new Set<string>()
  const entries: [string, string][] = []
  for (const change of changes) {
    if (
      !change ||
      typeof change.before !== 'string' ||
      typeof change.after !== 'string' ||
      seen.has(change.field)
    )
      return false
    const [expected, value] = reverse ? [change.after, change.before] : [change.before, change.after]
    if (!canFill(recordId, change.field, value, expected)) return false
    seen.add(change.field)
    entries.push([change.field, value])
  }
  let patch: Patch = edits.value ?? new Map()
  for (const [field, value] of entries) {
    patch = amendField(patch, field, sourceValue(field), value)
  }
  remember(patch)
  remoteErrors.value = {}
  values.value = { ...values.value, ...Object.fromEntries(entries) }
  return true
}
// An explicit host refresh may carry newer information than an in-flight read.
// useResource aborts the previous read and ignores late results from host bridges.
async function refreshPanel() {
  if (pending.value) return
  if (id.value) await refresh()
  else await loadPanels()
}
defineExpose({
  patchDraft,
  draftValue,
  setDraftField,
  refresh: refreshPanel,
  reset: () => {
    if (!locked.value) resetFields()
  },
})
</script>
<template>
  <section class="jg-kit jg-page jg-panel" :data-theme="theme" aria-label="业务面板">
    <div class="jg-toolbar">
      <span class="jg-mark"><Icon name="blocks" :size="19" /></span>
      <div class="jg-grow">
        <select
          v-if="!panelId && panels && panels.length > 1"
          :value="id"
          class="jg-select jg-heading-select"
          aria-label="选择业务面板"
          :disabled="pending || refreshing || !!listError"
          @change="switchPanel"
        >
          <option v-for="p in panels" :key="p.id" :value="p.id">{{ p.title }}</option>
        </select>
        <h2 v-else class="jg-title">{{ page?.spec.title ?? '业务面板' }}</h2>
        <div v-if="page?.spec.description" class="jg-note">{{ page.spec.description }}</div>
      </div>
      <slot name="toolbar" :panel="page?.spec" :item="item" />
      <button
        type="button"
        class="jg-btn jg-icon-btn"
        title="刷新面板"
        aria-label="刷新面板"
        :disabled="refreshing || pending"
        @click="refreshPanel"
      >
        <Icon name="refresh" />
      </button>
    </div>
    <Message v-if="listError" :error="listError" @retry="loadPanels()" />
    <Message
      v-else
      :error="error"
      :loading="!page && (loading || listLoading)"
      :empty="!id ? '此工作区暂未注册业务面板' : ''"
      @retry="refresh()"
    />
    <div v-if="page" :class="showList ? 'jg-split' : 'jg-stack'">
      <div v-if="showList" class="jg-list">
        <input
          v-if="items.length > 4 || query"
          v-model="query"
          class="jg-input"
          aria-label="查找单据"
          placeholder="查找单据"
        />
        <button
          v-for="entry in matches"
          :key="entry.id"
          type="button"
          class="jg-item"
          :aria-pressed="entry.id === item?.id"
          :disabled="locked"
          @click="select(entry)"
        >
          <span class="jg-row"
            ><strong class="jg-clip">{{ entry.title }}</strong
            ><span class="jg-grow" />
            <span
              v-if="entry.status"
              class="jg-pill"
              :data-tone="
                entry.indicator === 'SUCCESS'
                  ? 'good'
                  : entry.indicator === 'ATTENTION'
                    ? 'warn'
                    : entry.indicator === 'ERROR'
                      ? 'bad'
                      : 'neutral'
              "
              >{{ entry.status }}</span
            >
          </span>
          <span class="jg-note jg-clip">{{ entry.subtitle }}</span>
        </button>
        <Message v-if="!matches.length" empty="没有匹配的单据" />
      </div>
      <div v-if="missing" role="alert" class="jg-alert">单据已失效或无法查看，请重新选择</div>
      <div v-else ref="form" class="jg-stack">
        <slot name="record" :item="item" :panel="page.spec" :values="values">
          <div v-if="item && !showList" class="jg-row jg-wrap">
            <strong>{{ item.title }}</strong><span class="jg-note">{{ item.subtitle }}</span
            ><span class="jg-pill">{{ item.status }}</span>
          </div>
        </slot>
        <div v-show="!reviewing" class="jg-stack">
          <slot
            name="fields"
            :fields="fields"
            :values="values"
            :errors="submitted ? errors : {}"
            :set-field="edit"
            :disabled="locked"
          >
            <div
              class="jg-grid"
              :class="{
                'jg-three': fields.filter((f) => f.kind !== 'MULTILINE').length === 3 && fields.length <= 4,
              }"
            >
              <label
                v-for="field in fields"
                :key="field.id"
                class="jg-field"
                :class="{ 'jg-full': field.kind === 'MULTILINE' }"
              >
                <span
                  >{{ field.label
                  }}<span v-if="field.required" class="jg-required" aria-hidden="true"> *</span></span
                >
                <select
                  v-if="field.kind === 'CHOICE'"
                  class="jg-select"
                  :value="values[field.id] ?? ''"
                  :disabled="locked || fixed(field.id)"
                  :aria-label="field.label"
                  :aria-required="field.required"
                  :aria-invalid="submitted && !!errors[field.id]"
                  :aria-describedby="uid + field.id"
                  @change="change($event, field.id)"
                >
                  <option value="">请选择</option>
                  <option v-for="v in field.choices" :key="v" :value="v">{{ v }}</option>
                </select>
                <textarea
                  v-else-if="field.kind === 'MULTILINE'"
                  class="jg-input"
                  rows="3"
                  maxlength="16000"
                  :value="values[field.id]"
                  :readonly="fixed(field.id)"
                  :disabled="locked"
                  :placeholder="field.hint"
                  :aria-label="field.label"
                  :aria-required="field.required"
                  :aria-invalid="submitted && !!errors[field.id]"
                  :aria-describedby="uid + field.id"
                  @input="change($event, field.id)"
                />
                <input
                  v-else
                  class="jg-input"
                  :value="values[field.id]"
                  :readonly="fixed(field.id)"
                  :disabled="locked"
                  :type="field.kind === 'DATE' ? 'date' : 'text'"
                  :inputmode="
                    field.kind === 'INTEGER' ? 'numeric' : field.kind === 'DECIMAL' ? 'decimal' : 'text'
                  "
                  maxlength="16000"
                  :placeholder="field.hint"
                  :aria-label="field.label"
                  :aria-required="field.required"
                  :aria-invalid="submitted && !!errors[field.id]"
                  :aria-describedby="uid + field.id"
                  @input="change($event, field.id)"
                  @keydown.enter.prevent
                />
                <span
                  :id="uid + field.id"
                  :class="submitted && errors[field.id] ? 'jg-invalid' : 'jg-note'"
                  >{{
                    submitted && errors[field.id]
                      ? errors[field.id]
                      : field.kind === 'CHOICE'
                        ? field.hint
                        : ''
                  }}</span
                >
              </label>
            </div>
          </slot>
          <div
            v-for="field in conflicts"
            :key="field.id"
            class="jg-field-review jg-stack jg-tight"
            role="group"
            :aria-label="field.label + '变更'"
          >
            <strong class="jg-row" role="status"
              ><Icon name="info" />{{ field.label }}已更新，请核对后再操作</strong
            >
            <div class="jg-compare-values">
              <div>
                <span class="jg-note">最新值</span>
                <div>{{ sourceValue(field.id) || '（空）' }}</div>
              </div>
              <div>
                <span class="jg-note">我的输入</span>
                <div>{{ values[field.id] || '（空）' }}</div>
              </div>
            </div>
            <div class="jg-row jg-wrap">
              <button
                type="button"
                class="jg-btn jg-stroke"
                :disabled="locked"
                @click="edit(field.id, sourceValue(field.id))"
              >
                采用最新值
              </button>
              <button
                type="button"
                class="jg-btn jg-stroke"
                :disabled="locked"
                @click="applyEdit(field.id, values[field.id], true)"
              >
                保留我的输入
              </button>
            </div>
          </div>
          <details v-if="Object.keys(page.spec.flow ?? {}).length" class="jg-details">
            <summary>处理流程</summary>
            <div v-for="(deps, node) in page.spec.flow" :key="node" class="jg-note">
              {{ page.spec.nodeLabels[node] ?? node }} ·
              {{
                deps.length ? '前置步骤 ' + deps.map((d) => page?.spec.nodeLabels[d] ?? d).join('、') : '起点'
              }}
            </div>
          </details>
          <slot name="actions" :actions="page.spec.actions" :submit="submit" :disabled="blocked">
            <div class="jg-row jg-wrap jg-actions">
              <button type="button" class="jg-btn" :disabled="locked" @click="resetFields">重置</button
              ><span class="jg-grow" />
              <button
                v-for="op in page.spec.actions"
                :key="op.id"
                type="button"
                class="jg-btn"
                :class="sensitive(op.risk) ? 'jg-primary' : 'jg-soft'"
                :disabled="blocked || op.risk === 'DENY' || disabledActions?.includes(op.id)"
                :title="riskNames[op.risk]"
                @click="submit(op)"
              >
                <Icon :name="sensitive(op.risk) ? 'shield' : 'spark'" />{{ op.label }}
              </button>
            </div>
          </slot>
        </div>
        <div v-if="busy" class="jg-note" role="status">正在提交「{{ action?.label }}」，请稍候…</div>
        <div v-if="$slots.fields && Object.keys(remoteErrors).length" class="jg-alert" role="alert">
          {{ Object.values(remoteErrors)[0] }}
        </div>
        <Message :error="failure" />
        <div v-if="staleRead" class="jg-row jg-field-review" role="status">
          <Icon name="info" />{{ staleRead }}。请重新核对后再采用。
        </div>
        <JAgentRun
          v-if="runId"
          :key="runId"
          :client="client"
          :run-id="runId"
          compact
          @complete="finish"
          @unavailable="unavailable"
          @change="(view) => (reviewing = !!view.run.approvals.length)"
        >
          <template #operation="{ approval }"
            ><div>
              {{ action?.label }} <span class="jg-note">· {{ approval.path }} / {{ approval.tool }}</span>
            </div></template
          >
          <template #approval="{ approval }"
            ><slot name="approval" :approval="approval" :action="action" :item="target"
              ><ApprovalDetails :approval="approval" :fields="fields" :action="action" /></slot
          ></template>
          <template #result="{ result }">
            <slot name="result" :result="result" :action="action" :item="target">
              <Prose v-if="result.text" :text="result.text" controls />
              <div v-if="result.error" role="alert" class="jg-alert">
                {{
                  result.error.includes('Tool denied by policy or user')
                    ? '操作已被拒绝，未执行本次写入。'
                    : result.error
                }}
              </div>
            </slot>
          </template>
        </JAgentRun>
      </div>
    </div>
  </section>
</template>
