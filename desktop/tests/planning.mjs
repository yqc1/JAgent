import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { desktop } from '../scripts/paths.mjs'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { modelWindow } from './model-window.mjs'

process.env.JAGENT_TEST_SILENT = '1'
const home = temporaryDirectory('planning')
let ui
try {
  ui = await modelWindow(home.path, 'planning')
  const { app, page, dialog, click, mast, field, get } = ui
  const button = (name, root = page) => root.getByRole('button', { name, exact: true })
  const snapshot = async () => (await get('board', { id: 'welcome' })).board
  const screenshot = async (name) => {
    const folder = join(desktop, 'test-results', 'planning')
    mkdirSync(folder, { recursive: true })
    const image = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (win.isVisible()) throw Error('Expected a hidden window')
      const options = { stayHidden: true, stayAwake: true }
      const view = win.webContents
      await view.capturePage(undefined, options)
      view.invalidate()
      await new Promise((resolve) => setTimeout(resolve, 380))
      return (await view.capturePage(undefined, options))
        .resize({ width: Math.min(1440, win.getContentSize()[0]) })
        .toPNG()
        .toString('base64')
    })
    writeFileSync(join(folder, name + '.png'), Buffer.from(image, 'base64'))
  }
  async function resize(width, height) {
    await app.evaluate(
      ({ BrowserWindow }, [width, height]) => BrowserWindow.getAllWindows()[0].setContentSize(width, height),
      [width, height],
    )
    await page.waitForFunction((w) => Math.abs(innerWidth - w) < 6, width)
    const visible = await mast.evaluate((el) =>
      Array.from(el.querySelectorAll('button'))
        .filter((b) => b.offsetWidth > 0)
        .every((b) => {
          const r = b.getBoundingClientRect()
          return r.left >= 0 && r.right <= window.innerWidth + 1
        }),
    )
    assert(visible, 'title controls overflow at ' + width)
  }
  for (const size of [
    [960, 690],
    [1135, 735],
    [1240, 808],
    [1450, 930],
  ])
    await resize(...size)
  const before = await snapshot()
  await click('一句话组队', mast)
  await field('协作目标').fill('核对库存和在途采购，整理一份补货建议')
  await click('生成分工', dialog)
  await button('仅创建任务', dialog).waitFor()
  const rows = dialog.locator('.team-plan-row')
  assert.equal(await rows.count(), 5)
  assert.equal((await snapshot()).version, before.version)
  assert.equal((await get('runs')).length, 0)
  await screenshot('plan')
  const step = rows.first()
  await step.locator('summary').click()
  assert.ok(!(await step.innerText()).includes('通知供应商'))
  const tool = step.getByLabel('查询实时库存')
  await tool.uncheck()
  await step.getByRole('alert').filter({ hasText: '需要工具' }).waitFor()
  assert.ok(await button('创建并执行', dialog).isDisabled())
  await tool.check()
  await step.getByLabel('提示词').fill('请核对冻结库存和可售库存，说明口径。')
  await step.getByLabel('工具调用上限').fill('4')
  await step.getByLabel('时限（分钟）').fill('7')
  await screenshot('permissions')
  await click('仅创建任务', dialog)
  await dialog.waitFor({ state: 'hidden' })
  const after = await snapshot()
  const batch = after.tasks.slice(before.tasks.length)
  assert.equal(batch.length, 5)
  assert(batch.every((t) => t.status === 'queued' && t.spec.recipients.length === 4))
  assert.deepEqual(
    batch[3].spec.deps,
    batch.slice(0, 3).map((t) => t.id),
  )
  assert.deepEqual(batch[4].spec.deps, [batch[3].id])
  assert.equal(batch[0].spec.maxCalls, 4)
  assert.equal(batch[0].spec.deadline, 7)
  assert.match(batch[0].spec.prompt, /口径/)
  console.log(
    'PASS · hidden desktop, responsive header, five-step preview, restricted tools, required skills, edited limits, atomic queue',
  )
  await click('业务面板', mast)
  const panel = field('切换业务面板')
  await panel.selectOption('support')
  const row = (id) => page.locator('.record-item').filter({ hasText: id })
  const assistant = page.locator('.record-assistant')
  await row('JA-1047').click()
  await field('客户反馈（选填）').fill('退换进度待确认')
  await field('单据问题').fill('缺少配件如何处理？')
  await click('问这张单', assistant)
  await assistant.locator('.result-copy:visible').filter({ hasText: '装箱清单' }).first().waitFor()
  assert((await assistant.innerText()).includes('JA-1047'))
  await row('JA-1046').click()
  assert.equal(await assistant.locator('.result-copy').count(), 0)
  await click('问这张单', assistant)
  await assistant.locator('.result-copy:visible').filter({ hasText: '7 天窗口' }).first().waitFor()
  assert(!(await assistant.innerText()).includes('JA-1047'))
  await row('JA-1047').click()
  assert.equal(await field('客户反馈（选填）').inputValue(), '退换进度待确认')
  assert.equal(await field('单据问题').inputValue(), '缺少配件如何处理？')
  await assistant.locator('.result-copy:visible').filter({ hasText: '装箱清单' }).first().waitFor()
  await screenshot('assistant')
  await click('组队核对', assistant)
  await click('生成分工', dialog)
  await button('创建并执行', dialog).waitFor()
  assert.equal(await rows.count(), 2)
  assert.match(await rows.first().innerText(), /JA-1047/)
  await click('创建并执行', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForFunction(
    async () =>
      (await window.jagent.call('board', { id: 'welcome' })).board.tasks.at(-1)?.status === 'review',
  )
  const completed = await snapshot()
  const team = completed.tasks.slice(-2)
  assert.deepEqual(
    team.map((t) => t.spec.agent),
    ['care', 'triage'],
  )
  assert.deepEqual(
    team.map((t) => t.status),
    ['done', 'review'],
  )
  const report = completed.files.find((a) => a.id === team[1].output)
  assert.match(report.text, /JA-1047/)
  assert.match(report.text, /装箱清单/)
  assert.doesNotMatch(report.text, /JA-1046/)
  console.log(
    'PASS · record assistant, isolated drafts, two related roles, tool-backed check and final review',
  )
  await click('业务面板', mast)
  await panel.selectOption('purchase')
  await field('申请编号').fill('PO-112')
  await field('商品名称').fill('蓝牙耳机')
  await field('采购数量').fill('3')
  await field('含税单价（元）').fill('149.991')
  await field('期望到货日（选填）').fill('2027-01-18')
  const submit = async () => {
    await click('提交采购申请')
  }
  const count = (await get('runs')).length
  await submit()
  await page.getByRole('alert').filter({ hasText: '最多两位小数' }).waitFor()
  assert.equal((await get('runs')).length, count)
  assert.equal(await field('含税单价（元）').getAttribute('aria-invalid'), 'true')
  await field('含税单价（元）').fill('149.99')
  await screenshot('purchase')
  await submit()
  const review = page.locator('.change-review')
  await review.getByText('¥449.97', { exact: true }).waitFor()
  await review.locator('summary').click()
  assert.match(await review.innerText(), /3 件 × ¥149.99/)
  await screenshot('approval')
  await click('允许本次调用')
  await page.locator('.result-copy:visible').filter({ hasText: '已创建采购申请' }).first().waitFor()
  console.log(
    'PASS · Java-generated purchase form, 422 inline field errors, precise preview, source evidence and approved run',
  )
} finally {
  try {
    await ui?.close()
  } finally {
    home.close()
  }
}
