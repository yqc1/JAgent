<script setup lang="ts">
import { formatApproval as formatArgs } from '../../shared/approval'
import { onMounted, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { Approval, RunView, RunResult } from '../../shared/protocol'
import { useJAgent, type ComponentOptions } from './context'
import { errorText, riskNames, statusText, tone, useAction } from './state'
import { JAgentError } from './client'
import Icon from './Icon.vue'
import Prose from './Prose.vue'
import Message from './Message.vue'
const props = defineProps<ComponentOptions & { runId: string; compact?: boolean }>()
const emit = defineEmits<{
  complete: [result: RunResult]
  change: [view: RunView]
  approval: [approval: Approval, allow: boolean]
  unavailable: [id: string, status: number]
}>()
const client = useJAgent(props.client)
const view = shallowRef<RunView>()
const error = ref(''),
  streamNote = ref(''),
  gap = ref(false),
  partial = ref<Record<string, string>>({})
const { perform, busy, failure, reset } = useAction()
let stop = () => {},
  refresh = () => {}
function track() {
  stop()
  reset()
  view.value = undefined
  error.value = streamNote.value = ''
  partial.value = {}
  gap.value = false
  const id = props.runId
  if (!id) return
  let pending = false,
    rerun = false,
    ended = false
  let unsubscribe: (() => void) | undefined, timer: ReturnType<typeof setInterval> | undefined
  const control = new AbortController()
  function close() {
    ended = true
    unsubscribe?.()
    clearInterval(timer)
    control.abort()
  }
  stop = close
  async function sync() {
    if (ended) return
    if (pending) {
      rerun = true
      return
    }
    pending = true
    try {
      const response = await client.call('run', { id }, { signal: control.signal })
      if (ended) return
      // Some host bridges read status before completion and result just after.
      // The final result settles the badge and the view exposed to the parent.
      const { result, run } = response
      const next = result
        ? { run: { ...run, status: result.status, usage: result.usage, approvals: [] }, result }
        : response
      view.value = next
      error.value = ''
      emit('change', next)
      if (next.result) {
        close()
        emit('complete', next.result)
        return
      }
      if (!unsubscribe) {
        unsubscribe = client.watch('runs', id, 0, (notice) => {
          if (ended) return
          if ('error' in notice) {
            streamNote.value = '已切换为定时刷新'
            return
          }
          streamNote.value = ''
          if ('gap' in notice) gap.value = true
          if ('type' in notice && notice.type === 'TEXT_DELTA') {
            const key = notice.path
            partial.value[key] = ((partial.value[key] ?? '') + String(notice.data.text ?? '')).slice(-48000)
          } else if ('gap' in notice || ('type' in notice && /APPROVAL|RUN_FINISHED/.test(notice.type)))
            void sync()
        })
      }
    } catch (e) {
      if (!ended) {
        error.value = errorText(e)
        if (e instanceof JAgentError && [401, 403, 404].includes(e.status)) {
          view.value = undefined
          close()
          emit('unavailable', id, e.status)
        }
      }
    } finally {
      pending = false
      if (rerun && !ended) {
        rerun = false
        void sync()
      }
    }
  }
  refresh = () => {
    if (ended) track()
    else void sync()
  }
  timer = setInterval(() => {
    if (!document.hidden) void sync()
  }, 2500)
  void sync()
}
let mounted = false
onMounted(() => {
  mounted = true
  track()
})
watch(
  () => props.runId,
  () => {
    if (mounted) track()
  },
)
onScopeDispose(() => {
  mounted = false
  stop()
})
function approve(item: Approval, allow: boolean) {
  void perform(
    (signal) => client.call('approve', { id: props.runId, approval: item.id, allow }, { signal }),
    (response) => {
      if (response.accepted) emit('approval', item, allow)
      else failure.value = '审批已被处理，已刷新当前状态'
      refresh()
    },
  )
}
function cancel() {
  void perform(
    (signal) => client.call('cancel', { id: props.runId }, { signal }),
    () => refresh(),
  )
}
</script>
<template>
  <section class="jg-kit jg-run" :class="{ 'jg-compact': compact }" :data-theme="theme" aria-label="执行详情">
    <Message :error="error" :loading="!view && !!runId" @retry="refresh()" />
    <template v-if="view">
      <div class="jg-row jg-wrap">
        <span class="jg-pill" :data-tone="tone(view.run.status)" role="status">{{
          statusText(view.run.status)
        }}</span>
        <strong v-if="!compact">{{ view.run.worker }}</strong>
        <span class="jg-note">{{ view.run.model }}</span>
        <span v-if="view.result" class="jg-note">{{ (view.result.elapsedMillis / 1000).toFixed(1) }} 秒</span>
        <span v-else class="jg-note">{{ streamNote }}</span>
        <span class="jg-grow" />
        <button v-if="!view.result" type="button" class="jg-btn jg-danger" :disabled="busy" @click="cancel">
          <Icon name="stop" />停止
        </button>
      </div>
      <div v-if="!view.result && gap" class="jg-note">部分过程已过期，完成后显示完整结果</div>
      <div v-if="!view.result" class="jg-stack">
        <pre v-for="(text, path) in partial" :key="path" class="jg-pre">{{ text }}</pre>
        <section v-for="approval in view.run.approvals" :key="approval.id" class="jg-approval">
          <div class="jg-row jg-wrap">
            <Icon name="shield" /><strong>确认本次操作</strong
            ><span class="jg-pill" data-tone="warn">{{ riskNames[approval.risk] }}</span>
          </div>
          <slot name="operation" :approval="approval"
            ><div>{{ approval.path }} · {{ approval.tool }}</div></slot
          >
          <div v-if="approval.preview" class="jg-review" aria-label="变更预览">
            <strong>{{ approval.preview.summary }}</strong>
            <div v-for="(field, i) in approval.preview.changes" :key="i" class="jg-review-item">
              <span class="jg-note">{{ field.label }}</span>
              <span
                ><template v-if="field.before != null">{{ field.before }} → </template
                ><b>{{ field.after }}</b></span
              >
            </div>
            <details v-if="approval.preview.evidence.length || approval.preview.revision" class="jg-details">
              <summary>
                核对依据{{ approval.preview.revision ? ' · ' + approval.preview.revision : '' }}
              </summary>
              <div v-for="(line, i) in approval.preview.evidence" :key="i" class="jg-note">{{ line }}</div>
            </details>
          </div>
          <slot name="approval" :approval="approval">
            <pre class="jg-code">{{ formatArgs(approval.arguments) }}</pre>
          </slot>
          <div class="jg-row jg-end">
            <button type="button" class="jg-btn jg-stroke" :disabled="busy" @click="approve(approval, false)">
              拒绝
            </button>
            <button type="button" class="jg-btn jg-primary" :disabled="busy" @click="approve(approval, true)">
              允许本次
            </button>
          </div>
        </section>
      </div>
      <slot v-if="view.result" name="result" :result="view.result">
        <Prose v-if="view.result.text" :text="view.result.text" controls />
        <div v-if="view.result.error" class="jg-alert" role="alert">{{ view.result.error }}</div>
      </slot>
      <details v-if="!compact" class="jg-details">
        <summary>调用明细</summary>
        <div class="jg-note">{{ runId }}</div>
        <div v-if="view.run.usage.measured === false">外部服务未提供用量统计</div>
        <div v-else>
          模型 {{ view.run.usage.modelCalls }} 次 · 工具 {{ view.run.usage.toolCalls }} 次 · 输入
          {{ view.run.usage.inputTokens }} / 输出 {{ view.run.usage.outputTokens }} tokens
        </div>
        <div v-for="(item, i) in view.result?.outputs" :key="i" class="jg-stack">
          <strong>{{ item.path }}</strong>
          <pre class="jg-code">{{ item.text }}</pre>
        </div>
      </details>
    </template>
    <Message :error="failure" />
  </section>
</template>
