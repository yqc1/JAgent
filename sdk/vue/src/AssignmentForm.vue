<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Assignment, BoardCommand, Library, Task, Role } from '../../shared/protocol'
import { switchRole, type Editor } from '../../shared/assignment.ts'
import { riskNames, sensitive } from './state'
import Icon from './Icon.vue'
const props = defineProps<{
  library: Library
  tasks: Task[]
  task?: Task
  recordId?: string
  variables: Record<string, string>
  busy: boolean
}>()
const emit = defineEmits<{ assign: [command: BoardCommand]; close: [] }>()
function fromRole(role: Role) {
  return {
    agent: role.id,
    model: role.models[0] ?? '',
    tools: [...role.defaultTools],
    skills: [...role.defaultSkills],
    prompt: role.prompt,
  }
}
const initial = props.task?.spec
const spec = ref<Assignment>(
  initial
    ? JSON.parse(JSON.stringify(initial))
    : {
        ...fromRole(props.library.roles[0]),
        title: '',
        goal: props.recordId ? '核对单据 ' + props.recordId + ' 的材料与处理建议' : '',
        context: [],
        deps: [],
        channel: 'team',
        recipients: [],
        reviewer: 'me',
        format: 'markdown',
        maxCalls: 8,
        deadline: 5,
        onError: 'pause',
      },
)
let memory: Editor['memory'] = {}
const confirmed = ref(false)
const role = computed(() => props.library.roles.find((r) => r.id === spec.value.agent))
const tools = computed(() => props.library.tools.filter((t) => role.value?.tools.includes(t.id)))
const skills = computed(() => props.library.skills.filter((t) => role.value?.skills.includes(t.id)))
const grants = computed(() => tools.value.filter((t) => spec.value.tools.includes(t.id) && sensitive(t.risk)))
const peers = computed(() => props.tasks.filter((t) => t.id !== props.task?.id))
const vars = computed<Record<string, string>>(() => ({ ...props.variables, goal: spec.value.goal }))
const hints = computed(() =>
  Object.keys(vars.value)
    .map((key) => '{{' + key + '}}')
    .join(' · '),
)
const missing = computed(() => [
  ...new Set(
    skills.value
      .filter((s) => spec.value.skills.includes(s.id))
      .flatMap((s) => s.requires)
      .filter((t) => !spec.value.tools.includes(t)),
  ),
])
const warning = computed(() => {
  if (!role.value?.models.includes(spec.value.model)) return '请选择可用模型'
  if (spec.value.channel === 'limited' && !spec.value.recipients.length) return '请至少选择一名通信对象'
  if (spec.value.tools.includes('open_skill') && skills.value.length && !spec.value.skills.length)
    return '请至少选择一个技能'
  if (missing.value.length) return '所选技能需要工具 ' + missing.value.join('、')
  if (spec.value.tools.some((id) => !tools.value.some((t) => t.id === id && t.risk !== 'DENY')))
    return '含不可用工具，请重选角色'
  if (spec.value.skills.some((id) => !skills.value.some((s) => s.id === id)))
    return '含不可用技能，请重选角色'
  const value = spec.value.prompt.replace(/\{\{\s*([a-zA-Z]+)\s*\}\}/g, (_, key: string) =>
    Object.hasOwn(vars.value, key) ? '' : '{{',
  )
  if (value.includes('{{') || value.includes('}}')) return '提示词中包含未知变量或括号不完整'
  const s = spec.value
  if (
    !Number.isInteger(s.maxCalls) ||
    !Number.isInteger(s.deadline) ||
    s.maxCalls < 0 ||
    s.maxCalls > 256 ||
    s.deadline < 1 ||
    s.deadline > 120
  )
    return '工具调用需为 0 至 256 次，时限需为 1 至 120 分钟'
  const deps = peers.value.filter((t) => s.deps.includes(t.id))
  if (
    deps.length &&
    (s.channel === 'lead' ||
      deps.some(
        (t) =>
          (s.channel === 'limited' && !s.recipients.includes(t.id)) ||
          (t.spec.channel !== 'team' && !t.spec.recipients.includes(props.task?.id ?? '')),
      ))
  )
    return '请为依赖任务开放双向通信'
  return ''
})
const ready = computed(
  () =>
    spec.value.title.trim() &&
    spec.value.goal.trim() &&
    spec.value.prompt.trim() &&
    !warning.value &&
    (!grants.value.length || confirmed.value),
)
watch(spec, () => (confirmed.value = false), { deep: true })
watch(
  () => spec.value.channel,
  (v) => {
    if (v !== 'limited') spec.value.recipients = []
  },
)
function change(e: Event) {
  const next = props.library.roles.find((r) => r.id === (e.target as HTMLSelectElement).value)
  if (!next || next.id === spec.value.agent) return
  const editor = switchRole({ spec: spec.value, memory, confirmed: confirmed.value }, next)
  memory = editor.memory
  spec.value = editor.spec
  confirmed.value = false
}
function submit() {
  if (!ready.value || props.busy) return
  emit('assign', {
    type: 'assign',
    input: { task: props.task?.id, spec: JSON.parse(JSON.stringify(spec.value)), confirmed: confirmed.value },
  })
}
</script>
<template>
  <div class="jg-stack jg-assign" role="group" aria-label="任务指派">
    <div class="jg-row">
      <h3 class="jg-subtitle">{{ task ? '重新指派' : '指派任务' }}</h3>
      <span class="jg-grow" />
      <button
        type="button"
        class="jg-btn jg-icon-btn"
        title="取消指派"
        aria-label="取消指派"
        :disabled="busy"
        @click="emit('close')"
      >
        <Icon name="close" />
      </button>
    </div>
    <div class="jg-grid">
      <label class="jg-field"
        ><span>执行角色</span
        ><select aria-label="执行角色" class="jg-select" :value="spec.agent" @change="change">
          <option v-for="r in library.roles" :key="r.id" :value="r.id">{{ r.label }}</option>
        </select>
      </label>
      <label class="jg-field"
        ><span>模型 / 执行器</span
        ><select aria-label="模型 / 执行器" v-model="spec.model" class="jg-select">
          <option v-for="m in role?.models" :key="m" :value="m">{{ m }}</option>
        </select></label
      >
      <label class="jg-field jg-full"
        ><span>任务名称</span
        ><input
          v-model="spec.title"
          maxlength="80"
          class="jg-input"
          placeholder="例如，核对报销单据"
          @keydown.enter.prevent
      /></label>
      <label class="jg-field jg-full"
        ><span>任务目标</span
        ><textarea
          v-model="spec.goal"
          maxlength="8000"
          class="jg-input"
          rows="2"
          :placeholder="role?.specialty"
        />
      </label>
      <label class="jg-field jg-full"
        ><span>提示词</span
        ><textarea
          aria-label="提示词"
          v-model="spec.prompt"
          maxlength="16000"
          class="jg-input"
          rows="2"
        /><span class="jg-note">可用变量 {{ hints }}</span></label
      >
    </div>
    <div v-if="tools.length || skills.length" class="jg-inset">
      <div v-if="tools.length" class="jg-stack jg-tight">
        <strong>工具权限</strong>
        <label v-for="t in tools" :key="t.id" class="jg-check" :title="t.description"
          ><input v-model="spec.tools" type="checkbox" :value="t.id" :disabled="t.risk === 'DENY'" /><span>{{
            t.label
          }}</span
          ><span class="jg-pill" :data-tone="sensitive(t.risk) ? 'warn' : 'neutral'">{{
            riskNames[t.risk]
          }}</span></label
        >
      </div>
      <div v-if="skills.length" class="jg-stack jg-tight">
        <strong>技能</strong>
        <label v-for="s in skills" :key="s.id" class="jg-check" :title="s.description"
          ><input v-model="spec.skills" type="checkbox" :value="s.id" />{{ s.label }}
          <span class="jg-note">v{{ s.version }}</span></label
        >
      </div>
    </div>
    <div v-if="peers.length" class="jg-stack jg-tight">
      <strong>前置任务</strong>
      <div class="jg-row jg-wrap">
        <label v-for="t in peers" :key="t.id" class="jg-check"
          ><input v-model="spec.deps" type="checkbox" :value="t.id" />{{ t.spec.title }}</label
        >
      </div>
    </div>
    <div v-if="Object.keys(library.contexts).length" class="jg-stack jg-tight">
      <strong>参考资料</strong>
      <div class="jg-row jg-wrap">
        <label v-for="(label, id) in library.contexts" :key="id" class="jg-check"
          ><input v-model="spec.context" type="checkbox" :value="id" />{{ label }}</label
        >
      </div>
    </div>
    <div class="jg-grid">
      <label class="jg-field"
        ><span>通信范围</span
        ><select aria-label="通信范围" v-model="spec.channel" class="jg-select">
          <option value="team">团队成员</option>
          <option value="lead">仅负责人</option>
          <option v-if="peers.length" value="limited">指定成员</option>
        </select></label
      >
      <label class="jg-field"
        ><span>交付复核</span
        ><select aria-label="交付复核" v-model="spec.reviewer" class="jg-select">
          <option value="me">由我复核</option>
          <option value="none">直接交付</option>
        </select></label
      >
    </div>
    <div v-if="spec.channel === 'limited'" class="jg-row jg-wrap">
      <label v-for="p in peers" :key="p.id" class="jg-check"
        ><input v-model="spec.recipients" type="checkbox" :value="p.id" />{{ p.spec.title }}</label
      >
    </div>
    <details class="jg-details">
      <summary>执行预算与交付格式</summary>
      <div class="jg-grid">
        <label class="jg-field"
          ><span>工具调用上限</span
          ><input
            v-model.number="spec.maxCalls"
            class="jg-input"
            type="number"
            min="0"
            max="256"
            @keydown.enter.prevent
        /></label>
        <label class="jg-field"
          ><span>时限（分钟）</span
          ><input
            v-model.number="spec.deadline"
            class="jg-input"
            type="number"
            min="1"
            max="120"
            @keydown.enter.prevent
        /></label>
        <label class="jg-field"
          ><span>交付格式</span
          ><select aria-label="交付格式" v-model="spec.format" class="jg-select">
            <option value="markdown">Markdown</option>
            <option value="summary">摘要</option>
            <option value="table">表格</option>
            <option value="json">JSON</option>
          </select></label
        >
        <label class="jg-field"
          ><span>失败处理</span
          ><select aria-label="失败处理" v-model="spec.onError" class="jg-select">
            <option value="pause">暂停</option>
            <option value="retry">重试</option>
            <option value="notify">通知</option>
          </select></label
        >
      </div>
    </details>
    <div v-if="warning" class="jg-alert" role="alert">{{ warning }}</div>
    <label v-if="grants.length" class="jg-check jg-approval"
      ><input v-model="confirmed" type="checkbox" />我确认授权本次任务使用{{
        grants.map((t) => t.label).join('、')
      }}</label
    >
    <div class="jg-row jg-end">
      <button type="button" class="jg-btn jg-stroke" :disabled="busy" @click="emit('close')">取消</button
      ><button type="button" class="jg-btn jg-primary" :disabled="!ready || busy" @click="submit">
        <Icon name="userplus" />确认指派
      </button>
    </div>
  </div>
</template>
