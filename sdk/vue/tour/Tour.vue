<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { JAgentTeamReview, type View, type ReviewProjection, type RecordReference } from '@jagent/vue'
import drop from '../src/water-drop.webp?inline'
import { createReplay } from './replay'

const repo = 'https://github.com/yqc1/JAgent'
const film = computed(() =>
  stock.value
    ? repo + '/releases/download/v0.6.0/JAgent-supplier.webm'
    : repo + '/releases/download/v0.5.0/JAgent-tour.webm',
)
const download = repo + '/releases/latest/download/jagent-playground.jar'
const query = new URLSearchParams(location.search).get('lang')
const zh = ref(query ? query === 'zh' : navigator.language.startsWith('zh'))
const t = (cn: string, en: string) => (zh.value ? cn : en)
const stock = ref(new URLSearchParams(location.search).get('case') === 'stock')
const client = shallowRef(createReplay(!zh.value, stock.value))
const view = shallowRef<View>()
const applied = ref('')
const copied = ref(false)
const ready = computed(() => view.value?.board.tasks.at(-1)?.status === 'review')
const roles = computed(() => view.value?.board.tasks ?? [])
const count = computed(() => view.value?.board.files.length ?? 0)
const changed = computed(() => count.value > 3)
const doc = computed(() => repo + '/blob/main/' + (zh.value ? 'README.zh-CN.md' : 'README.md'))
const version = (obj: string | null) => view.value?.board.files.find((f) => f.id === obj)?.version ?? 0
const command = computed(
  () => 'java -jar jagent-playground.jar ' + (stock.value ? '--stock-proof' : '--proof'),
)
const caseCode = computed(
  () =>
    repo +
    '/blob/main/jagent-server/src/main/java/dev/jagent/server/samples/' +
    (stock.value ? 'StockReview' : 'EvidenceReview') +
    '.java',
)
const message = computed(() => {
  if (stock.value) {
    if (applied.value)
      return t(
        '只填入了模拟草稿，没有下单。可以随时撤销填入。',
        'The sample draft is editable. No order was placed. You can undo the change.',
      )
    if (changed.value)
      return t(
        '库存结果仍有效。24 件货赶不上本期，补货建议从 70 件调整到 94 件。',
        'The stock count still holds. With 24 units delayed, the proposed order increases from 70 to 94.',
      )
    return t(
      '24 件货推迟到第 18 天，超出了 14 天备货周期。退回在途核查，看看需要多补多少。',
      'A shipment of 24 units will arrive on day 18, outside the 14-day window. Recheck the inbound shipment to update the draft.',
    )
  }
  if (applied.value)
    return t(
      '只改了这份模拟草稿。没有向业务系统提交或付款。',
      'The change stays in this demo. Nothing was submitted or paid.',
    )
  if (changed.value)
    return t(
      '看看下方的交付版本。未受影响的任务保留了原始交付。',
      'Compare the delivery versions below. Unaffected tasks kept their original output.',
    )
  if (ready.value)
    return t(
      '试试退回费用复核。确认前，Java 会列出需要重跑和可以沿用的任务。',
      'Try Rework. Java identifies the affected tasks and shows what will stay untouched.',
    )
  return t(
    '行程申请和培训通知写了不同的项目。查看原文，帮团队确认这笔住宿费的归属。',
    'The trip request and event notice list different projects. Inspect a source and choose who covers the stay.',
  )
})
function restart() {
  applied.value = ''
  view.value = undefined
  client.value = createReplay(!zh.value, stock.value)
  const url = new URL(location.href)
  url.searchParams.set('lang', zh.value ? 'zh' : 'en')
  url.searchParams.set('case', stock.value ? 'stock' : 'travel')
  if (location.protocol.startsWith('http')) history.replaceState(null, '', url)
}
function choose(value: boolean) {
  if (value === stock.value) return
  stock.value = value
  restart()
}
function toggle() {
  zh.value = !zh.value
  document.documentElement.lang = zh.value ? 'zh-CN' : 'en'
  restart()
}
function undo() {
  if (!applied.value) return false
  applied.value = ''
  return true
}
function fill(_: RecordReference, review: ReviewProjection) {
  applied.value = stock.value
    ? (review.changes?.find((c) => c.field === 'quantity')?.after ?? '')
    : review.project
  return true
}
async function copy() {
  try {
    await navigator.clipboard.writeText(command.value)
    copied.value = true
    setTimeout(() => (copied.value = false), 1800)
  } catch {
    const range = document.createRange()
    range.selectNodeContents(document.getElementById('proof')!)
    window.getSelection()?.removeAllRanges()
    window.getSelection()?.addRange(range)
  }
}
document.documentElement.lang = zh.value ? 'zh-CN' : 'en'
document.title = 'JAgent · Vue 3 SDK'
</script>
<template>
  <div class="tour" :lang="zh ? 'zh-CN' : 'en'">
    <header class="tour-nav">
      <a class="wordmark" :href="zh ? '?lang=zh' : '?lang=en'"
        ><img width="37" height="37" :src="drop" alt="" />JAgent</a
      >
      <nav>
        <button type="button" @click="toggle">{{ zh ? 'English' : '中文' }}</button>
        <a :href="doc">{{ t('文档', 'Docs') }}</a>
        <a class="code-link" :href="repo"
          ><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5 1 12l7 7M16 5l7 7-7 7M14 3l-4 18" /></svg
          >GitHub</a
        >
      </nav>
    </header>
    <main class="tour-main">
      <article>
        <div class="tour-stamp"><span></span>{{ t('Java 运行回放', 'Interactive Java replay') }}</div>
        <div class="tour-switch" role="group" :aria-label="t('选择业务案例', 'Business example')">
          <button :aria-pressed="!stock" type="button" @click="choose(false)">
            {{ t('差旅归属', 'Travel claim') }}
          </button>
          <button :aria-pressed="stock" type="button" @click="choose(true)">
            {{ t('供应商延期', 'Supplier delay') }}
          </button>
        </div>
        <h1 v-if="stock && !applied && !changed">
          {{ t('24 件货延期了。', '24 units are late.') }}<br /><span>{{
            t('哪些工作要重做？', 'What needs a rerun?')
          }}</span>
        </h1>
        <h1 v-else-if="stock && !applied">
          {{ t('从 70 件到 94 件。', '70 → 94 units.') }}<br /><span>{{
            t('库存无需重查。', 'Stock check reused.')
          }}</span>
        </h1>
        <h1 v-else-if="applied">
          {{ t('草稿已更新。', 'Draft updated.') }}<br /><span>{{
            t('你仍有决定权。', 'You stay in control.')
          }}</span>
        </h1>
        <h1 v-else-if="changed">
          {{ t('只重做必要的步骤。', 'Rerun a branch.') }}<br /><span>{{
            t('其余结果照用。', 'Keep the rest.')
          }}</span>
        </h1>
        <h1 v-else-if="ready">
          {{ t('确认之前，', 'Want a recheck?') }}<br /><span>{{
            t('可以只退回一项。', 'Pick one task.')
          }}</span>
        </h1>
        <h1 v-else>
          {{ t('两份材料，两个结论。', 'Two sources disagree.') }}<br /><span>{{
            t('只问你一次。', 'You decide once.')
          }}</span>
        </h1>
        <p class="tour-lede">{{ message }}</p>
        <div
          class="case"
          :aria-label="stock ? t('模拟补货单', 'Sample order') : t('模拟报销单', 'Sample claim')"
        >
          <div class="price" v-if="stock">
            <div>
              <small>PO-208 · {{ t('供应商回执', 'Supplier ETA') }}</small
              ><strong>{{ t('第 3 天 → 第 18 天', 'Day 3 → Day 18') }}</strong>
            </div>
            <div>
              <small>{{ t('草稿数量', 'Draft quantity') }}</small><b
                >{{ applied || '70' }} {{ t('件', 'units') }}</b
              >
            </div>
          </div>
          <div class="price" v-else>
            <div>
              <small>{{ t('成都 · 季度培训', 'Chengdu · Workshop stay') }}</small><strong>¥1,260.00</strong>
            </div>
            <div>
              <small>{{ t('草稿归属', 'Draft project') }}</small><b>{{
                applied || t('未选择', 'Unassigned')
              }}</b>
            </div>
          </div>
          <div class="versions" v-if="roles.length">
            <div
              v-for="item in roles"
              :key="item.id"
              :class="{ reused: changed && version(item.output) === 1, again: version(item.output) > 1 }"
            >
              <span>{{ item.spec.title }}</span>
              <b>{{ item.output ? 'v' + version(item.output) : t('等待中', 'Pending') }}</b>
            </div>
          </div>
        </div>
        <div class="tour-code-links">
          <a :href="caseCode">{{ t('Java 规则', 'Java logic') }} ↗</a>
          <a :href="repo + '/blob/main/sdk/vue/example/' + (stock ? 'StockDesk' : 'TravelAssistant') + '.vue'"
            >{{ t('Vue 接入', 'Vue component') }} ↗</a
          >
          <a
            :href="
              repo +
              '/blob/main/jagent-examples/src/test/java/dev/jagent/examples/' +
              (stock ? 'StockReview' : 'EvidenceReview') +
              'Test.java'
            "
            >{{ t('验收测试', 'Tests') }} ↗</a
          >
        </div>
      </article>
      <section class="tour-demo" :aria-label="t('小岚', 'JAgent')">
        <div class="tour-glow"></div>
        <header>
          <span class="tour-mark"
            ><svg viewBox="0 0 26 26" aria-hidden="true">
              <path
                d="M2.2 12.8C2.2 6.9 7 2 13 2c1.1 0 2.2.16 3.2.48C14 5.4 14.7 8.88 10.38 10.52c-3.9 1.48-4.34 5.49-6.72 7.54a10.7 10.7 0 0 1-1.46-5.26Z"
              />
              <path
                opacity=".74"
                d="M5.4 20.6c3.9-1.52 3.52-6.29 8.04-7.91 5.17-1.86 4.23-6.12 6.36-8.38a10.84 10.84 0 0 1 3.94 6.37c-1.13 4.58-5.55 4.93-7.64 7.07-2.16 2.22-2.23 4.21-3.85 6.05A10.57 10.57 0 0 1 5.4 20.6Z"
              />
              <path
                opacity=".48"
                d="M16.52 23.26c2.45-5.37 4.45-4.26 6.76-7.08a10.67 10.67 0 0 1-6.76 7.08Z"
              /></svg
            >{{ t('小岚 · 团队协作', 'JAgent · Team review') }}</span
          >
          <button type="button" @click="restart">
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4v5h5M3.7 9A8.5 8.5 0 1 1 4 16" /></svg
            >{{ t('重来', 'Restart') }}
          </button>
        </header>
        <JAgentTeamReview
          :client="client"
          :record="
            stock ? { panelId: 'stock', recordId: 'SKU-221' } : { panelId: 'travel', recordId: 'BX-1043' }
          "
          :preset="stock ? 'stock-review' : 'evidence-review'"
          :board-id="stock ? 'stock' : 'trip'"
          :title="stock ? t('库存与在途', 'Supply review') : t('成都差旅复核', 'Expense review')"
          :locale="zh ? 'zh' : 'en'"
          :allow-rework="!changed"
          :choice-label="t('选用此项目', 'Choose project')"
          :fill-draft="fill"
          :undo-draft="undo"
          :icons="stock ? ['box', 'sheet', 'chart'] : ['plane', 'sheet', 'blocks']"
          goal="Review project attribution"
          theme="auto"
          @change="view = $event"
        />
      </section>
    </main>
    <section class="tour-run">
      <div>
        <h2>{{ t('在本机运行真实的 Java 服务', 'Run the Java workflow locally') }}</h2>
        <p>
          {{
            t(
              '两个案例取自 9 次实测记录。只需 Java 21，无需密钥。省略命令末尾的参数即可打开完整示例。',
              'Both cases use nine recorded Java runs. Use Java 21. Omit the final flag to launch the full app. No API key needed.',
            )
          }}
        </p>
      </div>
      <a class="get" :href="download"
        ><svg aria-hidden="true" viewBox="0 0 24 24">
          <path d="M12 2v13m-5-5 5 5 5-5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" /></svg
        >{{ t('下载 JAR', 'Download JAR') }}</a
      >
      <div class="command">
        <code id="proof">{{ command }}</code><button type="button" @click="copy">
          {{ copied ? t('已复制', 'Copied') : t('复制', 'Copy') }}
        </button>
      </div>
    </section>
    <footer class="tour-foot">
      <span>JAgent · MIT</span
      ><a :href="repo + '/blob/main/jagent-examples/src/main/java/dev/jagent/examples/ReviewTour.java'"
        >{{ t('查看记录生成代码', 'Recording source') }} ↗</a
      ><a :href="film">{{ t('下载演示', 'Download demo · WebM') }}</a
      ><a href="./vue-license.txt">{{ t('第三方许可', 'Notices') }}</a>
    </footer>
  </div>
</template>
