import { onScopeDispose, ref, shallowRef, watch } from 'vue'
import type { KnowledgeCall, KnowledgeReview, WikiPage } from '../../shared/knowledge'
import type { Theme } from './context'

export interface KnowledgeProps {
  client: KnowledgeCall
  library: string
  theme?: Theme
  locale?: 'zh' | 'en'
  /** Change this when your host changes the current entitlement or identity in place. */
  scopeKey?: string | number
}
export interface KnowledgeCitationProps extends KnowledgeProps {
  reference: string
  quote?: string
  number?: number
}
export interface KnowledgeReviewProps extends KnowledgeProps {
  draft: string
  canRevise?: boolean
  /** Opt in to publication. The authenticated host must also enforce permission and revision. */
  canPublish?: boolean
}

export function useKnowledgeReview(props: KnowledgeReviewProps, published?: (page: WikiPage) => void) {
  const review = shallowRef<KnowledgeReview>()
  const accepted = shallowRef<WikiPage>()
  const keep = ref<string[]>([])
  const busy = ref(false)
  const problem = ref(false)
  const checkedCode = ref(false)
  let request = 0

  function reset() {
    request++
    busy.value = problem.value = checkedCode.value = false
    review.value = accepted.value = undefined
    keep.value = []
  }
  async function load(selected: string[] = []) {
    if (!props.library || !props.draft) return
    const id = ++request
    busy.value = true
    problem.value = checkedCode.value = false
    try {
      const data = await props.client('review', {
        library: props.library,
        draft: props.draft,
        keep: selected,
      })
      if (id !== request) return
      if (data.draft.id !== props.draft) throw Error('Draft changed')
      review.value = data
      keep.value = [...selected]
    } catch {
      if (id === request) {
        review.value = undefined
        keep.value = []
        problem.value = true
      }
    } finally {
      if (id === request) busy.value = false
    }
  }
  async function toggle(reference: string) {
    const row = review.value?.comparison.results.find((r) => r.ref === reference)
    if (busy.value || !props.canPublish || !row?.after.value || accepted.value) return
    const current = keep.value
    await load(
      current.includes(reference) ? current.filter((id) => id !== reference) : [...current, reference],
    )
  }
  async function publish() {
    const current = review.value
    if (
      !props.canPublish ||
      busy.value ||
      accepted.value ||
      !current ||
      problem.value ||
      current.draft.stale ||
      current.blockers.length ||
      (current.unverifiedCalls.length && !checkedCode.value)
    )
      return
    const id = ++request
    busy.value = true
    try {
      const page = await props.client('publish', {
        library: props.library,
        draft: current.draft.id,
        revision: current.revision,
        keep: [...keep.value],
      })
      if (id !== request) return
      if (page.page !== current.draft.page || page.version !== current.draft.base + 1)
        throw Error('Unexpected published revision')
      accepted.value = page
      review.value = undefined
    } catch {
      if (id === request) {
        review.value = undefined
        problem.value = true
      }
    } finally {
      if (id === request) busy.value = false
    }
    if (id === request && accepted.value) published?.(accepted.value)
  }
  watch(
    () => [props.client, props.library, props.draft, props.scopeKey, props.canPublish],
    () => {
      // Discard old data immediately. Vue may update several props during one render.
      // Never send a new host an old draft ID or interim authorization scope.
      reset()
      if (!props.library || !props.draft) return
      const generation = request
      busy.value = true
      queueMicrotask(() => {
        if (generation === request) void load()
      })
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => {
    request++
  })
  return { review, accepted, busy, problem, keep, checkedCode, load, toggle, publish }
}
