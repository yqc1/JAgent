<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { View, ReviewEvidence } from '../../shared/protocol'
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
const state = computed(() => {
  if (preview.value) return label('待派发', 'Ready')
  if (pending.value) return label('需处理', 'Paused')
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
  selected.value = source.value.project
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
  return e.project.split(' · ').at(-1)
}
function sourceCode(e: ReviewEvidence) {
  const bits = e.project.split(' · ')
  return bits.length > 1 ? bits[0] : ''
}
function fill() {
  const data = review.value
  if (
    !data ||
    data.submitted ||
    !data.project ||
    data.recordId !== props.record.recordId ||
    status.value !== 'done'
  )
    return
  rejected.value = false
  try {
    if (props.fillDraft && !props.fillDraft(props.record, data)) {
      rejected.value = true
      return
    }
    applied.value = true
    emit('adopted', data.recordId, data.project)
  } catch {
    rejected.value = true
  }
}
async function accept() {
  if (busy.value) return
  if (status.value === 'review' && !(await approve())) return
  fill()
}
async function askRetry(id: string) {
  if (!id || busy.value) return
  if (page.value !== 'retry')
    feedback.value = label(
      '请重新核对原始凭证及其项目归属。',
      'Check the source and project attribution again.',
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
            :class="{ 'jr-main': i === steps.length - 1 }"
            @click="showTask(i)"
          >
            <span class="jr-icon" :data-step="i"
              ><Icon :name="i === 0 ? 'plane' : i === 1 ? 'sheet' : 'blocks'" :size="21"
            /></span>
            <span class="jr-who">
              <b>{{ task.spec.title }}</b>
              <small v-if="preview">{{
                task.spec.deps.length ? label('等待上游', 'After checks') : label('可并行', 'Parallel')
              }}</small>
              <small v-else-if="recalc && version(task.id)"
                >{{ version(task.id) > 1 ? label('已更新', 'Updated') : label('已沿用', 'Reused') }} · v{{
                  version(task.id)
                }}</small
              >
              <small v-else-if="i < 2">{{ review?.sources[i]?.source || person(task.id) }}</small>
              <small v-else>{{ question ? label('发现一处分歧', 'Project mismatch') : state }}</small>
            </span>
            <span v-if="i === steps.length - 1" class="jr-state" :data-ready="status === 'done'">{{
              state
            }}</span>
            <span v-else-if="tasks[i]?.status === 'done'" class="jr-done"
              ><Icon name="check" :size="13"
            /></span>
            <Icon v-else-if="preview" name="right" :size="14" />
            <span v-else class="jg-pulse" />
          </button>
        </template>
      </div>
      <div v-if="review?.submitted" class="jr-note">
        {{ label('原单已送审，请回到原单查看。', 'This claim has been submitted.') }}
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
      <div v-else-if="pending" class="jr-main-view">
        <h4>{{ pending.spec.title }}</h4>
        <p>{{ pending.summary }}</p>
        <button type="button" class="jg-btn jg-stroke" @click="load">
          {{ label('刷新状态', 'Refresh') }}
        </button>
      </div>
      <div v-else-if="question && review" class="jr-main-view">
        <h4>{{ question.text }}</h4>
        <p>
          {{
            label(
              '请核对两份依据，再把决定发给汇总员。',
              'Check either source, then send one decision to the team.',
            )
          }}
        </p>
        <slot name="choices" :question="question" :sources="review.sources" :answer="answer" :busy="busy">
          <div class="jr-picks" role="group" :aria-label="label('确认归属项目', 'Choose project')">
            <div v-for="(e, i) in review.sources" :key="e.sourceId" class="jr-pick">
              <button
                type="button"
                :aria-pressed="selected === e.project"
                :disabled="busy"
                @click="selected = e.project"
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
        <h4>
          {{
            applied
              ? label('已采纳复核意见', 'Review accepted')
              : status === 'done'
                ? label('意见已通过', 'Approved')
                : label('复核意见已就绪', 'Ready to review')
          }}
        </h4>
        <slot name="result" :view="view" :review="review" :applied="applied">
          <p class="jr-project">
            {{ label('归属项目', 'Project') }} <b>{{ review.project }}</b>
          </p>
          <p>
            {{
              applied && fillDraft
                ? label('项目已填入草稿，尚未送审。', 'Draft updated. Nothing was submitted.')
                : label('团队的验收和业务送审分开进行。', 'Approval is separate from submitting the claim.')
            }}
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
            :disabled="busy"
            @click="askRetry((tasks[1] ?? tasks[0]).id)"
          >
            <Icon name="reply" />{{ label('退回一项', 'Rework') }}
          </button>
          <button v-else type="button" class="jg-btn" @click="showLog">
            <Icon name="msg" />{{ label('查看交接', 'View history') }}
          </button>
          <button
            v-if="!applied && (status === 'review' || fillDraft)"
            type="button"
            class="jg-btn jg-primary"
            :disabled="busy"
            @click="accept"
          >
            {{ fillDraft ? label('采纳并填入草稿', 'Use in draft') : label('通过复核', 'Accept review')
            }}<Icon name="check" />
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
          <strong>{{ source.project }}</strong>
        </div>
      </slot>
      <div class="jr-footer">
        <button class="jg-btn" type="button" @click="page = 'overview'">{{ label('返回', 'Back') }}</button>
        <button
          v-if="question"
          type="button"
          class="jg-btn jg-primary"
          :disabled="busy"
          @click="chooseSource"
        >
          {{ label('选用此项目', 'Choose project') }}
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
          <option v-for="task in tasks" :key="task.id" :value="task.id">{{ task.spec.title }}</option>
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
          <div class="jr-source"><Icon name="check" />{{ label('沿用交付', 'Keep') }}</div>
          <b>{{ impact.retained.map((d) => d.title + ' · ' + d.file).join(' / ') }}</b>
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
