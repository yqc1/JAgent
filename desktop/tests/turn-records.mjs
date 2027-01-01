// Reuse both the task text and the provider's tool call ID. Neither identifies a run.
import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'

let number = 0
const goal = '核对本周发布情况'
const followUp = '补查实际发布日期'
const followUpReply = '发布日期为本周四。'
const outputs = ['首轮核对结果，只有合并记录。', '二轮核对结果，已有发布回执。']
const answer = async (body) => {
  const last = body.messages.at(-1)
  const data = last.content.startsWith('{') ? JSON.parse(last.content) : {}
  if (data.request === followUp || last.content === followUp) return followUpReply
  if (data.context) {
    assert.equal(data.request, goal)
    assert.equal(data.context.employees.length, 1)
    number++
    return {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'same_id',
          type: 'function',
          function: {
            name: 'delegate_tasks',
            arguments: JSON.stringify({ tasks: [{ employee: 1, task: goal }] }),
          },
        },
      ],
    }
  }
  if (data.kind === 'jagent.team.v1') return '主 Agent 已确认。' + outputs[number - 1]
  assert(last.content.startsWith('Complete your part'))
  return outputs[number - 1]
}

async function prepare(ui) {
  await ui.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
  )
  await ui.resize(1280, 820)
  await ui.page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
}
async function openCard(card) {
  const details = card.locator('details.crew-history')
  await details.waitFor()
  if (!(await details.evaluate((el) => el.open))) await details.locator('summary').click()
  await card.locator('.crew-receipt').waitFor()
}

