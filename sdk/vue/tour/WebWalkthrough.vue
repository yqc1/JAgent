<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { mappedValues, sameRecord } from '../../../desktop/shared/web-employee'

const props = defineProps<{ zh: boolean }>()
const t = (cn: string, en: string) => (props.zh ? cn : en)
const orders = computed(() => [
  [
    'SO-0102',
    t('青屿咖啡', 'Cove Coffee'),
    t('门店', 'Store'),
    t('周二回访样品反馈', 'Ask about the samples on Tuesday'),
  ],
  [
    'SO-0103',
    t('山川书店', 'Alpine Books'),
    t('官网', 'Website'),
    t('确认到货时间', 'Confirm the delivery date'),
  ],
  [
    'SO-0104',
    t('禾田花房', 'Meadow Flowers'),
    t('展会', 'Trade fair'),
    t('补寄一份色卡', 'Send a second color chart'),
  ],
])
const labels = computed(() => [
  t('客户名称', 'Customer'),
  t('来源渠道', 'Channel'),
  t('跟进备注', 'Follow-up note'),
])
const index = ref(0)
const status = ref<'ready' | 'review' | 'filled' | 'expired'>('ready')
const pending = ref<string[]>()
const updated = ref(false)
const source = computed(() =>
  orders.value[index.value].map((value, i) =>
    updated.value && i === 3 ? t('客户改为下周五回访', 'Customer moved the call to next Friday') : value,
  ),
)
const draft = computed(() => (pending.value ? mappedValues(pending.value, [1, 2, 3]) : []))
function reset(row = 0) {
  index.value = row
  pending.value = undefined
  updated.value = false
  status.value = 'ready'
}
watch(
  () => props.zh,
  () => reset(index.value),
)
function preview() {
  pending.value = [...source.value]
  status.value = 'review'
}
function confirm() {
  if (status.value !== 'review') return
  // Same optimistic row check as the desktop. The destination here only exists in this component.
  if (!sameRecord(pending.value, source.value)) {
    status.value = 'expired'
    pending.value = undefined
  } else status.value = 'filled'
}
</script>

