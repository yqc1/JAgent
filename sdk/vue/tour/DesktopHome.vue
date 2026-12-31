<script setup lang="ts">
import { computed, ref, watchEffect, nextTick, onMounted } from 'vue'
import { publishedVersion as version } from '../../../desktop/package.json'

const repo = 'https://github.com/yqc1/JAgent'
const release = repo + '/releases/download/v' + version + '/'
const download = release + 'JAgent-Desktop-' + version + '-windows-x64-portable.zip'
const requested = new URLSearchParams(location.search).get('lang')
const zh = ref(requested ? requested === 'zh' : navigator.language.startsWith('zh'))
const t = (cn: string, en: string) => (zh.value ? cn : en)
const lang = computed(() => (zh.value ? 'zh' : 'en'))
const manual = computed(() => repo + '/blob/main/' + t('docs/desktop.md', 'docs/en.md'))
const choices = computed(() => [
  {
    title: t('会话内协作', 'In chat'),
    image: 'auto-live',
    summary: t(
      '成本分析师和风险专员同时工作。交付复核员等两份报告到齐，再检查结论。',
      'Cost and risk checks run in parallel. The reviewer waits for both reports before checking the recommendation.',
    ),
  },
  {
    title: t('分栏', 'Split view'),
    image: 'auto-side',
    summary: t(
      '需要细看时展开分栏。随时接手或停止任务，回到同一条对话。',
      'Keep the conversation in view while following each assignment. Take over or stop the run at any time.',
    ),
  },
  {
    title: t('查看交付', 'Reports'),
    image: 'auto-result',
    summary: t(
      '本轮完成后直接查看每位员工的交付。历史会话默认折叠，点开不会重复执行。',
      'Inspect each delivery as the team finishes. Saved reports reopen on demand without running the tasks again.',
    ),
  },
  {
    title: t('网页员工', 'Web assistant'),
    image: 'web-handoff',
    summary: t(
      '主 Agent 提议交给网页员工。由你在本机打开系统、登录并确认要填的内容。',
      'The main agent suggests a web assistant. Open the site locally, sign in yourself and review the fields before filling.',
    ),
  },
  {
    title: t('会话权限', 'Permissions'),
    image: 'session-access',
    summary: t(
      '默认请求批准。完全访问需再次确认，限本次会话的主 Agent 和受派员工。',
      'The default asks for approval. Full access requires confirmation and applies only to this chat and its assigned assistants.',
    ),
  },
])
const selected = ref(0)
const current = computed(() => choices.value[selected.value])
const media = ref<HTMLDialogElement>()
const clip = ref<HTMLVideoElement>()
const shot = (id: string) => './desktop-' + id + '.png'
const stepIndex = ref(0)
const steps = computed(() => [
  {
    title: t('告诉主 Agent 你要做什么', 'Start with your own work'),
    image: 'start',
    description: t(
      '登录 GitHub，连接自己的模型。用文件夹按钮选择 Git 项目，告诉主 Agent 你每天怎样整理进展。',
      'Sign in to GitHub and connect your model. Choose your Git folder and describe the daily report you need.',
    ),
  },
  {
    title: t('确认 Git 日报助理的职责', 'Review the proposed assistant'),
    image: 'hiring',
    description: t(
      '在会话里核对名字、职责、工具和工作要求。确认后加入「我的员工」。创建员工不会启动定时任务。',
      'Review the name, duties, tools and instructions before adding the assistant. Creating one does not schedule background runs.',
    ),
  },
  {
    title: t('决定这次能做什么', 'Set the scope for this chat'),
    image: 'session-access',
    description: t(
      '下次直接问「这周仓库有哪些变化？」。主 Agent 根据上下文安排工作。可只读，也可逐次批准写入和命令。',
      'Ask what changed this week. The main agent considers the request and available assistants. Stay read-only or approve writes and commands as they come up.',
    ),
  },
])
const detail = ref('')
async function show(id = current.value.image) {
  detail.value = id
  await nextTick()
  media.value?.showModal()
}
async function playMotion() {
  await show('motion')
  // Some browsers require a second gesture. Native playback controls remain available.
  await clip.value?.play().catch(() => {})
}
function dismiss() {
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
  const watch = new URLSearchParams(location.search).get('watch')
  if (watch === '1') void show()
  if (watch === 'motion') void show('motion')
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
        <a class="d-extra" href="#try">{{ t('开始使用', 'Get started') }}</a>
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
                '先和主 Agent 聊。把反复要做的工作交给自己创建的数字员工，随时看进度、接手或停止。',
                'Create assistants for the work you repeat. Follow each handoff in the conversation, take over a task or stop it at any time.',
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
            <button type="button" class="d-watch" @click="playMotion">
              <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="currentColor">
                <path d="M3 2a1 1 0 0 1 1.5-.86l10 6a1 1 0 0 1 0 1.72l-10 6A1 1 0 0 1 3 14Z" />
              </svg>
              {{ t('观看协作过程', 'Watch a handoff') }}
            </button>
          </div>
          <small>{{
            t('Windows x64 · 免安装 ZIP · 内置 Java 运行时', 'Windows x64 · Portable ZIP · Includes Java')
          }}</small>
          <small>{{
            t(
              '桌面端需登录 GitHub 并自备 API Key。当前版本未签名。',
              'Requires GitHub sign-in and your API key. Chinese UI. Unsigned.',
            )
          }}</small>
          <a class="d-start" href="#try">{{ t('从 Git 日报开始 ↓', 'Start with a Git report ↓') }}</a>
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
      <section id="try" class="d-guide">
        <div class="d-width">
          <div class="d-kicker">{{ t('开始使用   /   Git 日报', 'GET STARTED   /   GIT REPORTS') }}</div>
          <h2>{{ t('把每天要翻的提交记录交给一位员工', 'Give your daily Git report to an assistant') }}</h2>
          <p>
            {{
              t(
                '第一次打开只有主 Agent。你的员工由你创建，或由主 Agent 提议、你确认后加入。',
                'Start with a single main agent. Add assistants yourself or confirm a proposal in chat.',
              )
            }}
          </p>
          <div class="d-proof">
            <div class="d-steps">
              <button
                v-for="(step, index) in steps"
                :key="step.image"
                :aria-pressed="stepIndex === index"
                @click="stepIndex = index"
              >
                <span>0{{ index + 1 }}</span
                ><b>{{ step.title }}</b
                ><small>{{ step.description }}</small>
              </button>
            </div>
            <button
              class="d-frame"
              type="button"
              :aria-label="t('放大步骤截图', 'Enlarge setup screenshot')"
              @click="show(steps[stepIndex].image)"
            >
              <img
                loading="lazy"
                :src="shot(steps[stepIndex].image)"
                :alt="steps[stepIndex].description"
              /><span aria-hidden="true">⤢</span>
            </button>
          </div>
        </div>
      </section>
      <section class="d-width d-start">
        <div>
          <div class="d-kicker">
            {{ t('你的工作区', 'YOUR WORKSPACE') }}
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
          <b>{{ detail === 'motion' ? t('协作动效 · 测试数据', 'Collaboration · Scripted data') : 'JAgent Desktop' }}</b>
          <button type="button" autofocus @click="media?.close()" :aria-label="t('关闭', 'Close')">×</button>
        </div>
        <video
          v-if="detail === 'motion'"
          ref="clip"
          :src="'./desktop-motion.webm'"
          controls
          muted
          playsinline
          preload="metadata"
          :aria-label="t('从整理 Git 日报到多人并行、等待批准和汇总', 'A Git report, parallel tasks, approval and synthesis')"
        />
        <img v-else-if="detail" :src="shot(detail)" :alt="t('桌面应用实机截图', 'Desktop app screenshot')" />
      </div>
    </dialog>
  </div>
</template>
