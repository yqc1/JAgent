import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'

await personalWindow(
  async (ui) => {
    const { app, field, button, click, calls, page, resize, snap } = ui
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
    )
    const input = field('会话输入')
    const access = button('访问权限 · 请求批准')
    const list = page.getByRole('listbox', { name: '可点名的员工' })
    const draft = '整理本周周报，代码已合并，发布待核实。\n请给出结论和需要我确认的事项。'
    try {
      await resize(1280, 800)
      await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
      await field('会话模型').selectOption('m_alt')
      await input.fill(draft)
      await click('我的员工')
      const profiles = [
        ['周报助理', '整理本周完成事项、未解决的问题和下周计划。'],
        ['交付复核员', '核对交付依据，标记尚未确认的事项。'],
        ['会议记录员', '整理会议纪要和下次讨论事项。'],
        ['暂停员工', '不会分到工作。'],
      ]
      for (const [name, duty] of profiles) {
        await click('创建员工')
        await field('员工名称').fill(name)
        await field('日常职责').fill(duty)
        if (name === '交付复核员') await field('允许主 Agent 按职责安排工作').uncheck()
        await click('确认创建员工')
        await page.getByRole('dialog').waitFor({ state: 'hidden' })
      }
      const card = (name) => page.locator('.text-employee').filter({ hasText: name })
      await card('暂停员工').locator('summary').click()
      await click('停用')
      await card('暂停员工')
        .getByText(/已停用/)
        .waitFor()
      assert.equal(await card('暂停员工').getByRole('button', { name: '在会话中点名' }).count(), 0)
      await card('暂停员工').locator('summary').click()
      await snap('mentions-directory')
      await card('周报助理').getByRole('button', { name: '在会话中点名' }).click()
      await input.waitFor()
      assert.equal(await input.inputValue(), '@周报助理，' + draft)
      assert.equal(await field('会话模型').inputValue(), 'm_alt')
      await access.waitFor()
      await click('点名员工')
      await list.waitFor()
      assert(await button('运行').isDisabled())
      await input.press('Control+Enter')
      assert.equal(calls.length, 0)
      await list.waitFor()
      assert.equal(await list.getByRole('option').count(), 2)
      await snap('mentions-draft')
      await list.getByRole('option', { name: /交付复核员/ }).click()
      const addressed = '@周报助理，@交付复核员，' + draft
      assert.equal(await input.inputValue(), addressed)
      await page.getByText(/本次仅可指派 周报助理、交付复核员/).waitFor()
      const quoted = draft + '正文里提到“@交付复核员”的意见。'
      const original = '＠交付复核员，＠周报助理，' + quoted
      await input.fill(original)
      await page.getByText(/本次仅可指派 交付复核员、周报助理/).waitFor()
      await click('我的员工')
      await card('交付复核员').getByRole('button', { name: '编辑职责' }).click()
      await field('员工名称').fill('原复核员')
      await click('保存修改')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await click('创建员工')
      await field('员工名称').fill('交付复核员')
      await field('日常职责').fill('新职责，待用户确认。')
      await field('允许主 Agent 按职责安排工作').uncheck()
      await click('确认创建员工')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await page.locator('aside .draft-thread').filter({ hasText: '周报助理' }).click()
      await button('选中原点名').waitFor()
      await input.fill('这次' + original)
      assert(await button('运行').isDisabled())
      await input.fill('这次交给' + original)
      await button('选中原点名').waitFor()
      await input.fill(original)
      assert(await button('运行').isDisabled())
      await input.press('Control+Enter')
      assert.equal(calls.length, 0)
      assert.equal(await button('改为发给会话模型').count(), 0)
      await snap('mentions-changed')
      await click('选中原点名')
      assert.equal(
        await input.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)),
        '＠交付复核员，',
      )
      await input.press('Backspace')
      await button('选中原点名').waitFor({ state: 'hidden' })
      assert.equal(await input.inputValue(), '＠周报助理，' + quoted)
      await page.getByText(/本次仅可指派 周报助理，/).waitFor()
      await snap('mentions-preserved')
      await click('我的员工')
      await card('原复核员').locator('summary').click()
      await card('原复核员').getByRole('button', { name: '停用' }).click()
      await card('原复核员')
        .getByText(/已停用/)
        .waitFor()
      await page.locator('aside .draft-thread').filter({ hasText: '周报助理' }).click()
      await input.fill('发到 me@')
      assert.equal(await list.count(), 0)
      await input.fill('@')
      await list.waitFor()
      await input.press('Escape')
      assert.equal(await list.count(), 0)
      assert.equal(await input.inputValue(), '@')
      await input.fill('＠周')
      await list.waitFor()
      assert.equal(await list.getByRole('option').count(), 1)
      await input.evaluate((el) => {
        el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
        el.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Enter', isComposing: true }))
        el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
      })
      assert.equal(await input.inputValue(), '＠周')
      await list.waitFor()
      await input.press('Enter')
      assert.equal(await input.inputValue(), '@周报助理，')
      assert(await button('运行').isDisabled())
      await input.press('Control+Enter')
      assert.equal(calls.length, 0)
      await resize(860, 600)
      await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'dark'))
      await input.fill('@')
      await list.waitFor()
      assert.equal(await list.getByRole('option').count(), 3)
      await input.press('ArrowDown')
      assert.equal(await page.locator('.toaster.error').count(), 0)
      await snap('mentions-small')
      assert(
        await page.locator('.prompt-box').evaluate((el) => {
          const rect = el.getBoundingClientRect()
          return rect.top >= 0 && rect.bottom <= innerHeight && el.scrollWidth <= el.clientWidth + 1
        }),
      )
      const name = await list.locator('[aria-selected=true] strong').textContent()
      await input.press('Enter')
      assert.equal(await input.inputValue(), '@' + name + '，')
      await input.fill('')
      await click('自动协作')
      await input.fill('@周')
      await list.waitFor()
      await input.press('Enter')
      await input.press('Control+Enter')
      await button('启用自动协作').waitFor()
      assert.equal(await button('改为发给会话模型').count(), 0)
      assert(await button('运行').isDisabled())
      assert.equal(calls.length, 0)
      await click('启用自动协作')
      await input.fill('@周报助理，')
      await page.keyboard.insertText('＠')
      await list.waitFor()
      await page.keyboard.insertText('复')
      await list.waitFor()
      await input.press('Enter')
      await page.keyboard.insertText(draft)
      assert.equal(await input.inputValue(), addressed)
      assert.equal(await field('会话模型').inputValue(), 'm_alt')
      await access.waitFor()
      assert.equal(await page.locator('.toaster.error').count(), 0)
      await snap('mentions-ready')
      assert.equal(calls.length, 0)
      assert.equal(await page.evaluate(async () => (await window.jagent.call('runs')).length), 0)
      await click('运行')
      await page.getByText('点名范围核对完成。', { exact: true }).waitFor()
      assert.equal(calls.length, 1)
      const request = JSON.parse(calls[0].messages.at(-1).content)
      assert.equal(request.context.explicitSelection, true)
      assert.deepEqual(
        request.context.employees.map((p) => p.name),
        ['周报助理', '交付复核员'],
      )
      assert.equal(request.request, addressed)
      assert.equal(calls[0].model, 'deepseek-v4-pro')
      console.log(
        'PASS · roster and keyboard choices preserve the draft, access and model. No requests until explicit send. Only the two selected profiles are eligible.',
      )
    } catch (err) {
      await snap('mentions-failed').catch(() => {})
      throw err
    }
  },
  () => '点名范围核对完成。',
)
