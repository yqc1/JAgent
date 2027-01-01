<script setup lang="ts">
import { computed, shallowRef, ref, watch } from 'vue'
import { audienceChanges, type Recipient } from '../../shared/broadcast'
import type { Role } from '../../shared/protocol'
const props = defineProps<{ current: Recipient[]; previous?: Recipient[]; busy: boolean; roles: Role[] }>()
const emit = defineEmits<{ remember: [list: Recipient[]] }>()
const listed = shallowRef<Recipient[]>()
const trigger = ref<HTMLButtonElement>()
const changes = computed(() => audienceChanges(props.previous, props.current))
const updated = computed(() => audienceChanges(listed.value, props.current).changed)
const members = computed(() => [
  ...changes.value.added,
  ...changes.value.removed,
  ...props.current.filter((m) => !changes.value.added.includes(m)),
])
watch(
  () => props.previous,
  (list) => {
    if (!list) listed.value = undefined
  },
)
function toggle() {
  if (listed.value) return close()
  if (!props.previous) emit('remember', props.current)
  listed.value = props.current
}
function close() {
  listed.value = undefined
  trigger.value?.focus({ preventScroll: true })
}
function accept() {
  if (!listed.value || updated.value || props.busy) return
  emit('remember', props.current)
  close()
}
</script>

<template>
  <div class="jg-audience" @keydown.esc="listed && close()">
    <div class="jg-row jg-wrap">
      <span v-if="changes.changed" class="jg-note" data-tone="warn" role="status"
        >广播名单已变化 · 新增 {{ changes.added.length }} · 移出 {{ changes.removed.length }}</span
      >
      <button type="button" ref="trigger" class="jg-btn jg-small" :aria-expanded="!!listed" @click="toggle">
        {{ listed ? '收起名单' : changes.changed ? '核对广播名单' : '查看广播名单 · ' + current.length }}
      </button>
    </div>
    <div v-if="listed" class="jg-stack">
      <p v-if="updated" class="jg-note" role="alert">核对期间名单再次变化，请重新核对。</p>
      <ul>
        <li v-for="item in members" :key="item.id + ':' + item.agent + ':' + item.revision" class="jg-row">
          <span class="jg-grow">
            {{ item.revision ? item.title : '主协调' }}
            <span v-if="item.revision" class="jg-note">{{
              roles.find((r) => r.id === item.agent)?.label ?? item.agent
            }}</span>
          </span>
          <span class="jg-note">{{ item.revision ? item.id + ' · v' + item.revision : 'Atlas' }}</span>
          <span v-if="changes.added.includes(item)" class="jg-pill" data-tone="good">新增</span>
          <span v-if="changes.removed.includes(item)" class="jg-pill">移出</span>
        </li>
      </ul>
      <div v-if="updated || changes.changed" class="jg-row jg-wrap">
        <span class="jg-note">确认后还需要单独发送。</span>
        <button v-if="updated" type="button" class="jg-btn jg-small jg-stroke" @click="listed = current">
          重新核对
        </button>
        <button v-else type="button" class="jg-btn jg-small jg-stroke" :disabled="busy" @click="accept">
          确认新名单
        </button>
      </div>
    </div>
  </div>
</template>
