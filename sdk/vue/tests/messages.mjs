import assert from 'node:assert/strict'
import { runHost } from './host.mjs'

await runHost(async ({ page, demo, click, button, field, snap, requests, fit, settled }) => {
  await click('Agent 工作台')
  await click('协作')
  const board = page.locator('.jg-board')
  const nav = (label) => board.locator('.jg-segment button').filter({ hasText: label })
  const editor = field('协作消息', board)
  const target = field('收件人', board)
  await field('协作空间名称', board).fill('华东差旅核对')
  await click('创建空间', board)
  await click('指派任务', board)
  await field('任务名称', board).fill('外勤核查')
  await field('任务目标', board).fill('核对差旅记录')
  await click('确认指派', board)
  await board.locator('.jg-item').filter({ hasText: '外勤核查' }).waitFor()
  await nav('消息').click()
  const commands = () => requests.filter((r) => r.method === 'POST' && r.path.endsWith('/commands'))
  const url = demo.origin + commands()[0].path
  const snapshot = async () => (await (await fetch(url.slice(0, -'/commands'.length))).json()).board
  const assign = async (title, task) => {
    const current = await snapshot()
    const result = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: demo.origin },
      body: JSON.stringify({
        commandId: 'elsewhere-' + current.version,
        expectedVersion: current.version,
        type: 'assign',
        input: { spec: { ...current.tasks[0].spec, title }, task, confirmed: true },
      }),
    })
    assert.equal(result.status, 200)
  }

  const topic = (title) =>
    board
      .locator('.jg-post')
      .filter({ hasText: '指派 ' + title })
      .first()
  const one = topic('T-01 · 外勤核查')
  await one.waitFor()
  await assign('差旅汇总')
  const two = topic('T-02 · 差旅汇总')
  await two.waitFor()
  await target.selectOption('atlas')
  const memo = '单独给协调员的备注，请不要关联任务。'
  await editor.fill(memo)
  await click('回复', one)
  assert.equal(await editor.inputValue(), '')
  await editor.fill('请给出核查期限。')
  await click('回复', two)
  assert.equal(await editor.inputValue(), '')
  await editor.fill('请给出汇总格式。')
  await click('取消引用', board)
  assert.equal(await editor.inputValue(), memo)
  await click('回复', one)
  assert.equal(await editor.inputValue(), '请给出核查期限。')
  await snap('separate-replies')
  await click('发送回复', board)
  await settled(async () => (await editor.inputValue()) === memo, 'back to direct memo')
  const sent = commands().filter((r) => r.data?.type === 'post')
  assert.equal(sent.length, 1)
  const source = await one.getAttribute('data-post')
  assert.deepEqual(sent[0].data.input, {
    kind: 'reply',
    text: '请给出核查期限。',
    quote: source,
    to: 'atlas',
  })
  const reply = board.locator('.jg-post').filter({ hasText: '请给出核查期限。' }).last()
  await click('查看原消息 ' + source, reply)
  assert.equal(await one.evaluate((el) => el === document.activeElement), true)
  await click('回复', two)
  assert.equal(await editor.inputValue(), '请给出汇总格式。')
  console.log('PASS · direct memo and both replies isolated, exact quoted post and focus restored')
  await target.selectOption('T-01')
  const old = '仅适用于旧的外勤核查草稿。'
  await editor.fill(old)
  await assign('核实供应商回执', 'T-01')
  await topic('T-01 · 核实供应商回执').waitFor()
  assert.match(await one.innerText(), /外勤核查 · T-01 · v1 · 历史指派/)
  assert.doesNotMatch(await one.innerText(), /核实供应商回执/)
  assert.equal(await editor.inputValue(), old)
  assert.equal(await editor.isEditable(), false)
  assert.equal(await button('发送消息', board).isDisabled(), true)
  const before = commands().length
  await editor.press('Control+Enter')
  assert.equal(commands().length, before)
  await snap('archived-assignment')
  await page.setViewportSize({ width: 375, height: 812 })
  await fit()
  await snap('archived-narrow')
  await click('写给 核实供应商回执 · T-01 v2', board)
  assert.equal(await editor.inputValue(), '')
  assert.equal(await editor.isEditable(), true)
  const fresh = '请只核查供应商原件。'
  await editor.fill(fresh)
  await click('查看旧草稿', board)
  assert.equal(await editor.inputValue(), old)
  await target.selectOption('T-01')
  assert.equal(await editor.inputValue(), fresh)
  await editor.press('Control+Enter')
  await settled(async () => (await editor.inputValue()) === '', 'send to revision 2')
  const server = await snapshot()
  const post = server.messages.find((m) => m.text === fresh)
  assert.equal(post.audience.find((a) => a.id === 'T-01').revision, 2)
  assert.equal(post.quote, null)
  assert.equal(commands().length, before + 1)
  assert.ok(!server.messages.some((m) => m.text === old || m.text === memo))
  await click('查看旧草稿', board)
  assert.equal(await editor.inputValue(), old)
  await fit()
  console.log(
    'PASS · original title, read-only old assignment and clean new recipient, only revision 2 receives the fresh post at 375px',
  )
})

await runHost(async ({ page, click, button, field, snap, requests, fit, settled }) => {
  await page.locator('[data-id="BX-1043"]').click()
  await page.locator('.jg-widget-launcher').click()
  const dialog = page.locator('.jg-widget-window')
  await click('组队复核', dialog)
  const team = dialog.locator('.jg-team-review')
  await click('开始协作', team)
  await button('答复并继续', team).waitFor()
  await click('打开完整任务板', team)
  const board = page.locator('.jg-board:visible')
  await board.locator('.jg-item').filter({ hasText: '财务汇总' }).first().waitFor()
  await board.locator('.jg-segment button').filter({ hasText: '消息' }).click()
  const issue = board.locator('.jg-post').filter({ hasText: '这笔住宿费应归到哪个项目' }).first()
  await issue.waitFor()
  const editor = field('协作消息', board)
  const decisions = () =>
    requests.filter((r) => r.method === 'POST' && r.data?.type === 'post' && r.path.endsWith('/commands'))

  const note = '只给协调人的单据备注'
  await field('收件人', board).selectOption('atlas')
  await editor.fill(note)
  assert.equal(await button('回复', issue).count(), 0)
  const confirm = button('答复并继续', issue)
  assert.ok(await confirm.isDisabled())
  await page.setViewportSize({ width: 375, height: 812 })
  await issue.getByRole('radio', { name: /P-317/ }).check()
  const exact = await issue.getByRole('radio', { name: /P-317/ }).inputValue()
  assert.equal(decisions().length, 0)
  await fit()
  await snap('question-selection')
  const question = await issue.getAttribute('data-post')
  await confirm.click()
  await settled(async () => (await issue.getByText('已结束').count()) === 1, 'choice resolved once')
  assert.equal(decisions().length, 1)
  assert.deepEqual(decisions()[0].data.input, { kind: 'reply', quote: question, to: 'T-03', text: exact })
  assert.equal(await issue.getByRole('radio').count(), 0)
  assert.equal(await editor.inputValue(), note)
  assert.ok(!decisions().some((r) => r.data.input.text === note))
  await fit()
  console.log(
    'PASS · a fixed-choice question requires explicit selection, exactly one answer, direct draft untouched',
  )
})
