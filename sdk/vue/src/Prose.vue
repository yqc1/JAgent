<script setup lang="ts">
import { computed, ref, h, type VNodeChild } from 'vue'
import { parseAnswer, type Fragment } from '../../shared/text'
import Icon from './Icon.vue'
const props = defineProps<{ text: string; controls?: boolean }>()
const raw = ref(false),
  copyState = ref('')
function render(f: Fragment): VNodeChild {
  return typeof f === 'string'
    ? f
    : h(f.tag, f.tag === 'ol' && f.start != null ? { start: f.start } : null, f.children.map(render))
}
const nodes = computed(() => parseAnswer(props.text).map(render))
const Answer = () => h('div', { class: 'jagent-prose' }, nodes.value)
async function copy() {
  try {
    await navigator.clipboard.writeText(props.text)
    copyState.value = '已复制'
  } catch {
    copyState.value = '请手动选择文字复制'
  }
}
</script>
<template>
  <div class="jg-prose">
    <pre v-if="raw" class="jg-pre">{{ text }}</pre>
    <Answer v-else />
    <div v-if="controls" class="jg-row jg-prose-actions">
      <button
        type="button"
        class="jg-btn jg-icon-btn"
        :aria-label="raw ? '查看排版' : '查看原文'"
        :title="raw ? '查看排版' : '查看原文'"
        :aria-pressed="raw"
        @click="raw = !raw"
      >
        <Icon :name="raw ? 'eye' : 'code'" :size="15" />
      </button>
      <button type="button" class="jg-btn jg-icon-btn" aria-label="复制回答" title="复制回答" @click="copy">
        <Icon name="copy" :size="15" />
      </button>
      <span class="jg-note" role="status">{{ copyState }}</span>
    </div>
  </div>
</template>
