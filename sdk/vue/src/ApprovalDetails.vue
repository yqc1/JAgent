<script setup lang="ts">
import { computed } from 'vue'
import type { Field, Approval, PanelAction } from '../../shared/protocol'
const props = defineProps<{ approval: Approval; fields: Field[]; action?: PanelAction }>()
// Display the exact server-supplied approval payload. Never reconstruct it from editable fields.
const entries = computed(() => {
  try {
    const args = JSON.parse(props.approval.arguments)
    if (props.action?.id !== props.approval.tool || !args || typeof args !== 'object' || Array.isArray(args))
      return []
    const pairs = Object.entries(args)
    if (!pairs.every(([key, v]) => typeof v === 'string' && props.fields.some((f) => f.id === key))) return []
    return pairs.map(([key, v]) => ({ key, label: props.fields.find((f) => f.id === key)?.label, text: v }))
  } catch {
    return []
  }
})
</script>
<template>
  <template v-if="entries.length">
    <dl class="jg-terms">
      <template v-for="entry in entries" :key="entry.key"
        ><dt>{{ entry.label }}</dt>
        <dd>{{ entry.text }}</dd></template
      >
    </dl>
    <details class="jg-details">
      <summary>完整参数</summary>
      <pre class="jg-code">{{ approval.arguments }}</pre>
    </details>
  </template>
  <pre v-else class="jg-code">{{ approval.arguments }}</pre>
</template>
