import { strict as assert } from 'node:assert'
import { randomUUID } from 'node:crypto'
import { personalWindow } from './personal-window.mjs'

// Real desktop host, turn context and request_web_task. Only the provider is scripted.
const website = {
  id: randomUUID(),
  name: '订单专员',
  mode: 'read',
  duty: '核对未发货订单',
  automatic: true,
  mapping: [],
  source: {
    start: 'https://private.example.com/',
    fingerprint: 'f'.repeat(64),
    fields: [{ label: '内部列名', type: 'column' }],
  },
}
const manual = { ...website, name: '本机专用', automatic: false, id: randomUUID() }
const task = '看看还有哪些货没有送出去'
const errors = []
const respond = (body) => {
  try {
    const last = body.messages.at(-1)
    const sent = JSON.stringify(body)
    for (const field of [
      website.id,
      'private.example.com',
      '内部列名',
      '本机专用',
      website.source.fingerprint,
    ])
      assert(!sent.includes(field))
    if (last.role === 'tool') {
      const response = JSON.parse(last.content)
      assert.equal(response.kind, 'jagent.web.v1')
      assert.equal(response.status, 'waiting_user')
      return '请在本机核对业务系统。'
    }
    if (last.content === '普通问答')
      return JSON.stringify({ kind: 'jagent.web.v1', ...website, status: 'waiting_user', source: undefined })
    const packet = JSON.parse(last.content)
    assert.equal(packet.request, task)
    assert.deepEqual(packet.context.webEmployees, [
      { employee: 1, name: website.name, duty: website.duty, mode: website.mode },
    ])
    assert(!sent.includes(website.id))
    assert(!body.tools.some((tool) => tool.function.name === 'delegate_tasks'))
    return {
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: 'web', type: 'function', function: { name: 'request_web_task', arguments: '{"employee":1}' } },
      ],
    }
  } catch (e) {
    errors.push(e.message)
    return '检查失败'
  }
}
await personalWindow(async (initial) => {
  const ns = await initial.page.evaluate(async () => {
    const info = await window.jagent.call('runtime')
    return info.rosterNamespace ?? info.namespace
  })
  const store = 'web-employees:' + ns
  await initial.page.evaluate(
    ([k, rows]) => localStorage.setItem(k, JSON.stringify(rows)),
    [store, [website, manual]],
  )
  const { app, page, field, button, click, calls, snap } = await initial.reopen()
  await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
  await field('会话输入').fill(task)
  await click('运行')
  await button('在本机继续').waitFor()
  assert.equal(calls.length, 2)
  assert.equal(app.windows().length, 1)
  await snap('web-handoff')
  await click('在本机继续')
  await button('打开来源系统').waitFor()
  assert.equal(app.windows().length, 1)
  assert(await button('读取授权列').isDisabled())
  await click('停止本次')
  await click('新会话')
  await click('自动协作')
  await field('会话输入').fill('普通问答')
  await click('运行')
  await page.locator('.agent-chat .result-copy').last().waitFor()
  assert.equal(await button('在本机继续').count(), 0)
  assert.equal(calls.length, 3)
  await click('新会话')
  await field('会话输入').fill('请 @未知 @订单专员 核对客户编号 内部1234 的订单状态')
  await page.locator('aside .draft-thread').filter({ hasText: '本机草稿' }).first().waitFor()
  assert(!(await page.locator('aside.rail').innerText()).includes('内部1234'))
  await field('会话输入').fill('请 @订单专员 核对客户编号 内部1234 的订单状态')
  await button('启用自动协作').waitFor()
  await page.locator('aside .draft-thread').filter({ hasText: '本机草稿' }).first().waitFor()
  assert(!(await page.locator('aside.rail').innerText()).includes('内部1234'))
  await click('我的员工')
  const row = page.locator('.web-member').filter({ hasText: website.name })
  await row.locator('summary').click()
  await row.getByRole('button', { name: '移除员工', exact: true }).click()
  await row.getByRole('button', { name: '确认移除', exact: true }).click()
  await row.waitFor({ state: 'detached' })
  await page.locator('aside .draft-thread').filter({ hasText: '本机草稿' }).first().click()
  await field('会话输入').fill('核对客户编号 内部1234 的订单状态')
  await field('会话输入').press('Control+Enter')
  await button('改为发给会话模型').waitFor()
  assert.equal(calls.length, 3)
  await page
    .locator('aside .thread')
    .filter({ hasText: task.slice(0, 7) })
    .first()
    .click()
  await button('在本机继续').waitFor()
  assert(await button('在本机继续').isDisabled())
  assert.equal(calls.length, 3)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · web handoff preserves local website state, never opens a page automatically and expires on removal',
  )
}, respond)
