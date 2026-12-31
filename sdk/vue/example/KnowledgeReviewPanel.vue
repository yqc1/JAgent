<script setup lang="ts">
import { createKnowledgeClient, JAgentKnowledgeReview, type Evidence, type WikiPage } from '@jagent/vue'
import '@jagent/vue/style.css'

// Values come from the host's authenticated review screen. The server binds one draft to
// the signed-in reviewer and rechecks the capability for every request.
const props = defineProps<{
  library: string
  draft: string
  scopeKey: string
  csrfToken: string
  canPublish?: boolean
}>()
const emit = defineEmits<{ published: [page: WikiPage]; inspectRecord: [evidence: Evidence] }>()

const client = createKnowledgeClient(async (operation, input) => {
  if (!['review', 'read', 'publish'].includes(operation)) throw Error('Unsupported operation')
  const response = await fetch('/api/reviews/' + encodeURIComponent(props.draft) + '/' + operation, {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': props.csrfToken },
    body: JSON.stringify(input),
  })
  if (!response.ok) throw Error('Review unavailable')
  return response.json()
})
</script>

<template>
  <JAgentKnowledgeReview
    :client="client"
    :library="library"
    :draft="draft"
    :scope-key="scopeKey"
    :can-publish="canPublish"
    @published="emit('published', $event)"
  >
    <template #source-actions="{ evidence }">
      <button type="button" class="jg-btn jg-stroke" @click="emit('inspectRecord', evidence)">
        在业务系统中查看
      </button>
    </template>
  </JAgentKnowledgeReview>
</template>
