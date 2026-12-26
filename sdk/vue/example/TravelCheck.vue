<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { PanelItem } from '@jagent/vue'

const props = defineProps<{
  item: PanelItem
  choices: string[]
  project?: string
  locked: boolean
  setProject: (id: string, value: string, expected: string) => boolean
}>()
defineEmits<{ source: []; team: [] }>()
const selected = ref(props.project || props.choices[0])
const applied = ref<string>()
const warning = ref('')
const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY' })
const parts = computed(() => selected.value?.split(' · ') ?? [])
const canUndo = computed(() => !!applied.value && applied.value === props.project)
watch(
  () => props.project,
  (value) => {
    if (value && props.choices.includes(value)) selected.value = value
    if (applied.value !== value) applied.value = undefined
  },
)
function edit(undo: boolean) {
  if (props.locked) return
  const id = props.item.id
  const value = undo ? '' : selected.value
  const expected = undo ? applied.value : ''
  if (expected === undefined || !props.setProject(id, value, expected)) {
    warning.value = '单据已变化，请回到表单核对。'
    return
  }
  warning.value = ''
  applied.value = undo ? undefined : value
}
</script>
<template>
  <section class="trip-check" aria-label="项目核对">
    <h3 v-if="!project">还需确认<span>归属项目</span></h3>
    <h3 v-else>已填写<span>归属项目</span></h3>
    <p v-if="!project">
      这笔{{ item.values.category }}为 <strong>{{ money.format(Number(item.values.amount)) }}</strong>。{{
        item.metadata.projectRule
      }}
    </p>
    <p v-else role="status">已关联「{{ project }}」。仅修改了表单草稿，尚未送审。</p>
    <div class="trip-choice">
      <label class="trip-pick">
        <span class="trip-folder" aria-hidden="true"><i /></span>
        <span class="trip-name"
          ><strong>{{ parts.slice(1).join(' · ') || selected }}</strong
          ><small v-if="parts.length > 1">{{ parts[0] }}</small></span
        >
        <svg v-if="!project" viewBox="0 0 24 24" aria-hidden="true"><path d="m5 9 7 7 7-7" /></svg>
        <select v-if="!project" v-model="selected" aria-label="选择归属项目" :disabled="locked">
          <option v-for="value in choices" :key="value" :value="value">{{ value }}</option>
        </select>
      </label>
      <button
        v-if="!project"
        type="button"
        class="trip-fill"
        :disabled="locked || !choices.includes(selected)"
        @click="edit(false)"
      >
        填入单据<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 18 18 6M6 6h12v12" /></svg>
      </button>
      <button v-else-if="canUndo" type="button" class="trip-undo" :disabled="locked" @click="edit(true)">
        撤销填写
      </button>
      <small v-else>已选项目</small>
    </div>
    <p v-if="warning" role="alert">{{ warning }}</p>
    <div class="trip-links">
      <button type="button" @click="$emit('source')">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path
            d="M3 5C6 3.4 9 3.4 12 5C15 3.4 18 3.4 21 5V19C18 17.4 15 17.4 12 19C9 17.4 6 17.4 3 19ZM12 5V19"
          /></svg
        >查看依据
      </button>
      <span />
      <button type="button" @click="$emit('team')">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="9" cy="7" r="4" />
          <path
            d="M2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M16 3.5a4 4 0 0 1 0 7.5M18 15a4 4 0 0 1 4 4v2"
          /></svg
        >组队复核
      </button>
    </div>
  </section>
