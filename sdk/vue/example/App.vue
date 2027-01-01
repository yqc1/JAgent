<script setup lang="ts">
import StockDesk from './StockDesk.vue'
import TravelAssistant from './TravelAssistant.vue'
import { computed, onMounted, ref, shallowRef, nextTick } from 'vue'
import {
  JAgentPanel,
  JAgentWorkbench,
  useJAgent,
  type JAgentPage,
  type PanelItem,
  type PanelView,
  type Theme,
} from '@jagent/vue'
const client = useJAgent()
const travelForm = ref<InstanceType<typeof JAgentPanel>>()
const projects = shallowRef<string[]>([])
const draftProject = computed(() =>
  current.value ? travelForm.value?.draftValue(current.value.id, 'project') : undefined,
)
function setProject(id: string, project: string, expected: string) {
  if (id !== current.value?.id || current.value.status !== '待处理' || busy.value || pending.value)
    return false
  if (project && !projects.value.includes(project)) return false
  return travelForm.value?.setDraftField(id, 'project', project, expected) ?? false
}
const theme = ref<Theme>('light'),
  screen = ref<'claims' | 'agents' | 'purchase' | 'stock'>('claims'),
  showPurchase = ref(false),
  showStock = ref(false),
  visited = ref(false)
const list = shallowRef<PanelItem[]>([]),
  panelReady = ref(false),
  selection = ref(''),
  problem = ref(''),
  pending = ref(false)
const contextual = ref(false)
const record = computed(() =>
  contextual.value && current.value
    ? { panelId: 'travel', recordId: current.value.id, title: current.value.title }
    : undefined,
)
const page = ref<JAgentPage>('chat'),
  search = ref(''),
  busy = ref(false)
