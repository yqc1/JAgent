<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { View, ReviewEvidence, ReviewChange } from '../../shared/protocol'
import { useTeamReview, type TeamReviewProps } from './useTeamReview'
import { choicesFor, stepProblem, toggleCapability } from '../../shared/plan'
import Icon from './Icon.vue'
import Message from './Message.vue'

const props = withDefaults(defineProps<TeamReviewProps>(), { allowRework: true })
const emit = defineEmits<{
  'update:boardId': [id: string]
  change: [view: View]
  workspace: [id: string]
  adopted: [recordId: string, project: string]
  applied: [recordId: string, changes: readonly ReviewChange[]]
  undone: [recordId: string]
}>()
const {
  draft,
  board,
  view,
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
} = useTeamReview(props, {
  bound: (value) => emit('update:boardId', value),
  changed: (next) => emit('change', next),
})
const en = computed(() => props.locale === 'en')
const label = (zh: string, english: string) => (en.value ? english : zh)
const page = ref<'overview' | 'log' | 'source' | 'task' | 'retry'>('overview')
const selected = ref(''),
  row = ref(0),
  from = ref(0)
const feedback = ref(''),
  applied = ref(false),
  rejected = ref(false)
const picks = ref<string[]>([])
const inserted = ref<ReviewChange[]>([])
const stale = computed(() => review.value?.staleTasks ?? [])
const changes = computed(() => review.value?.changes ?? [])
const selectedChanges = computed(() =>
  changes.value.filter((c) => !props.selectable || picks.value.includes(c.field)),
)
const hasPrevious = computed(() => changes.value.some((c) => c.previous != null))
const changed = computed(() => changes.value.some((c) => c.previous != null && c.previous !== c.after))
const showChange = (c: ReviewChange, value: string) =>
  value ? value + (c.unit ? ' ' + c.unit : '') : label('未填写', 'Empty')
