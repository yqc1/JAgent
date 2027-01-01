// Exercise a blank personal profile and a real unsent draft with no model responses.
import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'

await personalWindow(async (ui) => {
  const { page, click, button, field, calls, snap, resize } = ui
  const input = field('会话输入')
  const dialog = page.getByRole('dialog')
  const start = button('创建第一位员工')
  const draft = '整理本周周报，已合并的修复还未上线。\n请列出需要跟进的风险。'
  try {
    await resize(1280, 800)
    await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
    await start.waitFor()
    await page.getByText('当前仅有主 Agent', { exact: true }).waitFor()
    await field('会话模型').selectOption('m_alt')
    const access = button('访问权限 · 请求批准')
    await access.waitFor()
    await input.fill(draft)
    await start.waitFor()
    await snap('first-employee-start')
    await start.click()
    await click('周报助理')
    await snap('first-employee-form')
    assert.equal(await field('员工名称').inputValue(), '周报助理')
    assert.match(await field('工作要求（可选）').inputValue(), /合并和已上线/)
    await click('交付复核员')
    assert.equal(await field('员工名称').inputValue(), '交付复核员')
    await click('交付复核员')
    assert.equal(await field('员工名称').inputValue(), '')
    await field('日常职责').fill('保留自定义职责')
    assert(await button('周报助理').isDisabled())
    await resize(860, 600)
    await click('暂不创建')
    await click('放弃修改')
    await dialog.waitFor({ state: 'hidden' })
    await start.waitFor()
    assert.equal(await input.inputValue(), draft)
    assert.equal(calls.length, 0)
    await access.waitFor()
    await start.click()
    await click('周报助理')
    await snap('first-employee-small')
    assert(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    assert(
      await dialog.locator('.employee-scope').evaluate((el) => {
        const box = el.getBoundingClientRect()
        return box.height > 0 && box.top >= 0 && box.bottom <= innerHeight
      }),
    )
    await field('员工名称').fill('本周简报员')
    await field('允许主 Agent 按职责安排工作').uncheck()
    assert.equal(await field('允许主 Agent 按职责安排工作').isChecked(), false)
    await click('确认创建员工')
    await dialog.waitFor({ state: 'hidden' })
    await start.waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '会话输入')
    assert.equal(await input.inputValue(), draft)
    assert.equal(await field('会话模型').inputValue(), 'm_alt')
    assert.equal(await button('自动协作').getAttribute('aria-pressed'), 'true')
    await access.waitFor()
    await page.locator('.auto-advice').filter({ hasText: '点名' }).waitFor()
    await click('自动协作')
    await page.locator('.auto-advice').filter({ hasText: '已关闭' }).waitFor()
    await click('自动协作')
    assert.equal(await input.inputValue(), draft)
    assert.equal(await page.evaluate(async () => (await window.jagent.call('runs')).length), 0)
    await snap('first-employee-return')
    await resize(1280, 800)
    await click('我的员工')
    assert.equal(await page.locator('.text-employee').count(), 1)
    await page.getByRole('heading', { name: '本周简报员' }).waitFor()
    await click('编辑职责')
    assert.equal(await button('会议记录员').count(), 0)
    assert.match(await field('工作要求（可选）').inputValue(), /待核实/)
    await click('取消')
    assert.equal(calls.length, 0)
    console.log(
      'PASS · first hire keeps the current draft, model and focus. Local examples never send or replace custom fields.',
    )
  } catch (error) {
    await snap('first-employee-failed').catch(() => {})
    throw error
  }
})
