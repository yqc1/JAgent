<script setup lang="ts">
import { ref, computed, watch } from 'vue'
import { useJAgent, type ComponentOptions } from './context'
import { useResource, statusText, tone } from './state'
import Icon from './Icon.vue'
import JAgentRun from './JAgentRun.vue'
import Message from './Message.vue'
import type { RunResult } from '../../shared/protocol'
const props = defineProps<ComponentOptions & { runId?: string }>()
const emit = defineEmits<{ 'update:runId': [id: string]; complete: [result: RunResult] }>()
const client = useJAgent(props.client)
const {
  value: runs,
  loading,
  error,
  refresh,
} = useResource((signal) => client.call('runs', undefined, { signal }), [], 12000)
const selected = ref(props.runId),
  filter = ref('')
watch(
  () => props.runId,
  (id) => (selected.value = id),
)
const visible = computed(() =>
  (runs.value ?? []).filter((r) =>
    [r.worker, r.model ?? '', r.id, statusText(r.status)]
      .join(' ')
      .toLowerCase()
      .includes(filter.value.trim().toLowerCase()),
  ),
)
const current = computed(
  () => selected.value || visible.value.find((r) => r.approvals.length)?.id || visible.value[0]?.id,
)
defineExpose({ refresh: () => refresh() })
function select(id: string) {
  selected.value = id
  emit('update:runId', id)
}
function complete(result: RunResult) {
  if (runs.value?.find((r) => r.id === result.id)?.status !== result.status) void refresh()
  emit('complete', result)
}
</script>
<template>
  <section class="jg-kit jg-page" :data-theme="theme" aria-label="执行记录">
    <div class="jg-toolbar">
      <h2 class="jg-title">执行记录</h2>
      <span class="jg-pill">{{ runs?.length ?? 0 }}</span>
      <span class="jg-grow" />
      <button
        type="button"
        class="jg-btn jg-icon-btn"
        aria-label="刷新记录"
        title="刷新记录"
        :disabled="loading"
        @click="refresh()"
      >
        <Icon name="refresh" />
      </button>
    </div>
    <Message :error="error" :loading="!runs && loading" @retry="refresh()" />
    <div class="jg-split">
      <div class="jg-list">
        <input
          v-model="filter"
          class="jg-input"
          aria-label="筛选执行记录"
          placeholder="搜索角色、状态或编号"
        />
        <button
          v-for="run in visible"
          :key="run.id"
          type="button"
          class="jg-item"
          :aria-pressed="current === run.id"
          @click="select(run.id)"
        >
          <span class="jg-row"
            ><strong class="jg-clip">{{ run.worker }}</strong
            ><span class="jg-grow" /><span class="jg-pill" :data-tone="tone(run.status)">{{
              statusText(run.status)
            }}</span></span
          >
          <span class="jg-note jg-clip">{{ run.model ? run.model + ' · ' : '' }}{{ run.id }}</span>
        </button>
        <Message v-if="runs && !visible.length" :empty="filter ? '没有匹配的记录' : '还没有执行记录'" />
      </div>
      <JAgentRun v-if="current" :client="client" :run-id="current" @complete="complete" />
    </div>
  </section>
</template>