const steps = computed(() => draft.value?.steps ?? tasks.value)
const member = computed(() => steps.value[row.value])
const before = computed(() => draft.value?.steps[row.value])
const status = computed(() => final.value?.status)
const preview = computed(() => !!draft.value)
const choices = computed(() =>
  before.value && catalog.value ? choicesFor(before.value, catalog.value.library) : undefined,
)
const issues = computed(() => draft.value?.steps.map((s) => stepProblem(s, catalog.value!.library)) ?? [])
const source = computed(() => review.value?.sources[from.value])
const invalid = computed(() => !!impact.value && impact.value.expectedVersion !== board.value?.version)
const messages = computed(
  () =>
    board.value?.messages.filter((m) =>
      ['reply', 'question', 'message', 'return', 'pass'].includes(m.kind),
    ) ?? [],
)
const title = computed(() => props.title || board.value?.title || props.goal)
const current = computed(() => tasks.value[row.value])
const delivery = computed(() => board.value?.files.find((f) => f.id === current.value?.output))
const pending = computed(() => tasks.value.find((t) => ['failed', 'paused', 'stopped'].includes(t.status)))
const canResume = computed(() => {
  const t = pending.value
  return (
    t &&
    !t.managed &&
    t.spec.tools.every((name) =>
      catalog.value?.library.tools.some((tool) => tool.id === name && ['READ', 'DRAFT'].includes(tool.risk)),
    )
  )
})
const state = computed(() => {
  if (preview.value) return label('待派发', 'Ready')
  if (pending.value) return label('需处理', 'Paused')
  if (stale.value.length) return label('依据已更新', 'Source changed')
  if (question.value) return label('等你确认', 'Your call')
  if (status.value === 'review') return label('待验收', 'Review')
  if (status.value === 'done') return label('已采纳', 'Accepted')
  return label('执行中', 'Running')
})
const version = (id: string) => {
  const t = tasks.value.find((task) => task.id === id)
  return board.value?.files.find((f) => f.id === t?.output)?.version ?? 0
}
const recalc = computed(() => tasks.value.some((t) => version(t.id) > 1))
function person(id: string) {
  if (id === 'me') return label('你', 'You')
  if (id === 'atlas') return label('小岚', 'Coordinator')
  const spec = steps.value.find((t) => t.id === id)?.spec
  return catalog.value?.library.roles.find((r) => r.id === spec?.agent)?.label ?? spec?.title ?? id
}
function chooseSource() {
  if (!source.value) return
  selected.value = source.value.value ?? source.value.project
  page.value = 'overview'
}
function evidence(i: number) {
  from.value = i
  page.value = 'source'
}
function showTask(i: number) {
  row.value = i
  page.value = 'task'
}
function setSkill(id: string) {
  if (before.value && draft.value && catalog.value)
    draft.value.steps[row.value] = toggleCapability(before.value, catalog.value.library, 'skills', id)
}
function sourceLabel(e: ReviewEvidence) {
  return (e.value ?? e.project).split(' · ').at(-1)
}
function sourceCode(e: ReviewEvidence) {
  const bits = (e.value ?? e.project).split(' · ')
  return bits.length > 1 ? bits[0] : ''
}
function fill() {
  const data = review.value
  if (
    !data ||
    data.submitted ||
    stale.value.length ||
    data.panelId !== props.record.panelId ||
    data.recordId !== props.record.recordId ||
    status.value !== 'done'
  )
    return
  const patch = selectedChanges.value.map((c) => ({ ...c }))
  if (props.fillDraft && changes.value.length && !patch.length) return
  rejected.value = false
  try {
    if (props.fillDraft && !props.fillDraft(props.record, data, patch)) {
      rejected.value = true
      return
    }
    inserted.value = patch
    applied.value = true
    emit('adopted', data.recordId, data.project)
    if (props.fillDraft) emit('applied', data.recordId, patch)
  } catch {
    rejected.value = true
  }
}
function undo() {
  if (!props.undoDraft || !applied.value || !inserted.value.length || busy.value) return
  try {
    if (!props.undoDraft(props.record, inserted.value)) {
      rejected.value = true
      return
    }
    inserted.value = []
    rejected.value = false
    applied.value = false
    emit('undone', props.record.recordId)
  } catch {
    rejected.value = true
  }
}
async function accept() {
  const delivery = final.value?.output
  if (busy.value || !delivery || stale.value.length || applied.value) return
  if (status.value === 'review' && !(await approve())) return
  if (delivery === final.value?.output) fill()
}
function updated(id: string) {
  return review.value?.recomputed?.length ? review.value.recomputed.includes(id) : version(id) > 1
}
watch(
  () => final.value?.output,
  () => {
    picks.value = changes.value.map((c) => c.field)
    applied.value = rejected.value = false
    inserted.value = []
  },
  { immediate: true },
)
async function askRetry(id: string) {
  if (!id || busy.value) return
  if (page.value !== 'retry')
    feedback.value = label(
      '请按最新原始凭证重新核对，说明结论是否变化。',
      'Check the latest source and explain what changed.',
    )
  page.value = 'retry'
  await inspect(id)
}
async function rerun() {
  if (await rework(feedback.value)) page.value = 'overview'
}
function showLog() {
  page.value = page.value === 'log' ? 'overview' : 'log'
}
watch(
  [() => props.record.recordId, () => props.record.panelId, () => props.preset, () => props.boardId],
  () => {
    selected.value = ''
    applied.value = rejected.value = false
    page.value = 'overview'
  },
)
watch(
  () => question.value?.id,
  () => {
    selected.value = ''
  },
)
defineExpose({ refresh: load, history: showLog })
</script>
<template>
  <section
    class="jg-kit jg-team-review"
    :data-theme="theme"
    :aria-label="label('团队复核', 'Team review')"
    :lang="en ? 'en' : 'zh-CN'"
  >
    <div class="jr-heading">
      <button
        v-if="page !== 'overview'"
        type="button"
        class="jg-btn jg-icon-btn"
        :aria-label="label('返回复核', 'Back to review')"
        @click="page = 'overview'"
      >
        <Icon name="back" />
      </button>
      <h3 class="jg-clip">
        {{
          page === 'overview'
            ? title
            : page === 'log'
              ? label('交接记录', 'Handoffs')
              : page === 'source'
                ? label('核对依据', 'Source evidence')
                : page === 'retry'
                  ? label('退回一项', 'Rework a branch')
                  : member?.spec.title
        }}
      </h3>
      <span v-if="page === 'overview'" class="jr-id">{{ record.recordId }}</span>
      <button
        v-if="board && !preview"
        type="button"
        class="jg-btn jg-icon-btn"
        :aria-label="label('查看交接记录', 'Handoffs')"
        :aria-pressed="page === 'log'"
        @click="showLog"
      >
        <Icon name="msg" />
      </button>
      <button
        v-if="board && !preview && showWorkspace"
        type="button"
        class="jg-btn jg-icon-btn"
        aria-label="打开完整任务板"
        title="打开完整任务板"
        @click="emit('workspace', board.id)"
      >
        <Icon name="expand" />
      </button>
    </div>
    <Message :error="problem" :loading="busy && !steps.length" @retry="load" />
    <div v-if="reconnecting" class="jr-note" role="status">
      {{ label('正在重新连接任务板…', 'Reconnecting…') }}
    </div>
    <template v-if="page === 'overview' && steps.length">
      <div
        class="jr-graph"
        :class="{ 'jr-fork': steps.length === 3 && steps[2].spec.deps.length === 2 }"
        :aria-label="label('任务依赖', 'Dependencies')"
      >
        <template v-for="(task, i) in steps" :key="task.id">
          <div v-if="i === 2" class="jr-link" aria-hidden="true"><i /><i /><i /></div>
          <button
            type="button"
            class="jr-task"
            :data-step="task.id"
            :class="{ 'jr-main': i === steps.length - 1, 'jr-stale': stale.includes(task.id) }"
            @click="showTask(i)"
          >
            <span class="jr-icon" :data-step="i"
              ><Icon :name="icons?.[i] ?? (i === steps.length - 1 ? 'blocks' : 'sheet')" :size="21"
            /></span>
            <span class="jr-who">
              <b>{{ task.spec.title }}</b>
              <small v-if="preview">{{
                task.spec.deps.length ? label('等待上游', 'After checks') : label('可并行', 'Parallel')
              }}</small>
              <small v-else-if="recalc && version(task.id)"
                >{{ updated(task.id) ? label('已更新', 'Updated') : label('已沿用', 'Reused') }} · v{{
                  version(task.id)
                }}</small
              >
              <small v-else-if="i < steps.length - 1">{{
                review?.sources.find((e) => e.taskId === task.id)?.source ??
                review?.sources[i]?.source ??
                person(task.id)
              }}</small>
              <small v-else-if="question">{{ label('发现一处分歧', 'Conflicting sources') }}</small>
              <small v-else>{{ person(task.id) }}</small>
            </span>
            <span v-if="i === steps.length - 1" class="jr-state" :data-ready="status === 'done'">{{
              state
            }}</span>
            <span v-else-if="tasks[i]?.status === 'done' && !stale.includes(task.id)" class="jr-done"
              ><Icon name="check" :size="13"
            /></span>
            <Icon v-else-if="preview" name="right" :size="14" />
            <Icon v-else-if="stale.includes(task.id)" name="refresh" />
            <span v-else class="jg-pulse" />
          </button>
        </template>
      </div>
      <div v-if="review?.submitted" class="jr-note">
        {{ label('原单已送审，请回到原单查看。', 'This record has been submitted.') }}
      </div>
      <div v-else-if="preview" class="jr-main-view">
        <h4>{{ label('确认这份分工', 'Check the plan') }}</h4>
        <p>{{ goal }}</p>
        <p class="jr-note">
          {{
            label(
              '点任务查看工具、技能和预算。确认后才会启动，不会自动送审。',
              'Inspect a role before starting. No automatic submission.',
            )
          }}
        </p>
        <div v-if="issues.some(Boolean)" class="jg-alert" role="alert">{{ issues.find(Boolean) }}</div>
        <div class="jr-footer">
          <button type="button" class="jg-btn" @click="showTask(0)">
            <Icon name="tune" /> {{ label('调整分工', 'Configure') }}
          </button>
          <button
            type="button"
            class="jg-btn jg-primary"
            :disabled="busy || issues.some(Boolean)"
            @click="launch"
          >
            {{ label('开始协作', 'Start team') }} <Icon name="forward" />
          </button>
        </div>
      </div>
      <div v-else-if="stale.length && (pending || question)" class="jr-main-view">
        <h4>{{ label('等待期间原文有更新', 'Evidence changed while waiting') }}</h4>
        <p role="alert">
          {{
            label(
              '上次提问已停用。请先核对变更的凭证，再根据最新原文决定。',
              'The old question is closed. Check the revised records before deciding.',
            )
          }}
        </p>
        <div class="jr-footer">
          <button
            v-if="allowRework !== false"
            type="button"
            class="jg-btn jg-primary"
            :disabled="busy"
            @click="askRetry(stale[0])"
          >
            {{ label('核对最新凭证', 'Check changes') }}
          </button>
        </div>
      </div>
      <div v-else-if="pending" class="jr-main-view">
        <h4>{{ pending.spec.title }}</h4>
        <p role="status">
          {{
            pending.summary === 'Run deadline exceeded'
              ? label(
                  '执行超时。请核对已完成的步骤后重试。',
                  'Run timed out. Check completed work before retrying.',
                )
              : pending.summary
          }}
        </p>
        <p v-if="canResume">
          {{
            label(
              '从本项开头重新执行，已完成的前置交付仍保留。',
              'Restart this step and keep completed inputs.',
            )
          }}
        </p>
        <div class="jr-footer">
          <button type="button" class="jg-btn jg-stroke" :disabled="busy" @click="load">
            {{ label('刷新状态', 'Refresh') }}
          </button>
          <button
            v-if="canResume"
            type="button"
            class="jg-btn jg-primary"
            :disabled="busy"
            @click="resume(pending.id)"
          >
            {{ label('继续核对', 'Retry step') }}
          </button>
        </div>
      </div>
      <div v-else-if="question && review" class="jr-main-view">
        <h4>{{ question.text }}</h4>
        <p>
          {{
            label(
              '请核对原文，再把决定发给汇总员。',
              'Check either source, then send one decision to the team.',
            )
          }}
        </p>
        <slot name="choices" :question="question" :sources="review.sources" :answer="answer" :busy="busy">
          <div class="jr-picks" role="group" :aria-label="label('选择答复', 'Choose a response')">
            <div v-for="(e, i) in review.sources" :key="e.sourceId" class="jr-pick">
              <button
                type="button"
                :aria-pressed="selected === (e.value ?? e.project)"
                :disabled="busy"
                @click="selected = e.value ?? e.project"
              >
                <span class="jr-radio" /><b>{{ sourceLabel(e) }}</b
                ><small>{{ sourceCode(e) }}</small>
              </button>
              <button type="button" class="jr-cite" @click="evidence(i)">
                {{ e.source }} <Icon name="out" :size="14" />
              </button>
            </div>
          </div>
          <div class="jr-footer">
            <button type="button" class="jg-btn" @click="showTask(0)">
              <Icon name="users" />{{ label('分工详情', 'Role details') }}
            </button>
            <button
              type="button"
              class="jg-btn jg-primary"
              :disabled="busy || !selected"
              @click="answer(selected)"
            >
              {{ label('答复并继续', 'Resolve') }} <Icon name="forward" />
            </button>
          </div>
        </slot>
      </div>
      <div v-else-if="review && ['review', 'done'].includes(status ?? '')" class="jr-main-view">
        <h4 role="status">
          {{
            applied
              ? label('已采纳复核意见', 'Review accepted')
              : stale.length
                ? label('凭证有更新，请重新核对', 'A source has changed')
                : status === 'done'
                  ? label('意见已通过', 'Approved')
                  : hasPrevious
                    ? changed
                      ? label('复核结论有变化', 'The result changed')
                      : label('复核结论未变', 'Same conclusion')
                    : label('复核意见已就绪', 'Ready to review')
          }}
        </h4>
        <slot
          name="result"
          :view="view"
          :review="review"
          :applied="applied"
          :changes="changes"
          :selected="selectedChanges"
        >
          <p v-if="stale.length" role="alert">
            {{
              label(
                '旧结论已停用。请退回有变化的步骤，保留其他交付。',
                'The previous result is blocked. Recheck the changed source.',
              )
            }}
          </p>
          <p v-else-if="applied && fillDraft">
            {{
              review.project
                ? label('项目已填入草稿，尚未送审。', 'Draft updated. Nothing was submitted.')
                : label('已填写所选字段，未提交业务。', 'Selected fields filled. Nothing was submitted.')
            }}
          </p>
          <p v-else-if="review.note">{{ review.note }}</p>
          <div
            v-if="changes.length"
            class="jr-changes"
            :aria-label="label('草稿变更', 'Draft changes')"
            role="group"
          >
            <div
              v-for="c in changes"
              :key="c.field"
              class="jr-change"
              :data-field="c.field"
              :data-stale="!!stale.length"
            >
              <label v-if="selectable && fillDraft && !applied && !stale.length" class="jr-select">
                <input v-model="picks" type="checkbox" :value="c.field" :disabled="busy" />{{ c.label }}
              </label>
              <span v-else class="jr-field">{{ c.label }}</span>
              <div class="jr-values">
                <span v-if="c.before !== c.after" class="jr-before">{{ showChange(c, c.before) }}</span>
                <Icon v-if="c.before !== c.after" name="forward" :size="14" />
                <strong>{{ showChange(c, c.after) }}</strong>
                <small v-if="c.before === c.after">{{ label('与原单一致', 'Same as record') }}</small>
                <small v-if="applied && !picks.includes(c.field)">{{ label('未填入', 'Skipped') }}</small>
              </div>
              <div
                v-if="c.previous != null && c.before !== c.previous && c.previous !== c.after"
                class="jr-previous"
              >
                {{ label('上次建议', 'Previous') }} · {{ showChange(c, c.previous) }}
              </div>
            </div>
          </div>
          <p v-else-if="review.project" class="jr-project">
            {{ label('归属项目', 'Project') }} <b>{{ review.project }}</b>
          </p>
          <p v-if="!applied && !stale.length && !review.note">
            {{ label('团队的验收和业务送审分开进行。', 'Approval is separate from submission.') }}
          </p>
        </slot>
        <div class="jr-basis">
          <button
            v-for="(e, i) in review.sources"
            :key="e.sourceId"
            type="button"
            class="jg-btn jg-small"
            @click="evidence(i)"
          >
            <Icon name="file" :size="14" />{{ e.sourceId }}
          </button>
        </div>
        <p v-if="rejected" role="alert">
          {{
            label('本单草稿已变化，未覆盖字段，请先核对。', 'The draft changed. No fields were overwritten.')
          }}
        </p>
        <div class="jr-footer">
          <button
            v-if="status === 'review' && allowRework !== false"
            type="button"
            class="jg-btn"
            :class="{ 'jg-primary': stale.length > 0 }"
            :disabled="busy"
            @click="askRetry(stale[0] ?? (tasks[1] ?? tasks[0]).id)"
          >
            <Icon name="reply" />{{ label('退回一项', 'Rework') }}
          </button>
          <button v-else type="button" class="jg-btn" @click="showLog">
            <Icon name="msg" />{{ label('查看交接', 'View history') }}
          </button>
          <button
            v-if="!applied && !stale.length && (status === 'review' || fillDraft)"
            type="button"
            class="jg-btn jg-primary"
            :disabled="busy || (!!fillDraft && changes.length > 0 && !selectedChanges.length)"
            @click="accept"
          >
            {{ fillDraft ? label('采纳并填入草稿', 'Use in draft') : label('通过复核', 'Accept review')
            }}<Icon name="check" />
          </button>
          <button
            v-if="applied && undoDraft && inserted.length"
            type="button"
            class="jg-btn jg-stroke"
            :disabled="busy"
            @click="undo"
          >
            {{ label('撤销填入', 'Undo draft') }}
          </button>
        </div>
      </div>
      <p v-else class="jr-note" role="status">
        {{ label('正在交接任务…', 'Passing work to the next role…') }}
      </p>
    </template>
    <div v-else-if="page === 'source' && source" class="jr-main-view">
      <slot name="evidence" :source="source">
        <div class="jr-box">
          <span class="jr-source"><Icon name="sheet" />{{ source.sourceId }}</span>
          <h4>{{ source.source }}</h4>
          <p>{{ source.excerpt }}</p>
          <strong>{{ source.value ?? source.project }}</strong>
          <small v-if="source.revision">{{ source.revision }}</small>
        </div>
      </slot>
      <div class="jr-footer">
        <button class="jg-btn" type="button" @click="page = 'overview'">{{ label('返回', 'Back') }}</button>
        <button
          v-if="question && !stale.length"
          type="button"
          class="jg-btn jg-primary"
          :disabled="busy"
          @click="chooseSource"
        >
          {{ choiceLabel || label('选用此项', 'Use this value') }}
        </button>
      </div>
    </div>
    <div v-else-if="page === 'log'" class="jr-events">
      <div v-for="m in messages" :key="m.id" class="jr-entry">
        <b>{{ person(m.from.id) }} → {{ person(m.to) }}</b>
        <p>{{ m.text }}</p>
      </div>
      <p v-if="!messages.length" class="jr-note">{{ label('暂无交接消息', 'No handoffs yet') }}</p>
    </div>
    <div v-else-if="page === 'task' && member" class="jr-main-view">
      <h4>{{ person(member.id) }}</h4>
      <p>{{ member.spec.goal }}</p>
      <template v-if="before && choices">
        <div class="jg-grid">
          <label class="jg-field"
            >{{ label('工具调用上限', 'Tool limit')
            }}<input v-model.number="before.spec.maxCalls" class="jg-input" type="number" min="1" max="256"
          /></label>
          <label class="jg-field"
            >{{ label('时限（分钟）', 'Minutes')
            }}<input v-model.number="before.spec.deadline" class="jg-input" type="number" min="1" max="120"
          /></label>
        </div>
        <div class="jr-note">
          {{ label('工具', 'Tools') }} ·
          {{
            choices.tools
              .filter((t) => before?.spec.tools.includes(t.id))
              .map((t) => t.label)
              .join('、') || label('无', 'None')
          }}
        </div>
        <label v-for="s in choices.skills" :key="s.id" class="jg-check"
          ><input type="checkbox" :checked="before.spec.skills.includes(s.id)" @change="setSkill(s.id)" />{{
            s.label
          }}
          · v{{ s.version }}</label
        >
        <label class="jg-field"
          >{{ label('执行说明', 'Instructions')
          }}<textarea v-model="before.spec.prompt" class="jg-input" rows="2" maxlength="8000" />
        </label>
        <p class="jr-note">
          {{
            label(
              'Java 规则按业务逻辑运行，说明用于交接。',
              'Java rules run locally. Instructions accompany handoffs.',
            )
          }}
        </p>
        <div v-if="issues[row]" role="alert" class="jg-alert">{{ issues[row] }}</div>
      </template>
      <template v-else>
        <p>{{ member.spec.prompt }}</p>
        <div class="jr-box">
          <div>
            {{ label('当前交付', 'Delivery') }} · {{ delivery?.id ?? '—' }}
            {{ delivery ? ' / v' + delivery.version : '' }}
          </div>
          <div>{{ label('工具调用上限', 'Tool limit') }} · {{ member.spec.maxCalls }}</div>
          <div>{{ label('时限（分钟）', 'Minutes') }} · {{ member.spec.deadline }}</div>
          <div>{{ label('通信对象', 'Peers') }} · {{ member.spec.recipients.join(' / ') }}</div>
        </div>
      </template>
      <div class="jr-footer">
        <button class="jg-btn jg-primary" type="button" @click="page = 'overview'">
          {{ label('返回分工', 'Back to team') }}
        </button>
      </div>
    </div>
    <div v-else-if="page === 'retry'" class="jr-main-view">
      <label class="jg-field"
        >{{ label('选择起点', 'Start at')
        }}<select
          class="jg-select"
          :value="impact?.root ?? ''"
          :disabled="busy"
          @change="askRetry(($event.target as HTMLSelectElement).value)"
        >
          <option
            v-for="task in tasks"
            :key="task.id"
            :value="task.id"
            :disabled="stale.length > 0 && !stale.includes(task.id)"
          >
            {{ task.spec.title }}
          </option>
        </select></label
      >
      <label class="jg-field"
        >{{ label('补充要求', 'Feedback')
        }}<textarea v-model="feedback" class="jg-input" rows="2" maxlength="2000" />
      </label>
      <template v-if="impact">
        <div class="jr-box">
          <div class="jr-source"><Icon name="refresh" />{{ label('重新执行', 'Run again') }}</div>
          <b>{{ impact.rerun.map((d) => d.title).join(' → ') }}</b>
          <template v-if="impact.retained.length">
            <div class="jr-source"><Icon name="check" />{{ label('沿用交付', 'Keep') }}</div>
            <b>{{ impact.retained.map((d) => d.title + ' · ' + d.file).join(' / ') }}</b>
          </template>
          <div v-else class="jr-note">
            {{ label('所有相关凭证均需重查。', 'All sources need a fresh check.') }}
          </div>
        </div>
        <p v-if="invalid" role="alert">
          {{ label('任务板已更新，请重新查看范围。', 'This plan is stale. Check again.') }}
        </p>
        <div class="jr-footer">
          <button type="button" class="jg-btn" @click="page = 'overview'">
            {{ label('取消', 'Cancel') }}
          </button>
          <button v-if="invalid" type="button" class="jg-btn jg-primary" @click="askRetry(impact.root)">
            {{ label('更新范围', 'Refresh') }}
          </button>
          <button
            v-else
            type="button"
            class="jg-btn jg-primary"
            :disabled="!feedback.trim() || busy"
            @click="rerun"
          >
            {{ label('只重做 ' + impact.rerun.length + ' 项', 'Rerun ' + impact.rerun.length + ' tasks') }}
          </button>
        </div>
      </template>
    </div>
  </section>
</template>
