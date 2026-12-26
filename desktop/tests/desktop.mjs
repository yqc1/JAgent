import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { _electron as electron } from 'playwright-core'
import { desktop, resolveElectron } from '../scripts/paths.mjs'

const temp = temporaryDirectory('e2e')
const data = temp.path
process.once('exit', () => temp.close())
const executablePath = resolveElectron()
const screenshots = join(desktop, 'test-results')
const env = { ...process.env, JAGENT_TEST: '1', JAGENT_DATA_DIR: data }
delete env.JAGENT_CONFIG
delete env.JAGENT_DESKTOP_PORT
delete env.JAGENT_TOKEN
delete env.ELECTRON_RUN_AS_NODE
const errors = []
async function launch(test) {
  const app = await electron.launch({ executablePath, args: [desktop], env, timeout: 30000 })
  const page = await app.firstWindow({ timeout: 20000 })
  page.setDefaultTimeout(11000)
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300))
  })
  const size = async (width, height) => {
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
      [width, height],
    )
    await page.waitForFunction((w) => Math.abs(innerWidth - w) < 6, width)
  }
  const snap = async (name, always = false) => {
    if (!always && !process.env.JAGENT_TEST_SCREENSHOTS) return
    mkdirSync(screenshots, { recursive: true })
    const b64 = await app.evaluate(async ({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents
      const options = { stayHidden: true, stayAwake: true }
      await wc.capturePage(undefined, options)
      wc.invalidate()
      await new Promise((resolve) => setTimeout(resolve, 420))
      return (await wc.capturePage(undefined, options)).resize({ width: 1500 }).toPNG().toString('base64')
    })
    writeFileSync(join(screenshots, name + '.png'), Buffer.from(b64, 'base64'))
  }
  try {
    await page.waitForSelector('.shell', { timeout: 20000 })
    await test(page, size, snap)
  } catch (error) {
    console.error('UI errors', errors)
    console.error('Visible content', (await page.locator('body').innerText()).slice(-1100))
    await snap('error', true).catch(() => {})
    throw error
  } finally {
    await page
      .evaluate(() => {
        window.onbeforeunload = null
      })
      .catch(() => {})
    await app.close()
  }
}