<template>
  <section id="try" class="d-width web-tour" aria-labelledby="web-tour-title">
    <div class="d-kicker">{{ t('动手试试   /   网页员工', 'TRY IT HERE   /   WEB ASSISTANT') }}</div>
    <h2 id="web-tour-title">
      {{ t('从订单到回访单，只填你核对过的内容。', 'Turn an order into a follow-up draft.') }}
    </h2>
    <p>
      {{
        t(
          '选一笔订单，先看目标表单会填什么。确认前试试更改源数据。',
          'Pick an order, preview the form, then try changing the source before you confirm.',
        )
      }}
    </p>
    <div class="wt-stage">
      <div class="wt-step">
        <h3><span>01</span>{{ t('订单系统', 'Orders') }}</h3>
        <div class="wt-choices" role="group" :aria-label="t('选择练习订单', 'Choose a sample order')">
          <button
            v-for="(order, i) of orders"
            :key="order[0]"
            :aria-pressed="index === i"
            type="button"
            @click="reset(i)"
          >
            <span class="wt-dot" aria-hidden="true"></span>
            <b>{{ order[1] }}</b><span>{{ order[0] }}</span>
          </button>
        </div>
        <p class="wt-note" :class="{ changed: updated }">
          <span>{{ t('跟进事项', 'Next action') }}</span> {{ source[3] }}
        </p>
      </div>
      <div class="wt-arrow" aria-hidden="true">→</div>
      <div class="wt-step" :data-status="status">
        <h3>
          <span>02</span>{{ t('客户跟进', 'Customer follow-up') }}
          <small v-if="status === 'filled'">{{ t('未提交', 'Unsubmitted') }}</small>
          <small v-else-if="status === 'review'">{{ t('预览', 'Preview') }}</small>
        </h3>
        <dl>
          <div v-for="(caption, i) in labels" :key="caption">
            <dt>{{ caption }}</dt>
            <dd :class="{ empty: !draft[i] }">{{ draft[i] || '—' }}</dd>
          </div>
        </dl>
        <p role="status" aria-live="polite">
          <template v-if="status === 'expired'">{{
            t(
              '来源已变，已拦截过期确认。没有写入任何字段。',
              'Source changed. That confirmation expired. No fields were filled.',
            )
          }}</template>
          <template v-else-if="status === 'filled'">{{
            t('已填入练习表单，留给你最后检查。', 'Draft filled. You decide whether to submit.')
          }}</template>
          <template v-else-if="status === 'review' && updated">{{
            t('订单已更新。试试用旧预览确认。', 'The order changed. Try confirming the old preview.')
          }}</template>
          <template v-else-if="status === 'review'">{{
            t('请核对这三个字段。预览不会写入。', 'Check these three fields. Nothing has been filled yet.')
          }}</template>
          <template v-else>{{
            t(
              '只转填选定的三列，订单编号留在来源系统。',
              'Only three fields transfer. The order ID stays in the source.',
            )
          }}</template>
        </p>
      </div>
    </div>
    <div class="wt-bar">
      <small>{{
        t(
          '浏览器模拟 · 示例数据 · 无需登录或模型',
          'Browser simulation · Sample data · No login or model required',
        )
      }}</small>
      <div class="wt-controls">
        <button v-if="status === 'review' && !updated" type="button" class="wt-alt" @click="updated = true">
          {{ t('模拟订单变更', 'Change source') }}
        </button>
        <button v-if="status === 'filled'" type="button" class="wt-action" @click="reset()">
          {{ t('再试一次', 'Start again') }}
        </button>
        <button v-else-if="status === 'review'" type="button" class="wt-action" @click="confirm">
          {{ t('确认填入', 'Confirm fill') }}
        </button>
        <button v-else type="button" class="wt-action" @click="preview">
          {{ status === 'expired' ? t('重新预览', 'Refresh preview') : t('预览填入', 'Preview transfer') }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.web-tour {
  padding: clamp(48px, 6vw, 88px) 0;
  border-top: 1px solid var(--line);
}
.web-tour h2 + p {
  color: var(--muted);
  margin: 14px 0 34px;
  line-height: 1.7;
}
.wt-stage {
  display: grid;
  grid-template-columns: 1fr 56px 1fr;
  align-items: stretch;
}
.wt-step {
  background: #15151f;
  border: 1px solid #ffffff13;
  border-radius: 20px;
  padding: clamp(16px, 2.5vw, 34px);
  min-width: 0;
}
.wt-step h3 {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 0 0 22px;
  font-size: 20px;
  font-weight: 590;
}
.wt-step h3 span {
  color: var(--brand);
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}
.wt-step h3 small {
  margin-left: auto;
  color: var(--brand);
}
.wt-arrow {
  align-self: center;
  color: var(--brand);
  text-align: center;
  font-size: 25px;
}
.wt-choices {
  display: grid;
  gap: 8px;
}
.wt-choices button {
  display: flex;
  gap: 12px;
  align-items: center;
  flex-wrap: wrap;
  background: #ffffff05;
  border: 1px solid #ffffff0b;
  border-radius: 11px;
  text-align: left;
  padding: 14px 15px;
  min-width: 0;
}
.wt-choices button:hover,
.wt-controls button.wt-alt:hover {
  background: #ffffff0e;
}
.wt-choices button[aria-pressed='true'] {
  background: #8e75ff1f;
  border-color: #a489ff9c;
}
.wt-dot {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 1px solid #716c83;
}
.wt-choices button[aria-pressed='true'] .wt-dot {
  background: #d4c6ff;
  border: 4px solid #8363e7;
}
.wt-choices b {
  font-weight: 520;
}
.wt-choices span:last-child {
  margin-left: auto;
  color: var(--muted);
  font:
    13px ui-monospace,
    monospace;
}
.wt-step dl {
  margin: 0;
}
.wt-step dl div {
  display: grid;
  grid-template-columns: minmax(80px, 33%) 1fr;
  align-items: center;
  gap: 12px;
  padding: 16px 0;
  border-bottom: 1px solid var(--line);
}
.wt-step dt,
.wt-step .wt-note span,
.wt-step dd.empty {
  color: var(--muted);
  font-size: 14px;
}
.wt-step dd {
  margin: 0;
  overflow-wrap: anywhere;
}
.wt-step p {
  color: var(--muted);
  font-size: 14px;
  margin-top: 22px;
  line-height: 1.62;
}
.wt-step .wt-note {
  display: grid;
  gap: 4px;
  color: var(--fg);
  font-size: 16px;
}
.wt-step .wt-note.changed,
.wt-step[data-status='expired'] p {
  color: #ffd199;
}
.wt-step[data-status='filled'] p,
.wt-step[data-status='filled'] h3 small {
  color: #9eeacc;
}
.wt-step[data-status='filled'] {
  border-color: #63c6a675;
}
.wt-bar,
.wt-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
}
.wt-bar {
  margin-top: 22px;
  min-height: 46px;
}
.wt-controls button {
  min-height: 44px;
  padding: 10px 20px;
  font-size: 15px;
  border-radius: 10px;
  font-weight: 560;
}
.wt-controls .wt-action {
  background: var(--brand);
  color: #251d3a;
}
.wt-controls .wt-action:hover {
  background: #e0d7ff;
  color: #201634;
}
.wt-controls .wt-alt {
  border: 1px solid #ffffff30;
}
@media (max-width: 800px) {
  .wt-stage {
    grid-template-columns: 100%;
    gap: 0;
  }
  .wt-arrow {
    transform: rotate(90deg);
    width: 36px;
    justify-self: center;
  }
  .wt-controls {
    width: 100%;
    justify-content: flex-start;
  }
  .wt-step h3 {
    font-size: 17px;
    flex-wrap: wrap;
    margin-bottom: 13px;
  }
  .wt-step dl div {
    padding: 10px 0;
  }
  .wt-step p {
    margin-top: 16px;
  }
  .wt-controls button {
    padding: 10px 12px;
    font-size: 14px;
  }
}
</style>
