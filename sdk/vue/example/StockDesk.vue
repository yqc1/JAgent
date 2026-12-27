<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import {
  JAgentPanel,
  JAgentTeamReview,
  useJAgent,
  type View,
  type Theme,
  type RecordReference,
  type ReviewProjection,
  type ReviewChange,
} from '@jagent/vue'

defineProps<{ theme: Theme }>()
const record = { panelId: 'stock', recordId: 'SKU-221' }
const panel = ref<InstanceType<typeof JAgentPanel>>()
const boardId = ref<string>()
const view = shallowRef<View>()
const data = computed(() => view.value?.projections?.review)
const delayed = computed(() => !!view.value?.board.data.arrival)
const outOfDate = computed(() => !!data.value?.staleTasks?.length)
const ready = computed(() => view.value?.board.tasks.at(-1)?.status === 'review')
const busy = ref(false)
const error = ref('')
const client = useJAgent()
const review = ref<InstanceType<typeof JAgentTeamReview>>()

async function updateArrival() {
  const snapshot = view.value?.board
  if (!snapshot || !ready.value || delayed.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    await client.call('command', {
      id: snapshot.id,
      expectedVersion: snapshot.version,
      type: 'host.delay',
      commandId: 'arrival-' + snapshot.version,
      input: {},
    })
    await review.value?.refresh()
  } catch {
    error.value = '回执已变化，请刷新后确认最新交期。'
  } finally {
    busy.value = false
  }
}
function fill(target: RecordReference, _: ReviewProjection, changes: readonly ReviewChange[]) {
  return (
    target.panelId === record.panelId &&
    target.recordId === record.recordId &&
    !outOfDate.value &&
    !!panel.value?.patchDraft(record.recordId, changes)
  )
}
function undo(target: RecordReference, changes: readonly ReviewChange[]) {
  return (
    target.panelId === record.panelId &&
    target.recordId === record.recordId &&
    !!panel.value?.patchDraft(record.recordId, changes, true)
  )
}
</script>
<template>
  <section class="stock" aria-label="补货复核示例">
    <header class="portal-intro">
      <div>
        <h1>华东仓补货</h1>
        <p>无线键盘 · {{ record.recordId }}　<span>未来 14 天</span></p>
      </div>
      <button type="button" class="portal-link" :disabled="!ready || delayed || busy" @click="updateArrival">
        {{ delayed ? '延期通知已送达' : '模拟供应商延期' }}
      </button>
    </header>
    <div class="stock-layout">
      <div class="stock-record">
        <div class="stock-receipt">
          <div class="stock-measures">
            <div>
              <small>预计需求</small><strong>112 <span>件</span></strong>
            </div>
            <div>
              <small>可用库存</small><strong>18 <span>件</span></strong>
            </div>
            <div>
              <small>本期在途</small
              ><strong :class="{ changed: delayed }"
                ><s v-if="delayed">24</s>{{ delayed ? '0' : '24' }} <span>件</span></strong
              >
            </div>
          </div>
          <div class="stock-status" :class="{ changed: outOfDate }" role="status">
            <b>PO-208 · {{ delayed ? '第 3 天 → 第 18 天到货' : '第 3 天到货' }}</b>
            <p v-if="error">{{ error }}</p>
            <p v-else-if="outOfDate">24 件已超出本期。请退回「在途核查」，保留库存结果。</p>
            <p v-else-if="delayed">本期不计入这 24 件。核对新建议后，可勾选需要填入的字段。</p>
            <p v-else-if="ready">先不要验收。点击「模拟供应商延期」，看看新回执如何影响补货建议。</p>
            <p v-else-if="view?.board.tasks.at(-1)?.status === 'done'">
              已采用原回执完成复核。本地草稿可继续修改。
            </p>
            <p v-else>先启动协作。两位核对员将独立读取库存快照和到货回执。</p>
          </div>
        </div>
        <JAgentPanel ref="panel" :theme="theme" :panel-id="record.panelId" :record-id="record.recordId" />
      </div>
      <JAgentTeamReview
        ref="review"
        v-model:board-id="boardId"
        :record="record"
        preset="stock-review"
        :icons="['box', 'sheet', 'chart']"
        title="库存与在途"
        :theme="theme"
        selectable
        goal="核对仓库可用量和本期到货，计算需要补货的数量。"
        :fill-draft="fill"
        :undo-draft="undo"
        @change="view = $event"
      />
    </div>
  </section>
</template>
<style scoped>
.stock {
  max-width: 1030px;
  margin: 0 auto;
}
.stock .portal-link {
  color: var(--p-brand);
  background: var(--p-surface);
}
.stock .portal-link:disabled {
  color: var(--p-muted);
  cursor: default;
  opacity: 0.78;
}
.stock-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
  gap: 20px;
  align-items: start;
}
.stock-record {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.stock-receipt {
  padding: 22px;
  border-radius: 18px;
  border: 1px solid var(--p-line);
  background: var(--p-surface);
}
.stock-measures {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 8px;
}
.stock-measures > div + div {
  border-left: 1px solid var(--p-line);
  padding-left: 18px;
}
.stock-measures small {
  color: var(--p-muted);
  font-size: 13px;
}
.stock-measures strong {
  display: block;
  font-size: 27px;
  letter-spacing: -0.03em;
  font-variant-numeric: tabular-nums;
}
.stock-measures span,
.stock-measures s {
  font-weight: 450;
  font-size: 13px;
  color: var(--p-muted);
}
.stock-measures s {
  margin-right: 7px;
}
.stock-status {
  margin-top: 14px;
  padding: 15px;
  border-radius: 13px;
  background: var(--p-soft);
  font-size: 13px;
}
.stock-status b {
  color: var(--p-brand);
}
.stock-status p {
  margin: 5px 0 0;
  line-height: 1.7;
}
.stock-status.changed {
  background: light-dark(#fff5e5, #392e23);
}
.stock-status.changed b,
.stock-measures .changed {
  color: light-dark(#995010, #ffca89);
}
@media (max-width: 860px) {
  .stock-layout {
    grid-template-columns: minmax(0, 1fr);
  }
  .stock-record {
    display: contents;
  }
  .stock-layout :deep(.jg-panel) {
    order: 3;
  }
  .stock-receipt {
    padding: 15px;
  }
  .stock-measures > div + div {
    padding-left: 9px;
  }
  .stock-measures strong {
    font-size: 24px;
  }
}
</style>