const exact = (name) => ({ name, exact: true })
await launch(async (p, size, snap) => {
  const b = (name, scope = p) => scope.getByRole('button', exact(name))
  const click = (name, scope = p) => b(name, scope).click()
  const field = (name) => p.getByLabel(name, { exact: true })
  const card = (id) => p.locator(`[data-node="${id}"]`)
  const mast = p.locator('.mast')
  const inspector = p.locator('.inspector')
  const message = field('消息内容')
  const enter = async (id) => {
    await card(id).focus()
    await p.keyboard.press('Enter')
  }
  const open = async (name) => click(name, mast)
  const escape = () => p.keyboard.press('Escape')
  const check = async (name) => field(name).check({ force: true })
  const snapshot = () => p.evaluate(async () => (await window.jagent.call('board', { id: 'welcome' })).board)
  const taskStatus = async (id, status) =>
    p.waitForFunction(
      async ([id, status]) => {
        const b = (await window.jagent.call('board', { id: 'welcome' })).board
        return b.tasks.find((t) => t.id === id)?.status === status
      },
      [id, status],
    )
  const narrowFocus = async (label) => {
    await p.getByRole('dialog', exact(label)).waitFor()
    for (const key of ['Shift+Tab', 'Tab', 'Tab', 'Shift+Tab', 'Shift+Tab']) {
      await p.keyboard.press(key)
      assert(
        await p.evaluate(() => !!document.activeElement.closest('[role=dialog]')),
        'Focus escaped ' + label,
      )
    }
  }
  await size(1500, 938)
  assert.equal((await snapshot()).tasks.length, 4)
  assert.deepEqual(
    await p.evaluate(() => [typeof window.process, typeof window.require, typeof window.jagent.token]),
    ['undefined', 'undefined', 'undefined'],
  )
  await snap('workbench')
  await size(1366, 768)
  await click('依赖')
  assert.equal(await p.locator('.threads .cable').count(), 3)
  await click('通信')
  await click('调度')
  await click('以列表查看任务')
  await p.locator('button.ledger-row').first().waitFor()
  await click('显示协作图')
  await size(1070, 710)
  await inspector.waitFor({ state: 'hidden' })
  await enter('T-03')
  await narrowFocus('任务详情')
  await escape()
  await p.waitForFunction(() => document.activeElement?.getAttribute('data-node') === 'T-03')
  await size(908, 702)
  await click('展开侧栏')
  await narrowFocus('工作空间')
  await escape()
  await p.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '展开侧栏')
  await size(1500, 938)
  await p.locator('.rail').waitFor()
  console.log('PASS · runtime isolation, graph views, keyboard focus and window sizes')

  await message.fill('Atlas 草稿')
  await click('添加交付物')
  await field('选择交付物').selectOption('F-3')
  await click('回复 Echo · M-3')
  assert.equal(await message.inputValue(), '')
  assert.equal(await field('收件人').inputValue(), 'T-02')
  assert.equal(await field('选择交付物').count(), 0)
  await message.fill('Echo 引用草稿')
  await field('筛选历史').selectOption('T-01')
  assert.equal(await field('收件人').inputValue(), 'T-02')
  await field('筛选历史').selectOption('all')
  await field('收件人').selectOption('atlas')
  assert.equal(await message.inputValue(), 'Atlas 草稿')
  assert.equal(await field('选择交付物').inputValue(), 'F-3')
  await click('回复 Echo · M-3')
  assert.equal(await message.inputValue(), 'Echo 引用草稿')
  await click('发送消息')
  await p.locator('.feedRow').filter({ hasText: 'Echo 引用草稿' }).waitFor()
  const post = (await snapshot()).messages.at(-1)
  assert.equal(post.from.id, 'me')
  assert.equal(post.file, null)
  assert.equal(post.quote, 'M-3')
  assert.equal(post.to, 'T-02')
  console.log('PASS · per-recipient draft, reply, attachment and history filters')

  await open('指派 Agent')
  await p.locator('.role-tile').first().waitFor()
  await snap('assignment')
  await click('提示词')
  await field('本次提示词').fill('Iris 复核 {{warehouse}}')
  await click('工具与技能')
  await check('生成草稿')
  await check('撰写摘要')
  await field('数据计算').uncheck({ force: true })
  await click('补齐所需工具')
  assert(await field('数据计算').isChecked())
  await check('创建补货申请')
  await check('确认敏感能力')
  await snap('tools')
  await click('任务与角色')
  const role = (name) => p.locator('.role-tile').filter({ hasText: name }).click()
  await role('Iris')
  await click('提示词')
  assert.equal(await field('本次提示词').inputValue(), 'Iris 复核 {{warehouse}}')
  await click('任务与角色')
  await role('Flux')
  await click('提示词')
  await field('本次提示词').fill('Flux 自己的提示词')
  await click('任务与角色')
  await role('Iris')
  await click('工具与技能')
  assert(await field('生成草稿').isChecked())
  assert(await field('撰写摘要').isChecked())
  assert.equal(await field('确认敏感能力').isChecked(), false)
  await field('创建补货申请').uncheck({ force: true })
  await click('提示词')
  assert.equal(await field('本次提示词').inputValue(), 'Iris 复核 {{warehouse}}')
  await click('变量预览')
  assert.equal(await p.locator('.prompt-preview').innerText(), 'Iris 复核 华东仓')
  await escape()
  await click('继续编辑')
  await click('依赖与通信')
  await check('依赖 T-03')
  await click('核对指派')
  await click('存为模板')
  await click('确认指派')
  await taskStatus('T-05', 'queued')
  await click('接收并执行')
  await taskStatus('T-05', 'blocked')
  await card('T-03').click()
  await p.locator('.decision-option').first().click()
  await taskStatus('T-05', 'review')
  await card('T-05').click()
  await click('复核交付')
  await field('退回意见').fill('补充库存依据')
  await click('退回修改')
  await click('恢复执行')
  await taskStatus('T-05', 'review')
  await click('复核交付')
  await click('通过复核')
  await taskStatus('T-05', 'done')
  assert.equal((await snapshot()).data.quantity, '94')
  console.log('PASS · scoped assignment, role cache, acknowledgement reset, dependency, feedback and review')

  await open('业务面板')
  await field('申请备注').fill('测算确认')
  await click('核对模拟申请')
  await b('确认模拟提交').waitFor()
  await escape()
  await click('7 天')
  await click('确认重算')
  await p.locator('.supply-value').filter({ hasText: '38' }).waitFor()
  const plan = await snapshot()
  assert.equal(plan.data.quantity, '38')
  assert.equal(plan.data.intent, undefined)
  await click('14 天')
  await click('确认重算')
  await p.locator('.supply-value').filter({ hasText: '94' }).waitFor()
  await snap('plan')
  await click('核对模拟申请')
  await click('确认模拟提交')
  await p.getByText('已完成本地模拟', { exact: true }).waitFor()
  assert.equal((await snapshot()).data.approval, 'approved')
  console.log('PASS · recalculation invalidates pending intent, separate local approval')

  await field('切换业务面板').selectOption('inventory')
  await click('生成补货建议')
  await p.locator('.result-copy:visible').filter({ hasText: '94 件' }).waitFor()
  await snap('inventory')
  await field('切换业务面板').selectOption('support')
  await click('协同分析')
  await p.locator('.result-copy:visible').filter({ hasText: '处理建议' }).waitFor()
  await click('创建工单')
  await p.locator('.change-review').getByText('登记售后工单，不执行退款或换货').waitFor()
  await b('拒绝').waitFor()
  await snap('gate')
  await click('拒绝')
  await p.locator('.run-pane .pill').filter({ hasText: '失败' }).waitFor()
  assert(!(await p.locator('.record-item').first().innerText()).includes('已登记'))
  await click('创建工单')
  await p.locator('.change-review').getByText('登记售后工单，不执行退款或换货').waitFor()
  await click('允许本次调用')
  await p.locator('.result-copy:visible').filter({ hasText: '工单已登记' }).waitFor()
  await p.locator('.record-item').first().filter({ hasText: '已登记' }).waitFor()
  await snap('support')
  await open('会话')
  await click('载入示例代码')
  await click('运行')
  await p.locator('.agent-chat').filter({ hasText: '接口契约' }).waitFor()
  await snap('chat')
  const beforeFork = await mast.locator('.mast-left b').textContent()
  await click('分支')
  await p.waitForFunction(async () => (await window.jagent.call('sessions')).length === 2)
  await p.waitForFunction((old) => {
    const title = document.querySelector('.mast-left b').textContent
    return title !== old && title.startsWith('分支 ')
  }, beforeFork)
  await p.locator('.agent-chat').filter({ hasText: '接口契约' }).waitFor()
  console.log('PASS · custom and generic panels, decline/allow actual tool, code review and session fork')

  await p.keyboard.press('Control+k')
  await field('搜索关键词').fill('库存核对')
  await p.keyboard.press('Enter')
  await inspector.getByText('库存核对', { exact: true }).waitFor()
  await click('Agent 与技能')
  await p.locator('.tabs button').filter({ hasText: '我的模板' }).click()
  await b('套用模板').waitFor()
  await click('切换主题')
  await p.waitForSelector('.ja[data-mode=light]')
  await p.keyboard.press('Control+n')
  await field('任务名称').fill('审查与交流')
  await click('创建协作任务')
  await p.getByText('指派第一项任务', { exact: true }).waitFor()
  await open('指派 Agent')
  await field('本次目标').fill('/ask 是否继续检查？')
  await click('依赖与通信')
  await click('核对指派')
  await click('确认指派')
  await click('接收并执行')
  await click('回复问题')
  await message.fill('继续检查')
  await click('发送消息')
  await click('收起通信中心')
  await b('复核交付').waitFor()
  await snap('replied')
  console.log('PASS · search, templates, new workspace, task question and reply')
})
await launch(async (p) => {
  await p.locator('.ja[data-mode=light]').waitFor()
  await p.locator('.mast').getByText('审查与交流', { exact: true }).waitFor()
  await p.getByRole('button', exact('复核交付')).waitFor()
  const state = await p.evaluate(async () => ({
    boards: (await window.jagent.call('boards')).boards.length,
    sessions: (await window.jagent.call('sessions')).length,
    runs: (await window.jagent.call('runs')).length,
  }))
  assert.deepEqual(state, { boards: 2, sessions: 2, runs: 0 })
  console.log('PASS · state and theme recovered with no repeated execution')
})
assert.deepEqual(errors, [])