const current = computed(() => list.value.find((item) => item.id === selection.value))
const matches = computed(() =>
  list.value.filter((item) =>
    (item.id + ' ' + item.title + ' ' + item.metadata.team)
      .toLowerCase()
      .includes(search.value.trim().toLowerCase()),
  ),
)
const todo = computed(() => list.value.filter((item) => item.status === '待处理'))
const money = new Intl.NumberFormat('zh-CN', { style: 'currency', currency: 'CNY', maximumFractionDigits: 2 })
const amount = computed(() =>
  money.format(todo.value.reduce((sum, item) => sum + Number(item.values.amount), 0)),
)
const suggestions = computed(() =>
  record.value
    ? ['这张单还缺什么？', '查询 ' + record.value.recordId, '适用什么规则？']
    : ['列出待处理单据', ...(current.value ? ['查询 ' + current.value.id] : []), '差旅复核规则'],
)
async function refresh() {
  if (busy.value) return
  busy.value = true
  try {
    syncPanel(await client.call('panel', { id: 'travel' }))
  } catch {
    problem.value = '暂时无法加载差旅单据'
  } finally {
    busy.value = false
  }
}
function syncPanel(panel: PanelView) {
  panelReady.value = true
  list.value = panel.items
  projects.value = panel.spec.fields.find((f) => f.id === 'project')?.choices ?? []
  if (!selection.value) selection.value = panel.items[0]?.id ?? ''
  problem.value = ''
}
function clearPanel() {
  panelReady.value = false
  list.value = []
  projects.value = []
  search.value = ''
  contextual.value = false
}
const workbench = ref<InstanceType<typeof JAgentWorkbench>>()
const teamBoardId = ref<string>()
function workspace(id: string) {
  teamBoardId.value = id
  contextual.value = true
  page.value = 'board'
  open()
}
async function team() {
  contextual.value = true
  page.value = 'board'
  open()
  await nextTick()
  await workbench.value?.planTeam('核对这张报销单的材料、项目归属并汇总财务复核意见')
}
function openStock() {
  showStock.value = true
  screen.value = 'stock'
}
function openPurchase() {
  screen.value = 'purchase'
  showPurchase.value = true
}
function openChat() {
  contextual.value = true
  page.value = 'chat'
  open()
}
function open() {
  screen.value = 'agents'
  visited.value = true
}
onMounted(refresh)
</script>
<template>
  <div class="portal" :data-mode="theme">
    <header class="portal-top">
      <div class="portal-shell portal-bar">
        <div class="portal-brand">
          <svg viewBox="0 0 36 36" width="33" height="33" aria-hidden="true">
            <rect width="36" height="36" rx="11" fill="#6252d9" />
            <path d="M6.5 17.1 28 7.9l-6 20-5.5-7.2L28 7.9l-14.8 11.7Z" fill="white" />
            <path d="M13.2 19.6 28 7.9 16.5 20.7l-1.3 5.2Z" fill="#c2bcff" />
          </svg>
          <span>澄屿差旅</span>
        </div>
        <nav class="portal-tabs" aria-label="业务系统页面">
          <button
            type="button"
            class="portal-tab"
            :aria-current="screen === 'claims' ? 'page' : undefined"
            @click="screen = 'claims'"
          >
            单据复核
          </button>
          <button
            type="button"
            class="portal-tab"
            :aria-current="screen === 'agents' ? 'page' : undefined"
            @click="open"
          >
            Agent 工作台
          </button>
          <button
            type="button"
            class="portal-tab"
            :aria-current="screen === 'purchase' ? 'page' : undefined"
            @click="openPurchase"
          >
            采购申请
          </button>
          <button
            type="button"
            class="portal-tab"
            :aria-current="screen === 'stock' ? 'page' : undefined"
            @click="openStock"
          >
            补货复核
          </button>
        </nav>
        <span class="portal-spacer" />
        <span class="portal-tag">本地示例</span>
        <button
          type="button"
          class="portal-theme"
          :aria-label="theme === 'light' ? '切换深色' : '切换浅色'"
          @click="theme = theme === 'light' ? 'dark' : 'light'"
        >
          <svg
            viewBox="0 0 24 24"
            width="18"
            height="18"
            fill="none"
            stroke="currentColor"
            stroke-linecap="round"
            stroke-width="1.7"
            aria-hidden="true"
          >
            <path v-if="theme === 'light'" d="M20.8 14A9 9 0 0 1 10 3.2 9 9 0 1 0 20.8 14Z" />
            <path
              v-else
              d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0"
            />
          </svg>
        </button>
      </div>
    </header>
    <main class="portal-shell portal-main">
      <section v-show="screen === 'claims'" aria-label="差旅管理">
        <div class="portal-intro">
          <div>
            <h1>差旅报销</h1>
            <p v-if="panelReady">
              待处理 {{ todo.length }} 笔 <span>·</span> 合计 <b>{{ amount }}</b>
            </p>
            <p v-else>{{ busy ? '正在读取单据…' : '暂时无法统计待处理金额' }}</p>
          </div>
          <div class="portal-quick">
            <button type="button" class="portal-link" :disabled="!current" @click="team">组队核对</button>
            <button type="button" class="portal-link" :disabled="!current" @click="openChat">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-linejoin="round"
                stroke-width="1.7"
                aria-hidden="true"
              >
                <path
                  d="m10 4 2.3 6.7L19 13l-6.7 2.3L10 22l-2.3-6.7L1 13l6.7-2.3L10 4Zm9-3 1 3 3 1-3 1-1 3-1-3-3-1 3-1 1-3Z"
                />
              </svg>
              问财务助手
            </button>
          </div>
        </div>
        <div v-if="problem" class="portal-problem" role="alert">
          {{ problem }} <button type="button" class="portal-link" @click="refresh">重新加载</button>
        </div>
        <div class="portal-grid">
          <aside class="portal-aside" aria-label="差旅单据">
            <div v-if="panelReady" class="portal-search">
              <svg
                viewBox="0 0 24 24"
                width="17"
                height="17"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                aria-hidden="true"
              >
                <circle cx="10.5" cy="10.5" r="6.6" />
                <path d="m16 16 5 5" />
              </svg>
              <input
                v-model="search"
                type="search"
                aria-label="搜索单据"
                placeholder="搜索单号、城市或部门"
              />
            </div>
            <div class="portal-items">
              <button
                v-for="entry in matches"
                :key="entry.id"
                type="button"
                class="portal-card"
                :data-id="entry.id"
                :aria-pressed="selection === entry.id"
                :disabled="pending || busy"
                @click="selection = entry.id"
              >
                <span class="portal-row">
                  <span class="portal-caption">{{ entry.id }}</span>
                  <span class="portal-state" :data-done="entry.status === '已送审'">{{ entry.status }}</span>
                </span>
                <strong>{{ entry.title }}</strong>
                <span class="portal-row">
                  <span class="portal-caption">{{ entry.metadata.team }}</span>
                  <span class="portal-amount">{{ money.format(Number(entry.values.amount)) }}</span>
                </span>
              </button>
            </div>
            <p v-if="list.length && !matches.length && !busy" class="portal-caption">没有匹配的单据</p>
          </aside>
          <div class="portal-content">
            <JAgentPanel
              ref="travelForm"
              v-if="selection"
              :theme="theme"
              panel-id="travel"
              :record-id="selection"
              :values="{ claimId: selection }"
              :readonly-fields="['claimId']"
              :disabled-actions="busy || !current || current.status === '已送审' ? ['submit'] : []"
              @pending-change="pending = $event"
              @loaded="syncPanel"
              @panel-unavailable="clearPanel"
            >
              <template #record="{ item }">
                <div v-if="item" class="portal-record">
                  <div>
                    <div class="portal-caption">{{ item.id }} · {{ item.metadata.team }}</div>
                    <strong>{{ item.title }}</strong>
                  </div>
                  <div class="portal-value">{{ money.format(Number(item.values.amount)) }}</div>
                  <svg
                    class="portal-mountains"
                    viewBox="0 0 440 100"
                    preserveAspectRatio="none"
                    aria-hidden="true"
                  >
                    <path
                      d="M0 100Q80 81 140 77T235 48T333 53T440 9V100Z"
                      fill="currentColor"
                      opacity=".055"
                    />
                    <path d="M80 100Q162 94 235 65T355 61T440 39V100Z" fill="currentColor" opacity=".07" />
                    <path d="M170 100Q203 78 263 84T366 75T440 51V100Z" fill="currentColor" opacity=".11" />
                  </svg>
                </div>
              </template>
            </JAgentPanel>
            <p v-else-if="!busy && !problem" class="portal-footnote" role="status">
              当前没有可查看的单据
              <button type="button" class="portal-link" @click="refresh">重新加载</button>
            </p>
            <p class="portal-footnote">
              {{
                current?.metadata.boardStorage === 'directory'
                  ? '本机示例已保存任务与差旅回执。未提交的表单草稿仅保留在当前页面。'
                  : '示例使用虚构单据。所有变更仅保存在本次 Java 服务中。'
              }}
            </p>
          </div>
        </div>
      </section>
      <section v-if="visited" v-show="screen === 'agents'" class="portal-agents">
        <JAgentWorkbench
          ref="workbench"
          v-model:page="page"
          v-model:board-id="teamBoardId"
          :theme="theme"
          title="差旅助手"
          worker="finance"
          :pages="['chat', 'board', 'runs']"
          :suggestions="suggestions"
          :record="record"
          clearable-record
          @clear-record="contextual = false"
        />
      </section>
      <section
        v-if="showPurchase"
        v-show="screen === 'purchase'"
        class="portal-agents"
        aria-label="采购申请示例"
      >
        <JAgentPanel :theme="theme" panel-id="purchase" />
        <p class="portal-footnote">字段由 Java 方法声明生成。示例仅在本机保存申请，不会向供应商下单。</p>
      </section>
      <StockDesk v-if="showStock" v-show="screen === 'stock'" :theme="theme" />
    </main>
    <TravelAssistant
      :current="current"
      :visible="screen === 'claims'"
      :theme="theme"
      :projects="projects"
      :draft-project="draftProject"
      :set-project="setProject"
      :locked="pending || busy"
      @team="team"
      @workspace="workspace"
    />
  </div>
</template>
<style src="./theme.css"></style>
