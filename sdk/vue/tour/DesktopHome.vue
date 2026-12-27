<script setup lang="ts">
import { computed, ref, watchEffect, nextTick, onMounted } from 'vue'
import WebWalkthrough from './WebWalkthrough.vue'
import { version } from '../../../desktop/package.json'

const repo = 'https://github.com/yqc1/JAgent'
const release = repo + '/releases/download/v' + version + '/'
const download = release + 'JAgent-Desktop-' + version + '-windows-x64-portable.zip'
const film = release + 'JAgent-Desktop.webm'
const playerUrl = import.meta.env.VITE_DESKTOP_FILM === 'bundled' ? './JAgent-Desktop.webm' : film
const requested = new URLSearchParams(location.search).get('lang')
const zh = ref(requested ? requested === 'zh' : navigator.language.startsWith('zh'))
const t = (cn: string, en: string) => (zh.value ? cn : en)
const lang = computed(() => (zh.value ? 'zh' : 'en'))
const manual = computed(() => repo + '/blob/main/' + t('docs/desktop.md', 'docs/en.md'))
const choices = computed(() => [
  {
    title: t('自动协作', 'Auto team'),
    image: 'auto-team',
    summary: t(
      '示例中，已创建的两位员工并行评估成本和风险，第三位等报告到齐再复核。',
      'Three user-created assistants. Two check cost and risk in parallel. A third waits for both reports and cross-checks them.',
    ),
  },
  {
    title: t('网页员工', 'Web assistant'),
    image: 'web-review',
    summary: t(
      '选择可读取的列，在另一个系统预览填入内容。网页数据不发送给模型。',
      'Choose the columns to read and preview the destination form. The web assistant keeps page data out of model requests.',
    ),
  },
  {
    title: t('协作全景', 'Workspace'),
    image: 'workbench',
    summary: t(
      '在协作图里查看每个任务的负责人、交付物和等待原因。',
      'See who owns each task, what they delivered and where they need your input.',
    ),
  },
  {
    title: t('逐人授权', 'Permissions'),
    image: 'permissions',
    summary: t(
      '派发前逐项调整工具、技能、提示词与执行上限。',
      'Choose tools, skills, instructions and limits for each agent before dispatch.',
    ),
  },
  {
    title: t('等待决策', 'Decisions'),
    image: 'evidence',
    summary: t(
      '两份凭证给出不同项目，团队等你核对原文后再继续。',
      'Conflicting records pause the review until you choose a project.',
    ),
  },
  {
    title: t('局部重做', 'Rework'),
    image: 'changes',
    summary: t(
      '新回执让建议从 70 件变成 94 件。库存核对仍沿用原来的 v1。',
      'The order changes from 70 to 94 units. The inventory check stays at v1.',
    ),
  },
])
const selected = ref(0)
const current = computed(() => choices.value[selected.value])
const media = ref<HTMLDialogElement>()
const playing = ref(false)
const mediaError = ref(false)
const shot = (id: string) => './desktop-' + id + '.png'
const exercise = ref(0)
const steps = computed(() => [
  {
    title: t('模拟供应商延期', 'Change one source'),
    image: 'delay',
    description: t(
      '原回执说 24 件货会在第 3 天到仓。改到第 18 天后，已超出 14 天的备货周期，旧建议暂停验收。',
      'A shipment of 24 units slips from day 3 to day 18. It misses the 14-day window, so JAgent blocks approval of the old recommendation.',
    ),
  },
  {
    title: t('预览受影响的任务', 'Inspect the impact'),
    image: 'impact',
    description: t(
      '在途核查和补货建议依赖这份回执。确认前，你就能看到只有这两项需要重做，库存快照仍然有效。',
      'The shipment check and order proposal depend on the receipt. Preview both tasks before you rerun them. The original inventory count is still valid.',
    ),
  },
  {
    title: t('对比新版，再验收', 'Compare the results'),
    image: 'changes',
    description: t(
      '需求 112 件，现货 18 件，本期在途从 24 件变成 0 件。建议多补 24 件。验收只记录结果，演练不会下单。',
      'Demand is 112 units. There are 18 on hand and none arriving in time. The team recommends 94 instead of 70. Accepting the exercise never places an order.',
    ),
  },
])
const detail = ref('')
async function show(id = '') {
  mediaError.value = false
  playing.value = !id
  detail.value = id
  await nextTick()
  media.value?.showModal()
}
function dismiss() {
  playing.value = false
  detail.value = ''
  const url = new URL(location.href)
  if (url.searchParams.has('watch')) {
    url.searchParams.delete('watch')
    history.replaceState(null, '', url)
  }
}
function changeLanguage() {
  zh.value = !zh.value
  const url = new URL(location.href)
  url.searchParams.set('lang', lang.value)
  history.replaceState(null, '', url)
}
onMounted(() => {
  if (new URLSearchParams(location.search).get('watch') === '1') void show()
  if (location.hash === '#try') document.getElementById('try')?.scrollIntoView()
})
watchEffect(() => {
  document.documentElement.lang = zh.value ? 'zh-CN' : 'en'
  document.title = t('JAgent Desktop · 多智能体协作工作台', 'JAgent Desktop · A workspace for agent teams')
})
</script>
<template>
  <div class="d-home">
    <header class="d-nav d-width">
      <a class="d-brand" :href="'?lang=' + lang"
        ><img :src="'./brand.png'" width="32" height="32" alt="" />JAgent <span>Desktop</span></a
      >
      <nav>
        <a class="d-extra" href="#try">{{ t('在线体验', 'Try it') }}</a>
        <a class="d-extra" :href="manual">{{ t('使用手册', 'Guide') }}</a>
        <a class="d-extra" href="#integrations">{{ t('开发者', 'Developers') }}</a>
        <button type="button" @click="changeLanguage">
          {{ t('English', '中文') }}
        </button>
        <a :href="repo" class="d-git">GitHub <span aria-hidden="true">↗</span></a>
      </nav>
    </header>
    <main>
      <section class="d-hero d-width">
        <div class="d-copy">
          <a class="d-release" :href="repo + '/releases/tag/v' + version"
            ><span></span> {{ t('开源桌面工作台', 'Open source desktop app') }}<i></i> v{{ version }}
            <span aria-hidden="true">↗</span>
          </a>
          <h1 v-if="zh">说出目标，<br /><em>让主 Agent 分工。</em></h1>
          <h1 v-else>One chat.<br /><em>A team when needed.</em></h1>
          <p>
            {{
              t(
                '从一个主 Agent 开始。用一句话创建自己的员工，让他们分工、复核，或在你确认后跨系统填表。',
                'Create assistants for the work you repeat. Follow handoffs in one chat or preview a transfer between two web apps before you approve it.',
              )
            }}
          </p>
          <div class="d-buttons">
            <a class="d-primary" :href="download" data-download="desktop"
              ><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path
                  d="M2 3 11 1.8V11H2zm10.5-1.4L22 .4V11h-9.5zM2 12.5h9v9.2L2 20.5zm10.5 0H22V23l-9.5-1.1z"
                  fill="currentColor"
                /></svg
              >{{ t('下载 Windows 版', 'Download for Windows') }}</a
            >
            <button class="d-watch" @click="show()">
              <svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true">
                <path d="m7 4 12 8-12 8z" fill="currentColor" /></svg
              >{{ t('看演示', 'Watch demo') }}
            </button>
          </div>
          <a class="d-try" href="#try">{{
            t('免登录体验跨系统转填 ↓', 'Try a form transfer in your browser ↓')
          }}</a>
          <small>{{
            t('Windows x64 · 免安装 ZIP · 内置 Java 运行时', 'Windows x64 · Portable ZIP · Includes Java')
          }}</small>
          <small>{{
            t(
              '桌面端需登录 GitHub 并自备 API Key。当前版本未签名。',
              'Requires GitHub sign-in and your API key. Chinese UI. Unsigned.',
            )
          }}</small>
        </div>
        <div class="d-product">
          <button
            type="button"
            class="d-frame"
            @click="show(current.image)"
            :aria-label="t('放大桌面截图', 'Enlarge desktop screenshot')"
          >
            <img :src="shot(current.image)" :alt="current.summary" fetchpriority="high" />
            <span aria-hidden="true">⤢</span>
          </button>
          <div class="d-under">
            <div class="d-options" role="group" :aria-label="t('工作台功能', 'Workbench features')">
              <button
                v-for="(item, index) in choices"
                :key="item.image"
                :aria-pressed="selected === index"
                @click="selected = index"
              >
                {{ item.title }}
              </button>
            </div>
            <p aria-live="polite">{{ current.summary }}</p>
          </div>
        </div>
      </section>
      <WebWalkthrough :zh="zh" />
      <section id="practice" class="d-practice">
        <div class="d-width">
          <div class="d-kicker">
            {{ t('桌面演练   /   供应商延期', 'DESKTOP WALKTHROUGH   /   SUPPLIER DELAY') }}
          </div>
          <h2>
            {{ t('一份回执变了，哪些任务要重做？', 'One receipt changed. Which tasks need another run?') }}
          </h2>
          <p>
            {{
              t(
                '打开 JAgent.exe，用 GitHub 网页登录并验证自己的模型密钥。进入工作台后，点「偏好设置 → 返回离线示例」，再选「协作演练 → 供应商延期」。',
                'Sign in to GitHub in your browser and verify your own model key. Open 偏好设置 → 返回离线示例, then 协作演练 → 供应商延期.',
              )
            }}
          </p>
          <div class="d-proof">
            <div class="d-steps">
              <button
                v-for="(step, index) in steps"
                :key="step.image"
                :aria-pressed="exercise === index"
                @click="exercise = index"
              >
                <span>0{{ index + 1 }}</span
                ><b>{{ step.title }}</b
                ><small>{{ step.description }}</small>
              </button>
            </div>
            <button
              class="d-frame"
              type="button"
              :aria-label="t('放大演练截图', 'Enlarge exercise screenshot')"
              @click="show(steps[exercise].image)"
            >
              <img
                loading="lazy"
                :src="shot(steps[exercise].image)"
                :alt="steps[exercise].description"
              /><span aria-hidden="true">⤢</span>
            </button>
          </div>
        </div>
      </section>
      <section class="d-width d-start">
        <div>
          <div class="d-kicker">
            {{ t('从示例到你的工作区', 'YOUR WORKSPACE') }}
          </div>
          <h2>
            {{ t('带上自己的模型和工具', 'Use your own models and tools') }}
          </h2>
          <p>
            {{
              t(
                '在「模型与服务」中选择 DeepSeek 或配置本地模型。进入「本地任务」后，按需授权文件夹、技能和 MCP 服务。模型提供方可能收费。',
                'Connect DeepSeek or configure a local model. Choose a folder, skills and MCP servers for local tasks. Provider charges may apply.',
              )
            }}
          </p>
          <a :href="manual">{{ t('桌面使用手册', 'Desktop guide') }} ↗</a>
        </div>
        <div id="integrations">
          <div class="d-kicker">
            {{ t('给开发者', 'FOR DEVELOPERS') }}
          </div>
          <h2>
            {{ t('接入现有业务系统', 'Integrate with your app') }}
          </h2>
          <p>
            {{
              t(
                '在 Java 服务里定义角色、证据和操作面板。Vue 3 小机器人能在原页面展示同一份协作结果。',
                'Define roles, documents and operations in Java. The Vue 3 assistant can bring the same review into an existing business page.',
              )
            }}
          </p>
          <div class="d-links">
            <a :href="'?case=stock&lang=' + lang">{{ t('补货回放', 'Stock replay') }}</a>
            <a :href="'?case=travel&lang=' + lang">{{ t('差旅回放', 'Travel replay') }}</a>
            <a :href="repo + '/tree/main/examples/spring-vue'">Spring + Vue ↗</a>
          </div>
        </div>
      </section>
    </main>
    <footer class="d-width">
      <span>JAgent Desktop · MIT</span
      ><a :href="repo + '/blob/main/SECURITY.md'">{{ t('安全说明', 'Security') }}</a
      ><a :href="repo + '/releases/tag/v' + version">{{ t('版本记录与校验值', 'Release & checksums') }}</a>
    </footer>
    <dialog
      ref="media"
      class="d-media"
      @close="dismiss"
      @click.self="media?.close()"
      :aria-label="t('桌面预览', 'Desktop preview')"
    >
      <div>
        <div class="d-media-head">
          <b>JAgent Desktop</b><a v-if="playing" :href="film">{{ t('下载视频', 'Download WebM') }} ↗</a>
          <button type="button" autofocus @click="media?.close()" :aria-label="t('关闭', 'Close')">×</button>
        </div>
        <video
          v-if="playing && !mediaError"
          :src="playerUrl"
          controls
          playsinline
          autoplay
          muted
          @error="mediaError = true"
          :poster="shot('workbench')"
        ></video>
        <p v-else-if="mediaError">
          <a :href="film"
            >{{
              t('浏览器暂时无法播放，下载桌面演示', 'Playback unavailable. Download the desktop demo')
            }}
            ↗</a
          >
        </p>
        <img v-else-if="detail" :src="shot(detail)" :alt="t('桌面应用实机截图', 'Desktop app screenshot')" />
      </div>
    </dialog>
  </div>
</template>
