<script setup lang="ts">
import { computed, onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { Evidence } from '../../shared/knowledge'
import type { KnowledgeCitationProps } from './useKnowledge'
const props = defineProps<KnowledgeCitationProps>()
const emit = defineEmits<{ inspect: [evidence: Evidence] }>()
const opened = ref(false),
  busy = ref(false),
  failed = ref(false)
const item = shallowRef<Evidence>()
const label = (zh: string, en: string) => (props.locale === 'en' ? en : zh)
let generation = 0
function close() {
  generation++
  opened.value = busy.value = failed.value = false
  item.value = undefined
}
async function open() {
  if (!props.library || !props.reference || busy.value) return
  const id = ++generation
  opened.value = busy.value = true
  failed.value = false
  try {
    const value = await props.client('read', { library: props.library, ref: props.reference })
    if (id !== generation) return
    if (value.ref !== props.reference || (props.quote && !value.body.includes(props.quote))) {
      throw Error('The cited passage is not available')
    }
    item.value = value
    emit('inspect', value)
  } catch {
    if (id === generation) failed.value = true
  } finally {
    if (id === generation) busy.value = false
  }
}
watch(() => [props.client, props.library, props.reference, props.scopeKey, props.quote], close, {
  flush: 'sync',
})
onScopeDispose(() => {
  generation++
})
const split = computed(() => {
  const body = item.value?.body ?? ''
  const start = props.quote ? body.indexOf(props.quote) : -1
  if (start < 0 || !props.quote) return { before: body, match: '', after: '' }
  return { before: body.slice(0, start), match: props.quote, after: body.slice(start + props.quote.length) }
})
defineExpose({ open, close })
</script>
<template>
  <section class="jg-kit jg-kn jg-kn-cite" :data-theme="theme" :aria-busy="busy">
    <button
      type="button"
      class="jg-kn-trigger"
      :aria-expanded="opened"
      :disabled="!reference || !library"
      @click="opened ? close() : open()"
    >
      <span v-if="number != null" class="jg-kn-number">{{ number }}</span>
      <span>{{ quote || label('查看原文', 'View source') }}</span>
      <span aria-hidden="true">{{ opened ? '−' : '+' }}</span>
    </button>
    <div v-if="opened" class="jg-kn-copy">
      <small v-if="busy" role="status">{{ label('正在核对原文…', 'Checking source…') }}</small>
      <div v-else-if="failed" role="alert" class="jg-kn-alert">
        {{
          label(
            '原文不可用、已撤权或引文不匹配。',
            'The source is unavailable, revoked or no longer matches.',
          )
        }}
        <button class="jg-btn" type="button" @click="open">{{ label('重新核对', 'Retry') }}</button>
      </div>
      <template v-else-if="item">
        <div class="jg-kn-line">
          <strong>{{ item.path }}</strong>
          <small
            ><template v-if="item.branch">{{ item.branch }} · </template>L{{ item.start
            }}<template v-if="item.end !== item.start">–{{ item.end }}</template></small
          >
        </div>
        <div v-if="!item.current" class="jg-kn-alert">
          {{ label('历史版本，依据已更新。', 'Historical version. The source has changed.') }}
        </div>
        <slot :evidence="item">
          <pre
            class="jg-kn-source">{{split.before}}<mark v-if="split.match">{{split.match}}</mark>{{split.after}}</pre>
        </slot>
        <div class="jg-kn-line">
          <small>{{ item.address }}</small>
          <code :title="item.pin">{{ item.pin.slice(0, 12) }}</code>
          <slot name="actions" :evidence="item" :close="close" />
        </div>
      </template>
    </div>
  </section>
</template>