</template>
<style scoped>
.trip-check {
  color: light-dark(#424b5e, #cdd3e2);
}
.trip-check h3 {
  font-weight: 640;
  font-size: 21px;
  line-height: 1.4;
  letter-spacing: -0.6px;
  color: var(--jg-drop-ink);
}
.trip-check h3 span {
  color: var(--jg-drop-accent);
}
.trip-check p {
  font-size: 14px;
  line-height: 1.78;
  margin-top: 8px;
}
.trip-check p strong {
  font-weight: 600;
  color: var(--jg-drop-ink);
}
.trip-check svg {
  width: 15px;
  height: 15px;
  stroke: currentColor;
  fill: none;
  stroke-width: 1.75;
  stroke-linecap: round;
  stroke-linejoin: round;
  flex: none;
}
.trip-choice {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 16px;
  background: var(--jg-drop-base);
  border-radius: 16px;
  padding: 10px;
  min-height: 70px;
}
.trip-check .trip-pick {
  display: flex;
  align-items: center;
  gap: 10px;
  flex: 1;
  text-align: left;
  min-width: 0;
  padding: 2px 4px;
  line-height: 1.45;
  position: relative;
  border-radius: 9px;
}
.trip-pick select {
  inset: 0;
  position: absolute;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.trip-pick:focus-within {
  outline: 2px solid var(--jg-drop-accent);
}
.trip-pick:has(select):hover {
  background: color-mix(in srgb, var(--jg-drop-accent) 6%, transparent);
}
.trip-folder {
  position: relative;
  display: block;
  width: 34px;
  height: 29px;
  flex: none;
  transform: rotate(-7deg);
}
.trip-folder::before {
  content: '';
  position: absolute;
  inset: 1px 1px 0 0;
  border-radius: 5px;
  clip-path: polygon(0 0, 40% 0, 55% 13%, 100% 13%, 100% 100%, 0 100%);
  background: linear-gradient(125deg, #9ad8ff, #3475e6);
}
.trip-folder i {
  position: absolute;
  inset: 6px 4px 8px;
  border-radius: 3px;
  background: #f2fbff;
  transform: rotate(5deg);
}
.trip-folder::after {
  content: '';
  position: absolute;
  inset: 9px 0 0 1px;
  border-radius: 4px 4px 6px 6px;
  transform: skewX(-7deg);
  background: linear-gradient(155deg, #8bdfffdf 0%, #609cffe6 64%, #4276f6);
  box-shadow:
    inset 0 1px 1px #fefeff88,
    0 4px 6px -2px #236de740;
}
.trip-name {
  display: grid;
  gap: 2px;
}
.trip-name strong {
  color: var(--jg-drop-ink);
  font-weight: 600;
}
.trip-choice small {
  font-size: 12px;
  color: var(--jg-drop-muted);
}
.trip-pick svg {
  width: 14px;
  color: var(--jg-drop-muted);
}
.trip-check button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  line-height: 1.3;
  flex: none;
  cursor: pointer;
  background: transparent;
  border: 0;
  border-radius: 10px;
  padding-inline: 6px;
  min-height: 30px;
  color: var(--jg-drop-muted);
  font-size: 12px;
}
.trip-check button:hover {
  color: var(--jg-drop-ink);
  background: var(--jg-drop-base);
}
.trip-check .trip-fill {
  color: var(--jg-drop-on);
  background: var(--jg-drop-accent);
  font-weight: 560;
  font-size: 13px;
  min-height: 36px;
  padding: 8px 12px;
  border-radius: 11px;
  gap: 4px;
  box-shadow:
    0 3px 7px -3px color-mix(in srgb, var(--jg-drop-accent) 40%, transparent),
    inset 0 1px 0 #ffffff2b;
}
.trip-check .trip-fill:hover {
  color: var(--jg-drop-on);
  background: var(--jg-drop-accent);
  filter: brightness(1.07);
}
.trip-check .trip-undo {
  color: var(--jg-drop-accent);
  font-size: 13px;
}
.trip-links {
  display: flex;
  align-items: center;
  color: var(--jg-drop-muted);
  gap: 7px;
  margin: 10px 0 0 -5px;
  flex-wrap: wrap;
}
.trip-links span {
  height: 11px;
  width: 1px;
  background: var(--jg-line);
}
@container jagent (max-width:320px) {
  .trip-choice {
    gap: 5px;
    padding: 8px;
  }
  .trip-check .trip-pick {
    gap: 6px;
  }
  .trip-folder {
    width: 25px;
    height: 24px;
  }
  .trip-pick strong {
    font-size: 13px;
  }
  .trip-check .trip-fill svg {
    display: none;
  }
}
@media (pointer: coarse) {
  .trip-check button,
  .trip-check .trip-fill {
    min-height: 42px;
  }
}
</style>
