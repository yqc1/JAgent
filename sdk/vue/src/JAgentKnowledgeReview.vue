<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useKnowledgeReview, type KnowledgeReviewProps } from './useKnowledge'
import { comparisonView, impactPageSize, type ImpactFilter } from '../../shared/knowledge-comparison'
import type { WikiPage } from '../../shared/knowledge'
import Prose from './Prose.vue'
import Citation from './JAgentKnowledgeCitation.vue'
const props = defineProps<KnowledgeReviewProps>()
const emit = defineEmits<{ published: [page: WikiPage]; revise: [draft: string] }>()
const { review, accepted, busy, problem, checkedCode, keep, load, toggle, publish } = useKnowledgeReview(
  props,
  (page) => emit('published', page),
)
const label = (zh: string, en: string) => (props.locale === 'en' ? en : zh)
const query = ref('')
const filter = ref<ImpactFilter>('all')
const page = ref(1)
const operators = computed(() => ({
  is: label('等于', 'equals'),
  isNot: label('不等于', 'does not equal'),
  present: label('有值', 'is present'),
  absent: label('缺失', 'is absent'),
  before: label('早于', 'before'),
  since: label('不早于', 'on or after'),
}))
const filters = computed(() => ({
  all: label('全部', 'All'),
  changed: label('变化', 'Changed'),
  same: label('不变', 'Unchanged'),
  unknown: label('待核实', 'Unknown'),
}))
const impact = computed(() =>
  comparisonView(review.value?.comparison.results ?? [], query.value, filter.value, page.value),
)
watch([query, filter], () => {
  page.value = 1
})
watch(
  () => [props.client, props.library, props.draft, props.scopeKey, props.canPublish],
  () => {
    query.value = ''
    filter.value = 'all'
    page.value = 1
  },
)
defineExpose({ reload: () => load() })
</script>
<template>
  <section
    class="jg-kit jg-kn jg-kn-review"
    :data-theme="theme"
    :aria-busy="busy"
    :aria-label="label('核对知识修订', 'Review knowledge revision')"
  >
    <div v-if="problem" role="alert" class="jg-kn-alert">
      {{ label('修订或权限可能已变更，请重新核对。', 'This revision or your access may have changed.') }}
      <button class="jg-btn" type="button" @click="load()">{{ label('重新核对', 'Refresh') }}</button>
    </div>
    <div v-else-if="accepted" role="status" class="jg-kn-line">
      <strong>{{ accepted.content.title }}</strong>
      <span class="jg-kn-success">{{ label('已发布', 'Published') }} · v{{ accepted.version }}</span>
      <slot name="published" :page="accepted" />
    </div>
    <template v-else-if="review">
      <div class="jg-kn-line">
        <div>
          <small>{{ review.draft.content.purpose || label('知识修订', 'Knowledge review') }}</small>
          <h3>{{ review.draft.content.title }}</h3>
        </div>
        <b class="jg-kn-tag"
          ><template v-if="review.previous">v{{ review.previous.version }} → </template>v{{
            review.draft.base + 1
          }}</b
        >
      </div>
      <div v-for="msg in review.blockers" :key="msg" class="jg-kn-alert" role="alert">{{ msg }}</div>
      <div v-if="review.suspended || review.dependents.length" class="jg-kn-alert">
        {{ label('将暂停的授权', 'Grants to suspend') }} · {{ review.suspended }}
        <span v-if="review.dependents.length"
          >{{ label('关联词条', 'Related pages') }} · {{ review.dependents.join(' · ') }}</span
        >
      </div>
      <div v-if="review.unverifiedCalls.length" class="jg-kn-alert">
        {{ label('所引代码中未找到这些调用', 'Calls not found in cited code') }} ·
        {{ review.unverifiedCalls.join(' · ') }}
        <label v-if="canPublish" class="jg-kn-check"
          ><input type="checkbox" v-model="checkedCode" />{{
            label('我已对照原文', 'I checked the source')
          }}</label
        >
      </div>
      <slot :review="review">
        <div class="jg-kn-columns">
          <div v-if="review.previous">
            <small>{{ label('当前版本', 'Published') }}</small>
            <Prose :text="review.previous.content.body" />
          </div>
          <div class="jg-kn-proposed">
            <small>{{ label('建议修订', 'Proposed') }}</small>
            <Prose :text="review.draft.content.body" />
          </div>
        </div>
        <p v-if="review.draft.content.notes" class="jg-kn-note">{{ review.draft.content.notes }}</p>
        <div v-if="review.draft.content.caseRevision" class="jg-kn-alert">
          {{ label('修订核对案例', 'Revising checks') }} · {{ review.draft.content.caseRevision }}
        </div>
        <div v-for="(fact, i) in review.draft.content.facts" :key="i" class="jg-kn-fact">
          <small>{{ fact.type }} · {{ fact.key }}</small>
          <div>{{ fact.field }} · {{ fact.value }}</div>
          <small v-if="fact.targetKey">→ {{ fact.targetType }} · {{ fact.targetKey }}</small>
          <small v-if="fact.from || fact.until">{{ fact.from }} → {{ fact.until }}</small>
        </div>
        <section v-if="review.draft.content.rule" class="jg-kn-fact">
          <strong>{{ review.draft.content.rule.metric }}</strong>
          <code v-for="(condition, index) in review.draft.content.rule.conditions" :key="index"
            >{{ condition.field }} {{ operators[condition.op] }} {{ condition.value }}</code
          >
          <small v-if="review.draft.content.rule.event"
            >{{ review.draft.content.rule.event }} · {{ review.draft.content.rule.from }} →
            {{ review.draft.content.rule.until }}</small
          >
          <div>
            {{ review.draft.content.rule.yes
            }}<template v-if="review.draft.content.rule.minutes">
              + {{ review.draft.content.rule.minutes }} min</template
            >
            / {{ review.draft.content.rule.no || label('待核实', 'Unknown') }}
          </div>
        </section>
      </slot>
      <strong>{{ label('原始依据', 'Evidence') }} · {{ review.draft.content.citations.length }}</strong>
      <Citation
        v-for="(cite, i) in review.draft.content.citations"
        :key="cite.ref + '-' + i"
        :client="client"
        :library="library"
        :scope-key="scopeKey"
        :reference="cite.ref"
        :quote="cite.quote"
        :number="i + 1"
        :theme="theme"
        :locale="locale"
      >
        <template #actions="binding"><slot name="source-actions" v-bind="binding" /></template>
      </Citation>
      <slot name="impact" :comparison="review.comparison" :keep="keep" :toggle="toggle">
        <strong v-if="review.comparison.results.length"
          >{{ label('受影响的记录', 'Affected records') }} · {{ review.comparison.results.length }}</strong
        >
        <template v-if="review.comparison.results.length > impactPageSize">
          <div class="jg-kn-line">
            <div class="jg-kn-filters" role="group" :aria-label="label('判断结果', 'Outcomes')">
              <button
                v-for="(text, key) in filters"
                :key="key"
                type="button"
                class="jg-btn"
                :aria-pressed="filter === key"
                @click="filter = key"
              >
                {{ text }} {{ impact.counts[key] }}
              </button>
            </div>
            <input
              type="search"
              class="jg-kn-search"
              v-model="query"
              :placeholder="label('按记录主键筛选', 'Filter by record key')"
              :aria-label="label('按记录主键筛选', 'Filter by record key')"
            />
          </div>
          <small v-if="!impact.visible.length" role="status">{{
            label('没有匹配的记录', 'No matching records')
          }}</small>
        </template>
        <div v-for="row in impact.visible" :key="row.ref" class="jg-kn-impact">
          <div class="jg-kn-line">
            <code>{{ row.key }}</code>
            <span
              >{{ row.before.value || row.before.reason }} →
              <b>{{ row.after.value || row.after.reason }}</b></span
            >
          </div>
          <label v-if="canPublish && row.after.value" class="jg-kn-check">
            <input
              type="checkbox"
              :checked="keep.includes(row.ref)"
              :disabled="busy"
              @change="toggle(row.ref)"
            />
            {{ label('保留为核对案例', 'Protect this outcome') }}
          </label>
        </div>
        <div v-if="impact.pages > 1" class="jg-kn-line">
          <button
            type="button"
            class="jg-btn jg-stroke"
            :disabled="impact.current === 1"
            @click="page = impact.current - 1"
          >
            {{ label('上一页', 'Previous') }}
          </button>
          <small role="status">{{ impact.current }} / {{ impact.pages }}</small>
          <button
            type="button"
            class="jg-btn jg-stroke"
            :disabled="impact.current === impact.pages"
            @click="page = impact.current + 1"
          >
            {{ label('下一页', 'Next') }}
          </button>
        </div>
        <small v-if="review.comparison.results.length > impactPageSize">
          {{
            label(
              '筛选只影响显示，发布时核对全部记录。',
              'Filtering changes the view only. Publication checks all records.',
            )
          }}
        </small>
        <div v-for="check in review.comparison.checks" :key="check.ref + check.expected" class="jg-kn-fact">
          <small>{{ label('仅保留这些条件', 'Retained conditions') }}</small>
          <code class="jg-kn-kept">{{
            review.comparison.results.find((row) => row.ref === check.ref)?.key ?? check.ref
          }}</code>
          <code
            >{{
              Object.entries(check.fields)
                .map(([k, v]) => k + ' = ' + v)
                .join(' · ')
            }}
            → {{ check.expected }}</code
          >
        </div>
      </slot>
      <div class="jg-kn-line">
        <slot name="actions" :review="review" :busy="busy" :publish="publish" :reload="load">
          <button
            v-if="canRevise"
            class="jg-btn jg-stroke"
            type="button"
            :disabled="busy"
            @click="emit('revise', draft)"
          >
            {{ label('编辑草稿', 'Edit draft') }}
          </button>
          <button
            v-if="canPublish"
            class="jg-btn jg-primary"
            type="button"
            :disabled="
              busy ||
              !!review.blockers.length ||
              review.draft.stale ||
              (!!review.unverifiedCalls.length && !checkedCode)
            "
            @click="publish"
          >
            {{ label('确认发布', 'Publish') }} v{{ review.draft.base + 1 }}
          </button>
        </slot>
      </div>
    </template>
    <small v-else role="status">{{
      busy ? label('正在核对原文…', 'Checking sources…') : label('请选择一份修订', 'Choose a draft')
    }}</small>
  </section>
</template>
