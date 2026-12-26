<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Catalog, RecordReference, TeamPlan } from '../../shared/protocol'
import { describeStep, choicesFor, executionLabel, toggleCapability, stepProblem } from '../../shared/plan'
import { useAction } from './state'
import type { JAgentClient } from './client'
import Icon from './Icon.vue'
import Message from './Message.vue'
const props = defineProps<{
  client: JAgentClient
  catalog: Catalog
  boardId?: string
  version?: number
  record?: RecordReference
  initial: string
  busy: boolean
}>()
const emit = defineEmits<{ close: []; dispatch: [plan: TeamPlan, start: boolean] }>()
const { perform, busy: planning, failure, reset } = useAction()
const model = ref(''),
  goal = ref(props.initial)
const draft = ref<TeamPlan>()
const labels = computed(
  () =>
    draft.value?.steps.map((s) => ({
      ...describeStep(s, props.catalog.library),
      ...s,
      choices: choicesFor(s, props.catalog.library),
      issue: stepProblem(s, props.catalog.library),
    })) ?? [],
)
function toggle(index: number, k: 'skills' | 'tools', id: string) {
  if (draft.value && !locked.value) {
    const steps = draft.value.steps
    steps[index] = toggleCapability(steps[index], props.catalog.library, k, id)
  }
}
const stale = computed(
  () => !!draft.value && !!props.boardId && props.version !== draft.value.expectedVersion,
)
const locked = computed(() => planning.value || props.busy)
const valid = computed(() => !!draft.value && labels.value.every((s) => !s.issue) && !stale.value)
watch([() => props.record?.recordId, () => props.record?.panelId], () => {
  goal.value = props.initial
})
watch(
  () => props.initial,
  (v) => {
    goal.value = v
  },
)
watch([goal, model, () => props.record?.recordId, () => props.record?.panelId, () => props.boardId], () => {
  reset()
  draft.value = undefined
})
function generate() {
  if (locked.value || !goal.value.trim()) return
  draft.value = undefined
  void perform(
    (signal) =>
      props.client.call(
        'plan',
        {
          goal: goal.value.trim(),
          boardId: props.boardId,
          record: props.record,
          model: model.value || undefined,
        },
        { signal },
      ),
    (response) => {
      draft.value = response
    },
  )
}
function dispatch(start: boolean) {
  if (draft.value && valid.value && !locked.value) emit('dispatch', draft.value, start)
}
</script>
<template>
  <section class="jg-stack jg-team" aria-label="组队预览">
    <div class="jg-row jg-wrap">
      <span class="jg-mark"><Icon name="spark" :size="18" /></span>
      <h3 class="jg-subtitle jg-grow">一句话组队</h3>
      <span v-if="record" class="jg-pill">{{ record.recordId }}</span>
      <button
        type="button"
        class="jg-btn jg-icon-btn"
        :disabled="busy"
        aria-label="关闭组队"
        @click="emit('close')"
      >
        <Icon name="close" />
      </button>
    </div>
    <textarea
      v-model="goal"
      class="jg-input"
      aria-label="协作目标"
      rows="2"
      maxlength="2000"
      :disabled="locked"
      :placeholder="
        record
          ? '例如，核对这张单的材料并汇总复核意见'
          : '说说要完成的事，例如核对库存和在途采购，再给出补货建议'
      "
      @keydown="
        (e) => {
          if (!e.isComposing && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault()
            generate()
          }
        }
      "
    />
    <div class="jg-row jg-wrap">
      <select
        v-if="catalog.planners?.length"
        v-model="model"
        class="jg-select jg-picker"
        :disabled="locked"
        aria-label="规划方式"
      >
        <option value="">本地规划</option>
        <option v-for="alias in catalog.planners" :key="alias" :value="alias">{{ alias }}</option>
      </select>
      <span class="jg-note jg-grow">{{
        model ? '将向所选模型发送目标与角色简介，可能产生费用' : '本地生成，不调用模型。确认前不会派发。'
      }}</span>
      <button
        type="button"
        class="jg-btn"
        :class="draft && !stale ? 'jg-stroke' : 'jg-primary'"
        :disabled="locked || !goal.trim()"
        @click="generate"
      >
        {{ planning ? '正在规划…' : draft ? '重新规划' : '生成分工' }}
      </button>
    </div>
    <Message :error="failure" />
    <template v-if="draft">
      <div class="jg-row jg-wrap">
        <strong class="jg-grow">{{ labels.length }} 项任务 · 仅组内通信</strong>
        <span class="jg-pill" data-tone="good">只读与草稿权限</span>
      </div>
      <div class="jg-team-steps">
        <div v-for="(step, index) in labels" :key="step.id" class="jg-team-step">
          <span class="jg-step-num">{{ step.id.slice(2) }}</span>
          <div class="jg-stack jg-tight">
            <div class="jg-row jg-wrap">
              <strong class="jg-grow">{{ step.spec.title }}</strong>
              <span v-if="step.review" class="jg-pill" data-tone="warn">人工复核</span>
            </div>
            <span class="jg-note"
              >{{ step.role }} · {{ step.after }} · {{ executionLabel(step.spec.model) }}</span
            >
            <div>{{ step.focus }}</div>
            <details class="jg-details">
              <summary>工具 {{ step.tools.length }} · 技能 {{ step.skills.length }} · 查看与调整</summary>
              <div class="jg-stack">
                <div v-if="step.spec.context.length" class="jg-note">
                  参考资料 · {{ step.spec.context.map((k) => catalog.library.contexts[k] ?? k).join('、') }}
                </div>
                <label class="jg-field"
                  ><span>任务名称</span
                  ><input
                    v-model="step.spec.title"
                    class="jg-input"
                    :disabled="busy"
                    maxlength="80"
                    @keydown.enter.prevent
                /></label>
                <label class="jg-field"
                  ><span>提示词</span
                  ><textarea
                    v-model="step.spec.prompt"
                    class="jg-input"
                    :disabled="busy"
                    rows="3"
                    maxlength="16000"
                  />
                </label>

                <label v-if="step.choices.models.length > 1" class="jg-field"
                  ><span>执行模型</span>
                  <select v-model="step.spec.model" class="jg-select" :disabled="locked">
                    <option v-for="alias in step.choices.models" :key="alias" :value="alias">
                      {{ executionLabel(alias) }}
                    </option>
                  </select>
                </label>
                <div class="jg-grid">
                  <label class="jg-field"
                    ><span>工具调用上限</span
                    ><input
                      v-model.number="step.spec.maxCalls"
                      class="jg-input"
                      type="number"
                      min="0"
                      max="256"
                      :disabled="locked"
                  /></label>
                  <label class="jg-field"
                    ><span>时限（分钟）</span
                    ><input
                      v-model.number="step.spec.deadline"
                      class="jg-input"
                      type="number"
                      min="1"
                      max="120"
                      :disabled="locked"
                  /></label>
                </div>
                <div
                  v-for="k in ['tools', 'skills'] as const"
                  :key="k"
                  role="group"
                  class="jg-stack jg-tight"
                  :aria-label="k === 'tools' ? '可用工具' : '可用技能'"
                >
                  <strong>{{ k === 'tools' ? '工具' : '技能' }}</strong>
                  <div v-if="step.choices[k].length" class="jg-row jg-wrap">
                    <label
                      v-for="item in step.choices[k]"
                      :key="item.id"
                      class="jg-check"
                      :title="item.description"
                    >
                      <input
                        type="checkbox"
                        :checked="step.spec[k].includes(item.id)"
                        :disabled="locked"
                        @change="toggle(index, k, item.id)"
                      />
                      {{ item.label }}{{ 'version' in item ? ' · v' + item.version : '' }}
                    </label>
                  </div>
                  <span v-else class="jg-note">无可选项</span>
                </div>
              </div>
            </details>
            <div v-if="step.issue" class="jg-alert" role="alert">{{ step.issue }}</div>
          </div>
        </div>
      </div>
      <div v-if="stale" role="alert" class="jg-alert">协作空间已有新进展，请重新规划后再派发。</div>
      <span class="jg-note"
        >仅创建后可继续改派角色。立即执行时就绪任务将并行启动，模型调用可能产生费用。</span
      >
      <div class="jg-row jg-end jg-wrap">
        <button type="button" class="jg-btn jg-stroke" :disabled="locked || !valid" @click="dispatch(false)">
          仅创建任务
        </button>
        <button type="button" class="jg-btn jg-primary" :disabled="locked || !valid" @click="dispatch(true)">
          创建并执行
        </button>
      </div>
    </template>
  </section>
</template>
