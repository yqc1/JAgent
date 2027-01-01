import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'

const gate = Promise.withResolvers()
const another = Promise.withResolvers()
const soloTurn = Promise.withResolvers()
const entered = Promise.withResolvers()
const parallel = Promise.withResolvers()
let pair = 0
async function answer(body) {
  const last = body.messages.at(-1)
  if (last.content === '单独处理后接手') await soloTurn.promise
  const data = last.content.startsWith('{') ? JSON.parse(last.content) : {}
  if (data.context) {
    assert(body.tools.some((t) => t.function.name === 'delegate_tasks'))
    assert(!JSON.stringify(data.context).includes('仅限主会话'))
    if (data.request === '周报是什么' || data.request.includes('请勿派发')) return '主 Agent 直接答复'
    const tasks = data.request.includes('两人核对')
      ? [
          { employee: 1, task: '两人核对进展' },
          { employee: 2, task: '两人核对费用' },
        ]
      : [{ employee: 1, task: data.request }]
    return {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'dept',
          type: 'function',
          function: { name: 'delegate_tasks', arguments: JSON.stringify({ tasks }) },
        },
      ],
    }
  }
  if (data.kind === 'jagent.team.v1') {
    assert.equal(last.role, 'tool')
    const result = data
    assert.equal(result.kind, 'jagent.team.v1')
    return '复核完成 · ' + result.tasks.map((t) => t.title + ' ' + t.text).join(' / ')
  }
  if (!last.content.startsWith('Complete your part')) return '本次由主 Agent 独立处理'
  assert.equal(body.messages.filter((m) => m.role !== 'system').length, 1)
  assert(body.tools.some((t) => t.function.name === 'read_file'))
  assert(!body.tools.some((t) => ['create_employee', 'list_employees'].includes(t.function.name)))
  assert(!last.content.includes('仅限主会话'))
  if (last.content.includes('保留下一条')) await another.promise
  if (last.content.includes('需要接手')) {
    entered.resolve()
    await gate.promise
  }
  if (last.content.includes('两人核对')) {
    if (++pair === 2) parallel.resolve()
    await parallel.promise
  }
  return last.content.includes('财务风险') ? '标明风险' : '整理完成'
}
async function run(ui, picture = async () => {}) {
  const { field, page, click, calls, button } = ui
  const chat = field('会话输入')
  const dialog = page.getByRole('dialog')
  const send = async (value) => {
    await chat.fill(value)
    await click('运行')
  }
  const wait = async (phrase) =>
    page.locator('.agent-chat .result-copy').filter({ hasText: phrase }).last().waitFor()
  await send('帮我建个周报助理，登录账号为示例，密码为假数据')
  await page.locator('.web-routing[role="alert"]').waitFor()
  assert.equal(await button('改为发给会话模型').count(), 0)
  assert.equal(calls.length, 0)
  await chat.fill('')
  await chat.fill('查看 https://crm.example.invalid,账号:DEMO,密码:FAKE')
  await chat.press('Control+Enter')
  await page.locator('.web-routing[role="alert"]').waitFor()
  assert.equal(await button('改为发给会话模型').count(), 0)
  assert.equal(calls.length, 0)
  await chat.fill('')
  await send('仅限主会话')
  await wait('本次由主 Agent 独立处理')
  assert.equal(calls.length, 1)
  assert(calls[0].tools.some((t) => t.function.name === 'create_employee'))
  assert(!calls[0].tools.some((t) => t.function.name === 'delegate_tasks'))
  await chat.fill('我每周五都要整理工作进展和风险。')
  assert.equal(await button('查看建议').count(), 0)
  await chat.fill('')
  await click('我的员工')
  assert.equal(await page.locator('.web-member').count(), 0)
  await click('创建员工')
  await field('员工名称').fill('周报助理')
  await field('日常职责').fill('核对本周工作和未决问题')
  await picture('idea')
  await click('确认创建员工')
  await dialog.waitFor({ state: 'hidden' })
  await click('新会话')
  assert.equal(await chat.inputValue(), '')
  assert.equal(calls.length, 1)
  await chat.fill('整理一下这周的进展，周一交付列表，接口还在联调。')
  assert.equal(await page.locator('.staff-routing').count(), 0)
  await picture('route')
  await click('运行')
  await wait('周报助理 整理完成')
  assert.equal(calls.length, 4)
  assert.equal(JSON.parse(calls[3].messages.at(-1).content).kind, 'jagent.team.v1')
  assert.equal(await page.locator('.auto-progress').count(), 1)
  await click('我的员工')
  await click('创建员工')
  await field('员工名称').fill('财务助理')
  await field('日常职责').fill('只核对财务风险，不作批准。')
  await click('确认创建员工')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.text-employee').count(), 2)
  await picture('directory')
  await click('新会话')
  await chat.fill('两人核对周报和预算，列出需要确认的事项。')
  assert.equal(await page.locator('.staff-routing').count(), 0)
  await picture('route-both')
  await click('运行')
  await wait(/周报助理 整理完成.*财务助理 标明风险/)
  const batch = calls.slice(5, 7)
  assert.equal(pair, 2)
  assert.equal(calls.length, 8)
  assert.equal(batch.filter((b) => b.messages.at(-1).content.includes('只核对财务风险')).length, 1)
  assert.equal(batch.filter((b) => b.messages.at(-1).content.includes('核对本周工作')).length, 1)
  await page.locator('.auto-progress details[open]').last().waitFor()
  await picture('reports')
  await chat.fill('请只派给 @财务助理 整理周报')
  const recipient = page.getByText('本次仅可指派', { exact: false })
  await recipient.waitFor()
  assert.match(await recipient.innerText(), /财务助理/)
  assert.doesNotMatch(await recipient.innerText(), /周报助理/)
  await chat.fill('整理周报，请勿派发')
  assert.equal(await page.locator('.web-solo').count(), 0)
  assert.equal(await page.locator('.staff-routing').count(), 0)
  await chat.fill('整理周报')
  await click('自动协作')
  await click('我的员工')
  await page.locator('aside .thread').filter({ hasText: '两人核对' }).first().click()
  assert.equal(await chat.inputValue(), '整理周报')
  assert.equal(await button('自动协作').getAttribute('aria-pressed'), 'false')
  await click('运行')
  await wait('本次由主 Agent 独立处理')
  assert.equal(calls.length, 9)
  assert(calls.at(-1).tools.some((t) => t.function.name === 'create_employee'))
  assert(!calls.at(-1).tools.some((t) => t.function.name === 'delegate_tasks'))
  await click('新会话')
  await click('自动协作')
  await chat.fill('整理周报，需要接手')
  await click('运行')
  const timer = setTimeout(() => entered.reject(Error('Employee did not start')), 15000)
  try {
    await entered.promise
    await button('接手').waitFor()
    await picture('live')
    await chat.press('Control+n')
    assert.equal(await chat.inputValue(), '')
    await page.locator('aside .thread').filter({ hasText: '需要接手' }).click()
    await click('接手')
    await page.waitForFunction(() =>
      document.querySelector('[aria-label="会话输入"]').value.includes('需要接手'),
    )
  } finally {
    clearTimeout(timer)
    gate.resolve()
  }
  assert.equal(await button('自动协作').getAttribute('aria-pressed'), 'false')
  assert.equal(calls.length, 11)
  await click('我的员工')
  await page.locator('aside .thread').filter({ hasText: '需要接手' }).click()
  assert.equal(await button('自动协作').getAttribute('aria-pressed'), 'false')
  assert.equal(await chat.inputValue(), '整理周报，需要接手')
  await page.waitForFunction(() => !!document.querySelector('button[aria-label="运行"]:enabled'))
  await chat.press('Control+Enter')
  await wait('本次由主 Agent 独立处理')
  assert.equal(calls.length, 12)
  assert.equal(calls.at(-1).messages.at(-1).content, '整理周报，需要接手')
  await click('新会话')
  await click('自动协作')
  await chat.fill('请 @周报助理 复查')
  await click('启用自动协作')
  await page.getByText('本次仅可指派', { exact: false }).waitFor()
  await send('整理周报，保留下一条')
  try {
    await button('接手').waitFor()
    const deadline = Date.now() + 12000
    while (calls.length < 14 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 40))
    assert.equal(calls.length, 14)
    await click('本轮办公室')
    await page.locator('.chat-office .office-pin[data-state="running"]').waitFor()
    await chat.fill('下一条草稿不会丢')
    await click('接手')
    await button('接手').waitFor({ state: 'hidden' })
    assert.equal(await chat.inputValue(), '下一条草稿不会丢')
    await chat.fill('')
    await click('重新编辑问题')
    assert.equal(await chat.inputValue(), '整理周报，保留下一条')
    assert.equal(await button('自动协作').getAttribute('aria-pressed'), 'false')
    assert.equal(await page.locator('.staff-routing').count(), 0)
  } finally {
    another.resolve()
  }
  await chat.fill('')
  await click('我的员工')
  const item = page.locator('.text-employee').filter({ hasText: '财务助理' })
  await item.locator('summary').click()
  await click('停用')
  await item.getByText(/已停用/).waitFor()
  await item.getByRole('button', { name: '编辑职责' }).click()
  await field('日常职责').fill('检查预算和成本依据')
  await click('保存修改')
  await item.getByText('检查预算和成本依据').waitFor()
  await click('新会话')
  await chat.fill('整理预算')
  assert.equal(await page.locator('.staff-routing').count(), 0)
  await chat.fill('')
  await click('我的员工')
  await page.locator('.text-employee').filter({ hasText: '财务助理' }).locator('summary').click()
  await click('移除员工')
  await click('确认移除')
  await item.waitFor({ state: 'detached' })
  assert.equal(await page.locator('.text-employee').count(), 1)
  await click('新会话')
  if ((await button('自动协作').getAttribute('aria-pressed')) === 'true') await click('自动协作')
  await send('单独处理后接手')
  await button('接手编辑').waitFor()
  const until = Date.now() + 12000
  while (calls.length < 15 && Date.now() < until) await new Promise((r) => setTimeout(r, 40))
  assert.equal(calls.length, 15)
  await click('接手编辑')
  await page.waitForFunction(
    () => document.querySelector('[aria-label="会话输入"]').value === '单独处理后接手',
  )
  soloTurn.resolve()
  assert.equal(await button('自动协作').getAttribute('aria-pressed'), 'false')
  await click('自动协作')
  assert.equal(await button('自动协作').getAttribute('aria-pressed'), 'true')
  assert.equal(await chat.inputValue(), '单独处理后接手')
  const opened = await ui.reopen()
  await opened.click('我的员工')
  assert.equal(await opened.page.locator('.text-employee').count(), 1)
  assert.equal(calls.length, 15)
  console.log(
    'PASS · voluntary hiring, confirmed actor names, automatic delegation, single and concurrent employees, no leaked history, solo override, takeover, edit, disable and restart',
  )
}
try {
  await personalWindow(async (ui) => {
    try {
      await run(ui, ui.snap)
    } catch (e) {
      await ui.snap('employee-fail').catch(() => {})
      console.error('Calls', ui.calls.length)
      throw e
    }
  }, answer)
} finally {
  gate.resolve()
  another.resolve()
  parallel.resolve()
  soloTurn.resolve()
}
