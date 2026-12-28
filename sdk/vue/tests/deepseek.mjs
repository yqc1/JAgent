// Optional, paid, one prompt. The browser receives neither a model secret nor the local server token.
// Run only against a dedicated configured DeepSeek test profile and unpackaged desktop build.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { modelWindow } from '../../../desktop/tests/model-window.mjs'
import { requireDeepSeek } from '../../../desktop/tests/deepseek-checks.mjs'
import { officeFixture, selectOffice } from '../../../desktop/tests/office-fixture.mjs'
import { temporaryDirectory } from '../../../desktop/scripts/temp.mjs'
import { runHost } from './host.mjs'
import { standalone } from './global.mjs'

const useWidget = process.argv.includes('--widget')
const profile = process.env.JAGENT_DS_PROFILE
if (!profile || !existsSync(join(profile, 'models.json')) || process.env.JAGENT_ALLOW_DEEPSEEK_TEST !== '1')
  throw Error('Opt in with a configured DeepSeek test profile')
process.env.JAGENT_TEST_SILENT = '1'
const prompt =
  '仅处理以下虚构数据，不调用工具。两笔交通费分别为 186.50 元、42.00 元。请只输出一个 Markdown 表格，表头为“项目”和“合计（元）”，仅一行“交通费”及金额，保留两位小数。'
const ui = await modelWindow(profile, 'web-sdk', true)
const office = temporaryDirectory('vue-office')
let requested = false,
  complete = false,
  currentId = '',
  sessionId = '',
  alias = ''
let usage
try {
  assert.ok(
    await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((w) => !w.isVisible())),
  )
  alias = await requireDeepSeek(ui)
  await selectOffice(ui, officeFixture(office.path), false)
  assert.equal(await requireDeepSeek(ui), alias)
  const runtime = await ui.get('runtime')
  assert.equal(runtime.localTasks.write, false)
  const workers = await ui.get('workers')
  assert.ok(workers.some((w) => w.name === 'assistant'))
  await runHost(async ({ page, demo, field, click, snap }) => {
    await standalone(page, demo)
    // Only these three RPCs and only the synthetic identifiers are bridged into the hidden test browser.
    await page.exposeFunction('testCall', async (method, input) => {
      if (
        method === 'start' &&
        !requested &&
        input.worker === 'assistant' &&
        input.task === prompt &&
        /^s-[a-f0-9]{32}$/.test(input.session)
      ) {
        requested = true
        sessionId = input.session
        assert.equal(await requireDeepSeek(ui), alias)
        const result = await ui.get('start', { worker: 'assistant', task: prompt, session: sessionId })
        currentId = result.id
        return result
      }
      if (currentId && method === 'run' && input.id === currentId) {
        const view = await ui.get('run', { id: currentId })
        assert.equal(view.run.model, alias)
        assert.equal(view.run.session, sessionId)
        assert.equal(view.run.approvals.length, 0)
        if (view.result) {
          complete = true
          usage = view.result.usage
        }
        return view
      }
      if (complete && method === 'session' && input.id === sessionId)
        return ui.get('session', { id: sessionId })
      throw Error('Unexpected smoke-test request')
    })
    await ui.page.exposeFunction('deliverSDK', async (notice) => {
      if (!page.isClosed())
        await page.evaluate((event) => window.receiveNotice?.(event), notice).catch(() => {})
    })
    await page.exposeFunction('watchRun', async (id, after) => {
      assert.equal(id, currentId)
      assert.equal(after, 0)
      await ui.page.evaluate((run) => {
        window.endSDK = window.jagent.watch('runs', run, 0, (event) => {
          if (!('type' in event)) return
          void window.deliverSDK({
            runId: run,
            type: event.type,
            path: event.path,
            sequence: event.sequence,
            data: event.type === 'TEXT_DELTA' ? { text: event.data.text } : {},
          })
        })
      }, id)
    })
    await page.evaluate((widget) => {
      const client = {
        call: (k, v) => window.testCall(k, v),
        watch: (topic, id, after, listener) => {
          if (topic !== 'runs') throw Error('Unexpected subscription')
          window.receiveNotice = listener
          void window.watchRun(id, after)
          return () => {
            window.receiveNotice = undefined
          }
        },
      }
      if (widget) {
        window.bot = JAgentVue.mountJAgentWidget({
          client,
          worker: 'assistant',
          title: '差旅核对',
          workerLabel: 'DeepSeek Flash',
        })
        return
      }
      Vue.createApp({
        render: () =>
          Vue.h(JAgentVue.JAgentChat, { client, worker: 'assistant', history: false, title: '差旅核对' }),
      }).mount('#host')
    }, useWidget)
    if (useWidget) await click('打开差旅核对')
    await field('会话输入').fill(prompt)
    await click('发送')
    await page.locator('.jg-answer').last().waitFor({ timeout: 80000 })
    await page.locator('.jg-answer table tbody tr').last().waitFor()
    assert.match(await page.locator('.jg-answer table').innerText(), /228\.50/)
    assert.equal(usage.modelCalls, 1)
    assert.equal(usage.toolCalls, 0)
    assert.equal((await ui.get('session', { id: sessionId })).messages[0].text, prompt)
    if (useWidget) {
      await snap('widget-deepseek', false)
      await page.evaluate(() => window.bot.unmount())
    }
    console.log(
      'PASS · Vue ' +
        (useWidget ? 'floating widget' : 'chat') +
        ' → desktop bridge → Java → DeepSeek Flash → stored synthetic session and Markdown table',
      usage,
    )
  })
} finally {
  await ui.page.evaluate(() => window.endSDK?.()).catch(() => {})
  try {
    await ui.close()
  } finally {
    office.close()
  }
}
