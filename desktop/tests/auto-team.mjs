// Run the real Java scheduler with a deterministic loopback provider. No live account.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { setTimeout as delay } from 'node:timers/promises'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { accessWindow } from './access-window.mjs'
import { fixtureApp } from './fixture-app.mjs'

const root = temporaryDirectory('autoteam')
const tasks = [
  { title: '成本分析师', task: '比较 30 人年付与月付的支出', after: [] },
  { title: '风险专员', task: '分析团队人数变动时的灵活性', after: [] },
  { title: '交付复核员', task: '复核两份结论是否一致', after: [1, 2] },
]
const goal =
  '比较两种订阅方案。团队有 30 人，月付每人 100 元，年付每人 960 元。请核算总成本，评估人数变动的风险，再交叉核对并给出建议。'
const replies = [
  '月付全年 36,000 元，年付全年 28,800 元，相差 7,200 元。',
  '按月付费便于减少席位，需核对年付退款条款。',
  '平均使用 24 个席位时，月付和 30 个全年席位的年付成本相同。',
]
const final =
  '**建议先确认未来一年的平均席位数。**\n\n如果平均超过 24 人，选择年付。按 30 人计算，全年可节省 7,200 元。若人数波动较大，先确认退款条款再决定。'
const calls = []
const errors = []

