// User journeys run in a hidden window with synthetic committed sessions. No model request.
import { strict as assert } from 'node:assert'
import { mkdirSync, writeFileSync, utimesSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { desktop } from '../scripts/paths.mjs'
import { modelWindow } from './model-window.mjs'

const home = temporaryDirectory('experience')
const reports = temporaryDirectory('reports')
const screenshots = join(desktop, 'test-results', 'experience')
mkdirSync(screenshots, { recursive: true })
const dir = join(home.path, 'inference', 'sessions')
mkdirSync(dir, { recursive: true })
const seed = (id, user, text, minutes) => {
  const file = join(dir, Buffer.from(id).toString('hex') + '.json')
  const messages = [
    { role: 'USER', text: user, calls: [] },
    { role: 'ASSISTANT', text, calls: [] },
  ]
  writeFileSync(file, JSON.stringify({ id, revision: 1, messages }))
  const when = new Date(Date.now() - 60000 * minutes)
  utimesSync(file, when, when)
  return file
}
const source =
  '**票据核对单**\n\n- 已核合计 228.50 元\n- 待补 TR-03 共 36.80 元\n\n| 单号 | 状态 |\n| :--- | ---: |\n| TR-01 | 齐全 |\n| TR-03 | 待补 |\n\n<img src=x onerror=alert(1)>'
const id = 's-001'
const file = seed(id, '核对差旅报销表，列出需要补票的项目', source, 1)
seed('s-857', '整理会议记录和待办', '需确认会议时间。', 4)
seed('s-874', '准备业务回访', '内容待补充。', 5)
seed('s-915', '查询上周的发票', '发票已寄出。', 20)
seed('s-941', '更新供应商资料', '等待复核。', 66)
seed('s-999', '检查门店库存', '有货。', 98)
const model = {
  id: 'm_ds',
  name: 'DeepSeek · Flash',
  provider: 'deepseek',
  endpoint: 'https://api.deepseek.com/chat/completions',
  model: 'deepseek-flash',
  stream: true,
  auth: 'env',
}
writeFileSync(
  join(home.path, 'models.json'),
  JSON.stringify({
    book: { entries: [model], bindings: {}, defaultId: 'm_ds', revision: 1, autoStart: true },
    secrets: {},
  }),
)
process.env.DEEPSEEK_API_KEY = 'ui-check-no-network'
process.env.JAGENT_TEST_SILENT = '1'
let ui
try {
  ui = await modelWindow(home.path, 'experience', true)
  const { page, app, get, click, field, dialog } = ui
  assert(await app.evaluate(({ BrowserWindow }) => !BrowserWindow.getAllWindows().some((w) => w.isVisible())))
  assert((await get('runtime')).personal)
  const aside = page.locator('aside.rail')
  await aside.locator('.navtree .thread').filter({ hasText: '核对差旅报销' }).waitFor()
  const snap = async (name) => {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.invalidate())
    // First read wakes a hidden Chromium compositor. Discard its previous frame.
    await app.evaluate(async ({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents
      await wc.capturePage(undefined, { stayHidden: true, stayAwake: true })
      wc.invalidate()
    })
    await page.waitForTimeout(1100)
    const image = await app.evaluate(async ({ BrowserWindow }) =>
      (
        await BrowserWindow.getAllWindows()[0].webContents.capturePage(undefined, {
          stayHidden: true,
          stayAwake: true,
        })
      )
        .toPNG()
        .toString('base64'),
    )
    writeFileSync(join(screenshots, name + '.png'), Buffer.from(image, 'base64'))
  }
  const rail = await aside.innerText()
  const recent = rail.includes('核对差旅报销')
  await click('新会话', aside)
  const draft = '下周三的供应商会谈议程'
  await field('会话输入').fill(draft)
  await click('运行记录', aside)
  await page.getByRole('button', { name: /已保存会话/ }).click()
  await field('查找已保存会话').fill('差旅报销')
  assert.equal(await page.locator('.desk-item').count(), 1)
  await field('查找已保存会话').clear()
  assert.match(await page.locator('.desk-item').first().innerText(), /核对差旅报销/)
  await snap('after-history')
  await page
    .locator('.desk-item')
    .filter({ hasText: /s-001|核对差旅报销/ })
    .first()
    .click()
  await page.locator('.agent-chat .result-copy').first().waitFor()
  assert.equal(await page.locator('.agent-chat table tbody tr').count(), 2)
  assert.equal(await page.locator('.agent-chat .jagent-prose img').count(), 0)
  assert((await page.locator('.agent-chat .jagent-prose').innerText()).includes('<img src=x'))
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (s) => {
          window.__testCopy = s
        },
      },
      configurable: true,
    })
  })
  await click('复制回答')
  assert.equal(await page.evaluate(() => window.__testCopy), source)
  await click('查看原文')
  assert.equal(await page.locator('pre.result-copy').textContent(), source)
  await click('查看排版')
  const markup = await page.locator('.agent-chat strong').count()
  const copy = await page.getByRole('button', { name: '复制回答' }).count()
  await page.locator('.toaster').first().waitFor({ state: 'hidden', timeout: 5000 })
  await snap('after-chat')
  await page.keyboard.press('Control+k')
  await field('搜索关键词').fill('差旅报销')
  const found = await dialog.locator('.memberRow').count()
  await page.keyboard.press('Escape')
  const hasDraft = await aside.getByText(/供应商会谈议程/).count()
  await click('新会话', aside)
  assert.equal(await field('会话输入').inputValue(), '')
  assert(hasDraft)
  await aside.getByText(draft).click()
  const restored = (await field('会话输入').inputValue()) === draft
  await click('本地任务')
  assert.equal(await dialog.getByText('载入练习示例').count(), 0)
  const folder = reports.path
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] })
  }, folder)
  await click('选择目录', dialog)
  await click('进入工作区', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await field('会话输入').waitFor()
  assert.equal(await field('会话输入').inputValue(), '')
  assert.equal(await aside.getByText(draft).count(), 0)
  await click('本地任务')
  await click('返回个人工作区', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await aside.getByText(draft).click()
  assert.equal(await field('会话输入').inputValue(), draft)
  await field('会话输入').clear()
  assert.equal(await aside.getByText(draft).count(), 0)
  // One failed run-list poll used to leave a healthy server marked offline until a board event.
  await app.evaluate(() => {
    const original = globalThis.fetch
    globalThis.fetch = (url, options) => {
      if (String(url).endsWith('/runs')) {
        globalThis.fetch = original
        return Promise.reject(Error('Simulated temporary interruption'))
      }
      return original(url, options)
    }
  })
  await page.locator('.connection-lost').waitFor({ timeout: 6000 })
  await page.locator('.connection-lost').waitFor({ state: 'hidden', timeout: 6000 })
  await aside
    .getByText(/核对差旅报销/)
    .first()
    .click()
  await page.locator('.agent-chat table').waitFor()
  await click('分支')
  await aside.getByText(/分支 [A-F0-9]{4} · 核对差旅/).waitFor()
  const branch = (await get('sessions')).find((k) => k.startsWith('fork-'))
  assert(branch)
  assert.equal((await get('session', { id: branch })).messages.at(-1).text, source)
  await ui.app.close()
  ui = await modelWindow(home.path, 'experience', true)
  await ui.page
    .locator('aside.rail')
    .getByText(/分支 [A-F0-9]{4} · 核对差旅/)
    .waitFor()
  const results = { recent, markup, copy, found, restored }
  console.log('AUDIT', results)
  assert.deepEqual(results, { recent: true, markup: 1, copy: 1, found: 1, restored: true })
  console.log(
    'PASS · session order, find by title, safe answer display, copy, draft isolation, reconnect and persistent branch names',
  )
  assert.equal((await ui.get('runs')).length, 0)
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).messages.at(-1).text, source)
} finally {
  if (ui) await ui.app.close()
  home.close()
  reports.close()
}