await personalWindow(async (first) => {
  let ui = first
  try {
    await prepare(ui)
    const { page, field, click, calls } = ui
    await click('创建第一位员工')
    await click('创建员工')
    await field('员工名称').fill('交付复核员')
    await field('日常职责').fill('核对交付内容和依据')
    await click('确认创建员工')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await click('新会话')
    const cards = page.locator('.auto-progress[data-live=false]')
    for (let i = 0; i < 2; i++) {
      if (i === 1) {
        const previous = await page.evaluate(async () => {
          const [previous] = await window.jagent.call('runs')
          return window.jagent.call('session', { id: previous.session })
        })
        // Simulate a failed read, then an old replica. Only the third read
        // gets the current snapshot. The Java execution still happens once.
        await ui.app.evaluate((_electron, stale) => {
          const original = globalThis.fetch
          let reads = 0
          globalThis.fetch = (url, options) => {
            if (String(url).endsWith('/sessions/' + stale.id) && options?.method === 'GET') {
              reads++
              if (reads === 1)
                return Promise.resolve(Response.json({ error: 'simulated read failure' }, { status: 500 }))
              if (reads === 2) return Promise.resolve(Response.json(stale))
              globalThis.fetch = original
            }
            return original(url, options)
          }
        }, previous)
      }
      await field('会话输入').fill(goal)
      await click('运行')
      if (i === 1) {
        const keep = page.locator('.chat-step .jagent-prose.result-copy').filter({ hasText: outputs[1] })
        await page.getByText(/本轮已完成。暂时无法读取会话/).waitFor()
        await keep.waitFor()
        await field('会话输入').fill('下一轮要核对哪些证据？')
        assert(await ui.button('运行').isDisabled())
        assert(await ui.button('分支').isDisabled())
        await field('会话输入').press('Control+Enter')
        await ui.snap('records-interrupted')
        assert(
          await keep.evaluate((el) => {
            const target = el.getBoundingClientRect(),
              reader = el.closest('.chat-reader').getBoundingClientRect()
            return target.top >= reader.top && target.bottom <= reader.bottom
          }),
          'the retained answer should be visible during read recovery',
        )
        await click('重新读取会话')
        await page.getByText(/会话尚未更新/).waitFor()
        await keep.waitFor()
        assert.equal(calls.length, 6)
        await click('重新读取会话')
        await ui.button('重新读取会话').waitFor({ state: 'hidden' })
        await keep.waitFor({ state: 'hidden' })
        assert.equal(await field('会话输入').inputValue(), '下一轮要核对哪些证据？')
        await field('会话输入').fill('')
        console.log(
          'PASS · failed and stale reads keep the completed result and next draft. Refreshing only reads the session.',
        )
      }
      await page.locator('.agent-chat .result-copy').filter({ hasText: outputs[i] }).last().waitFor()
      await openCard(cards.nth(i))
      await cards.nth(i).getByRole('button', { name: '本轮工作记录' }).waitFor()
    }
    assert.equal(calls.length, 6)
    const runs = await page.evaluate(() => window.jagent.call('runs'))
    assert.equal(runs.length, 2)
    const saved = await page.evaluate((id) => window.jagent.call('session', { id }), runs[0].session)
    assert.deepEqual(
      saved.receipts.map((r) => r.runId),
      runs.map((r) => r.id).reverse(),
    )
    assert(!JSON.stringify(calls).includes(saved.receipts[0].runId))
    assert.equal(saved.receipts[0].messageCount, 4)
    assert.equal(saved.receipts[1].firstMessage, 4)
    assert.equal(await cards.count(), 2)
    const dialog = page.getByRole('dialog')
    for (const i of [1, 0]) {
      const card = cards.nth(i)
      await openCard(card)
      const receipt = card.locator('.crew-receipt')
      assert.match(await receipt.innerText(), /模型 3 次/)
      await receipt.scrollIntoViewIfNeeded()
      if (i === 0) await ui.snap('records-first')
      await card.getByRole('button', { name: '本轮工作记录' }).click()
      await dialog
        .getByText('主 Agent 已确认。' + outputs[i], { exact: true })
        .first()
        .waitFor()
      assert(!(await dialog.innerText()).includes(outputs[1 - i]))
      if (i === 0) await ui.snap('records-detail')
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    }
    await click('最近工作记录')
    await dialog
      .getByText('主 Agent 已确认。' + outputs[1], { exact: true })
      .first()
      .waitFor()
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await click('分支')
    await page.getByText('已创建会话分支').waitFor()
    await openCard(cards.first())
    await cards
      .first()
      .getByText(/没有关联的运行记录/)
      .waitFor()
    assert.equal(await cards.getByRole('button', { name: '本轮工作记录' }).count(), 0)
    assert.equal(calls.length, 6)
    console.log(
      'PASS · identical prompts and repeated call IDs open the correct reports. Forking does not inherit links or dispatch anything.',
    )
    ui = await first.reopen()
    await prepare(ui)
    await ui.page.locator('aside .thread').filter({ hasText: goal, hasNotText: '分支' }).first().click()
    const restored = ui.page.locator('.auto-progress').first()
    await openCard(restored)
    await restored.getByText('仅保留摘要和交付报告').waitFor()
    await ui.page
      .locator('.agent-chat')
      .filter({ hasText: outputs[0] })
      .getByText('主 Agent', { exact: true })
      .waitFor()
    await ui.resize(860, 600)
    await ui.page.locator('.ja').evaluate((el) => (el.dataset.mode = 'dark'))
    await restored.locator('.crew-receipt').scrollIntoViewIfNeeded()
    await ui.snap('records-reopened')
    assert(await restored.locator('.crew-receipt').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    assert.match(await restored.innerText(), /模型 3 次/)
    assert.equal(await restored.getByRole('button', { name: '本轮工作记录' }).count(), 0)
    assert.deepEqual(await ui.page.evaluate(() => window.jagent.call('runs')), [])
    await restored.getByRole('button', { name: '查看交付' }).click()
    await restored.getByText(outputs[0], { exact: true }).first().waitFor()
    assert.equal(calls.length, 6)
    console.log(
      'PASS · reopening preserves the original receipt and report without live history, further model calls or reruns.',
    )
    // Leave during a failed read. The saved receipt must settle the pending
    // bubble on return even if the short-lived run detail has since expired.
    await prepare(ui)
    await ui.app.evaluate((_electron, session) => {
      const original = globalThis.fetch
      globalThis.fetch = (url, options) => {
        if (String(url).endsWith('/sessions/' + session) && options?.method === 'GET') {
          globalThis.fetch = original
          return Promise.resolve(Response.json({ error: 'unavailable' }, { status: 500 }))
        }
        return original(url, options)
      }
    }, saved.id)
    await ui.field('会话输入').fill(followUp)
    await ui.click('运行')
    await ui.page.getByText(/本轮已完成。暂时无法读取会话/).waitFor()
    await ui.field('会话输入').fill('保持这条草稿')
    const [expired] = await ui.page.evaluate(() => window.jagent.call('runs'))
    await ui.click('新会话')
    await ui.app.evaluate((_electron, run) => {
      const original = globalThis.fetch
      globalThis.fetch = (url, options) => {
        const path = new URL(url).pathname
        if (path.endsWith('/runs') && options?.method === 'GET') return Promise.resolve(Response.json([]))
        if (path.includes('/runs/' + run))
          return Promise.resolve(Response.json({ error: 'expired' }, { status: 404 }))
        return original(url, options)
      }
    }, expired.id)
    await ui.page.locator('aside .thread').filter({ hasText: goal, hasNotText: '分支' }).first().click()
    await ui.page.locator('.agent-chat .result-copy').filter({ hasText: followUpReply }).waitFor()
    await ui.snap('records-returned')
    assert.equal(await ui.page.locator('.user-bubble').filter({ hasText: followUp }).count(), 1)
    assert.equal(await ui.page.locator('.chat-step').count(), 0)
    assert.equal(await ui.field('会话输入').inputValue(), '保持这条草稿')
    assert.equal(calls.length, 7)
    console.log(
      'PASS · returning after run expiry clears only the matching pending request and retains the draft.',
    )
  } catch (err) {
    await ui.snap('records-failed').catch(() => {})
    throw err
  }
}, answer)