// The office is another view of this turn. Switching views must not start a
// run, move the work onto a board or replay the provider requests.
async function checkOffice({ page, resize, snap }, live, restore = false) {
  const snapshot = () =>
    page.evaluate(async () => ({
      runs: (await window.jagent.call('runs')).map(({ id, status }) => [id, status]),
      boards: (await window.jagent.call('boards')).boards,
    }))
  const count = calls.length
  const before = await snapshot()
  assert.ok(before.boards.some((b) => b.id === (live ? 'welcome' : 'unrelated')))
  const card = page.locator('.auto-progress')
  const toggle = card.getByRole('button', { name: '本轮办公室', exact: true })
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
  await toggle.click()
  const stage = card.locator('.chat-office .office-stage[data-renderer]')
  await stage.waitFor()
  if (restore) {
    const lost = await stage.locator('canvas').evaluate((el) => {
      const ext = el.getContext('webgl2')?.getExtension('WEBGL_lose_context')
      ext?.loseContext()
      return !!ext
    })
    if (lost || (await stage.getAttribute('data-renderer')) === 'still') {
      await card.locator('.office-stage[data-renderer="still"] img').waitFor()
      assert.equal(await card.getByRole('button', { name: '复位视角' }).count(), 0)
      console.log('PASS · restored office retains accessible employee reports after WebGL fallback')
    }
  }
  assert.equal(await toggle.getAttribute('aria-pressed'), 'true')
  assert.equal(await card.locator('.crew-node:visible').count(), 0)
  assert.deepEqual(
    await stage
      .locator('.office-pin')
      .evaluateAll((pins) => pins.map(({ dataset }) => [dataset.task, dataset.state]).sort()),
    [
      ['t1', live ? 'running' : 'done'],
      ['t2', live ? 'running' : 'done'],
      ['t3', live ? 'waiting' : 'done'],
    ],
  )
  if (live) {
    await snap('auto-office-live')
    await resize(860, 600)
    assert(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await snap('auto-office-small')
  }
  await stage.locator('.office-pin[data-task="t3"]').click()
  const detail = card.locator('.crew-detail')
  await detail.getByText(live ? '等待 成本分析师、风险专员 的交付' : replies[2], { exact: true }).waitFor()
  if (live) {
    await page.waitForFunction(() => {
      const reader = document.querySelector('.chat-reader').getBoundingClientRect()
      const mission = document.querySelector('.mission').getBoundingClientRect()
      return mission.bottom <= reader.bottom + 1 && mission.top >= reader.top - 1
    })
    await snap('auto-office-waiting')
  } else {
    await snap(restore ? 'auto-office-restored' : 'auto-office-results')
    const tab = card.locator('.crew-tabs').getByRole('button', { name: '交付复核员' })
    for (const [i, name] of ['成本分析师', '风险专员'].entries()) {
      const upstream = detail.getByRole('button', { name: '查看上游分工 ' + name })
      await upstream.focus()
      await page.keyboard.press('Enter')
      await detail.getByText(replies[i], { exact: true }).waitFor()
      assert.equal(await page.evaluate(() => document.activeElement?.textContent), name)
      await tab.click()
      await detail.getByText(replies[2], { exact: true }).waitFor()
    }
  }
  await card.getByRole('button', { name: '收起详情' }).click()
  await toggle.click()
  await card.locator('.crew-worker').nth(2).waitFor()
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false')
  assert.equal(await card.locator('.chat-office:visible').count(), 0)
  assert.deepEqual(await snapshot(), before)
  assert.equal(calls.length, count)
}

const release = Promise.withResolvers()
const synthesis = Promise.withResolvers()
let slow = 0
const server = createServer(async (req, res) => {
  let raw = ''
  for await (const bytes of req) raw += bytes
  const body = JSON.parse(raw)
  calls.push(body)
  const latest = body.messages.at(-1)
  const answer = (content) => ({ role: 'assistant', content })
  let message
  try {
    assert.equal(req.url, '/v1/chat/completions')
    assert(!req.headers.authorization)
    const names = body.tools?.map((t) => t.function.name) ?? []
    const packet = latest.content.startsWith('{') ? JSON.parse(latest.content) : {}
    if (latest.content === '早上好') {
      assert(
        names.includes('create_employee') && names.includes('read_file') && !names.includes('delegate_tasks'),
      )
      message = answer('早上好！')
    } else if (latest.content === '独立回答') {
      assert(
        names.includes('create_employee') && names.includes('read_file') && !names.includes('delegate_tasks'),
      )
      message = answer('独立处理完成')
    } else if (packet.context?.employees) {
      assert(names.includes('delegate_tasks') && names.includes('read_file'))
      assert.equal(packet.request, goal)
      assert.equal(packet.context.explicitSelection, false)
      assert.deepEqual(
        packet.context.employees.map((e) => e.name),
        tasks.map((t) => t.title),
      )
      message = {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            id: 'team_call',
            type: 'function',
            function: {
              name: 'delegate_tasks',
              arguments: JSON.stringify({
                tasks: tasks.map(({ task, after }, i) => ({ employee: i + 1, task, after })),
              }),
            },
          },
        ],
      }
    } else if (latest.role === 'tool') {
      assert.equal(packet.kind, 'jagent.team.v1')
      const reports = packet
      assert.deepEqual(
        reports.tasks.map((t) => t.text),
        replies,
      )
      await synthesis.promise
      message = answer(final)
    } else {
      assert(
        names.includes('read_file') && names.includes('write_file') && !names.includes('create_employee'),
      )
      assert.equal(body.messages.filter((m) => m.role !== 'system').length, 1)
      const i = tasks.findIndex((t) => latest.content.includes(t.task))
      assert(i >= 0)
      if (i < 2) {
        slow++
        await release.promise
      } else {
        assert(latest.content.includes(replies[0]) && latest.content.includes(replies[1]))
      }
      message = answer(replies[i])
    }
  } catch (e) {
    errors.push(e.message)
    message = answer('fixture failure')
  }
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(
    JSON.stringify({
      choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }],
      usage: { prompt_tokens: 9, completion_tokens: 4 },
    }),
  )
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const common = {
  provider: 'compatible',
  endpoint: 'http://127.0.0.1:' + server.address().port + '/v1/chat/completions',
  auth: 'none',
  stream: false,
}
const entries = [
  { ...common, id: 'm_base', model: 'standard', name: '默认模型' },
  { ...common, id: 'm_alt', model: 'analysis', name: '方案分析' },
]
writeFileSync(
  join(root.path, 'models.json'),
  JSON.stringify({
    // Legacy flags must not reinstate retired roles or fixtures.
    book: { entries, customerExample: true, bindings: {}, defaultId: 'm_base', revision: 1, autoStart: true },
    secrets: {},
  }),
)
let ui
try {
  ui = await accessWindow(root.path, fixtureApp)
  const { page, button, field, click, app, resize, snap } = ui
  await field('会话输入').waitFor()
  assert(!(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())))
  await resize(1334, 852)
  await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
  const automation = button('自动协作')
  const chat = field('会话输入')
  const runs = () => page.evaluate(() => window.jagent.call('runs'))
  assert.equal(await automation.getAttribute('aria-pressed'), 'true')
  assert.equal(await button('指派 Agent').count(), 0)
  assert.equal(await button('一句话组队').count(), 0)
  assert.equal(await button('手动分工').count(), 0)
  await chat.fill('早上好')
  await chat.press('Control+Enter')
  await page.locator('.agent-chat').getByText('早上好！', { exact: true }).waitFor()
  assert.equal(calls.length, 1)
  assert.equal(await page.locator('.auto-progress').count(), 0)
  // Even old profiles have no built-in employees.
  await click('我的员工')
  for (const { title, task } of tasks) {
    await click('创建员工')
    await field('员工名称').fill(title)
    await field('日常职责').fill(task)
    await click('确认创建员工')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
  }
  assert.equal(calls.length, 1)
  await click('新会话')
  await field('会话模型').selectOption('m_alt')
  await chat.fill(goal)
  await click('运行')
  const card = page.locator('.auto-progress')
  await card.locator('.crew-node[data-state="running"]').nth(1).waitFor()
  const deadline = Date.now() + 5000
  while (slow < 2 && Date.now() < deadline) await delay(20)
  assert.equal(slow, 2)
  assert.equal(await card.locator('.crew-node[data-state="waiting"]').count(), 1)
  assert.equal(await page.locator('.result-copy').filter({ hasText: '"employee"' }).count(), 0)
  assert.equal(await page.getByRole('dialog').count(), 0)
  assert(await automation.isDisabled())
  assert.deepEqual(
    await card.locator('.crew-worker').evaluateAll((nodes) => nodes.map((n) => n.dataset.route)),
    ['send', 'send', 'still'],
  )
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await page.locator('.auto-progress[data-motion="on"]:not([data-suspended]) canvas').waitFor()
  const canvasChanges = () =>
    card.locator('canvas').evaluate(async (el) => {
      // Hidden desktop windows can throttle their frame clock independently
      // of timers. Compare rendered frames after the resize observer ran.
      const tick = () => new Promise((resolve) => requestAnimationFrame(resolve))
      await tick()
      const start = await tick()
      const before = el.toDataURL()
      let time = start
      do {
        time = await tick()
        if (before !== el.toDataURL()) return true
      } while (time - start < 120)
      return false
    })
  assert.equal(await canvasChanges(), true)
  await snap('auto-live')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.locator('.auto-progress[data-motion="off"]').waitFor()
  assert.equal(await canvasChanges(), false)
  await click('开启协作动效')
  await page.waitForFunction(() =>
    document
      .querySelector('.crew .agent-body')
      ?.getAnimations()
      .some((a) => a.playState === 'running'),
  )
  assert.equal(await canvasChanges(), true)
  await click('暂停协作动效')
  await page.locator('.auto-progress[data-motion="off"]').waitFor()
  assert.equal(await canvasChanges(), false)
  assert.equal(calls.length, 4)
  await click('开启协作动效')
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await click('展开员工动态分栏')
  await page.locator('.crew-panel').waitFor()
  assert.equal(await page.locator('.crew-list li').count(), 3)
  await snap('auto-side')
  const focused = (label) =>
    page.waitForFunction((text) => document.activeElement?.getAttribute('aria-label') === text, label)
  await focused('关闭员工动态分栏')
  await page.keyboard.press('Enter')
  await focused('展开员工动态分栏')
  await page.keyboard.press('Enter')
  await focused('关闭员工动态分栏')
  await page.keyboard.press('Escape')
  await focused('展开员工动态分栏')
  console.log(
    'PASS · directed links, system and explicit motion choices, pause without cancellation, panel keyboard focus',
  )
  await card.locator('.crew-node').first().waitFor()
  await checkOffice(ui, true)
  await page.waitForFunction(() => {
    const progress = document.querySelector('.auto-progress')?.getBoundingClientRect()
    const reader = document.querySelector('.chat-reader')?.getBoundingClientRect()
    return progress && reader && progress.top >= reader.top - 1 && progress.bottom <= reader.bottom + 1
  })
  assert(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await snap('auto-small')
  release.resolve()
  await page
    .locator('.auto-progress[data-phase="collecting"] .crew-worker[data-route="return"]')
    .nth(2)
    .waitFor()
  const office = card.getByRole('button', { name: '本轮办公室' })
  await office.click()
  const stage = card.locator('.office-stage[data-renderer]')
  await stage.waitFor()
  const capable = (await stage.getAttribute('data-renderer')) === '3d'
  if (capable) await click('切换到夜晚')
  await stage.locator('[data-task="t3"]').click()
  synthesis.resolve()
  await page.locator('.agent-chat').getByText('建议先确认未来一年的平均席位数。', { exact: true }).waitFor()
  assert.deepEqual(errors, [])
  assert.equal(calls.length, 6)
  assert(calls.slice(1).every((c) => c.model === 'analysis'))
  const latest = (await runs())[0]
  assert.equal(latest.worker, 'assistant')
  assert.equal(latest.usage.modelCalls, 5)
  assert.equal(latest.usage.toolCalls, 1)
  await resize(1334, 852)
  await card.locator('details[open]').waitFor()
  await stage.locator('[data-task="t3"][aria-pressed="true"]').waitFor()
  await card.locator('.crew-result').getByText(replies[2], { exact: true }).waitFor()
  await card.getByText('员工交付', { exact: true }).waitFor()
  if (capable) await card.getByRole('button', { name: '切换到落日' }).waitFor()
  await snap('auto-office-finished')
  await card.getByRole('button', { name: '收起详情' }).click()
  await office.click()
  console.log('PASS · saved report keeps the selected worker and lighting through synthesis')
  await card.locator('.crew-worker[data-route="delivered"]').nth(2).waitFor()
  await card.locator('.crew-node[data-state="done"]').nth(2).waitFor()
  await card.locator('summary').click()
  await card.locator('.mission').waitFor({ state: 'hidden' })
  await card.locator('summary').click()
  await card.locator('.crew-node[data-state="done"]').nth(2).waitFor()
  assert.equal(await card.locator('.crew-node[data-state="done"]').count(), 3)
  await card.locator('.crew-worker').first().click()
  await card.getByText(replies[0], { exact: true }).waitFor()
  await snap('auto-result')
  await page.evaluate(() =>
    window.jagent.call('create', { id: 'unrelated', title: '独立看板', template: 'blank' }),
  )
  await checkOffice(ui, false)
  await click('暂停协作动效')
  assert.equal(await card.getAttribute('data-motion'), 'off')
  await click('自动协作')
  assert.equal(await automation.getAttribute('aria-pressed'), 'false')
  await chat.fill('独立回答')
  await click('运行')
  await page.locator('.agent-chat').getByText('独立处理完成', { exact: true }).waitFor()
  assert.equal(calls.length, 7)
  assert.equal(await card.count(), 1)
  assert.deepEqual(errors, [])
  assert.equal((await runs()).length, 3)
  await chat.fill('继续核算分月预算')
  await chat.press('Control+n')
  const previous = page.locator('aside .thread').filter({ hasText: '比较两种订阅' }).first()
  await previous.locator('.draft-mark').waitFor()
  await previous.click()
  assert.equal(await chat.inputValue(), '继续核算分月预算')
  await chat.fill('')
  await click('新会话')
  await chat.fill('保留我的草稿')
  await chat.press('Control+n')
  await page.locator('.draft-thread').filter({ hasText: '保留我的草稿' }).waitFor()
  assert.equal(await chat.inputValue(), '')
  assert.equal(await page.getByRole('dialog').count(), 0)
  console.log(
    'PASS · automatic chat, 1-call greeting, real concurrent work, dependent step, model pinning, synthesis and manual opt-out',
  )
  await ui.close()
  ui = await accessWindow(root.path, fixtureApp)
  await ui.field('会话输入').waitFor()
  assert.equal(await ui.button('自动协作').getAttribute('aria-pressed'), 'false')
  await ui.page.locator('aside .thread').filter({ hasText: '比较两种订阅' }).first().click()
  await ui.page.locator('.auto-progress[data-motion="off"]').waitFor()
  assert.equal(await ui.page.locator('.auto-progress canvas').count(), 0)
  await ui.page.locator('.auto-progress summary').click()
  await ui.page.locator('.auto-progress .crew-node[data-state="done"]').nth(2).waitFor()
  assert.equal(await ui.page.locator('.auto-progress .crew-node[data-state="done"]').count(), 3)
  await checkOffice(ui, false, true)
  assert.equal(calls.length, 7)
  console.log('PASS · live, completed and restored chat offices leave runs and boards unchanged')
  console.log('PASS · restored reports without replaying any tasks')
} catch (error) {
  console.error(
    'calls',
    calls.length,
    errors.map((e) => e.slice(0, 180)),
  )
  await ui?.snap('auto-fail').catch(() => {})
  throw error
} finally {
  release.resolve()
  synthesis.resolve()
  await ui?.close()
  server.closeAllConnections()
  server.close()
  root.close()
}
