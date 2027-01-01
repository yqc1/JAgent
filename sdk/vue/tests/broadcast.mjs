import assert from 'node:assert/strict'
import { runHost } from './host.mjs'

await runHost(async ({ page, demo, click, button, field, snap, requests, fit }) => {
  await click('Agent 工作台')
  await click('协作')
  const board = page.locator('.jg-board')
  const nav = (label) => board.locator('.jg-segment button').filter({ hasText: label })
  const editor = field('协作消息', board)
  const target = field('收件人', board)
  const broadcast = button('广播', board)
  const memo = '仅给原有协调人看的合成说明'
  await field('协作空间名称', board).fill('华东差旅核对')
  await click('创建空间', board)
  await nav('消息').click()
  await editor.fill(memo)
  await nav('任务').click()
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
  const baseline = commands().length
  assert.equal(await editor.inputValue(), memo)
  assert.ok(await broadcast.isDisabled())
  await editor.press('Control+Enter')
  await target.selectOption('atlas')
  assert.equal(await editor.inputValue(), '')
  await target.selectOption('all')
  await editor.fill('核对后发送给开放成员')
  await click('核对广播名单', board)
  await click('收起名单', board)
  assert.ok(await broadcast.isDisabled())
  await click('核对广播名单', board)
  await assign('复核发票')
  await button('重新核对', board).waitFor()
  assert.equal(await button('确认新名单', board).count(), 0)
  await click('重新核对', board)
  await click('确认新名单', board)
  assert.ok(await broadcast.isEnabled())
  await assign('旅费汇总', 'T-01')
  await button('核对广播名单', board).waitFor()
  assert.ok(await broadcast.isDisabled())
  await click('核对广播名单', board)
  const listing = board.locator('.jg-audience')
  assert.match(await listing.innerText(), /外勤核查/)
  assert.match(await listing.innerText(), /旅费汇总/)
  assert.match(await listing.innerText(), /新增 1 · 移出 1/)
  await fit()
  await snap('broadcast-review')
  await page.setViewportSize({ width: 375, height: 850 })
  await fit()
  await snap('broadcast-mobile')
  await click('确认新名单', board)
  assert.equal(commands().length, baseline)
  assert.ok(await broadcast.isEnabled())
  await editor.press('Control+Enter')
  await board.locator('.jg-feed:visible').getByText('核对后发送给开放成员', { exact: true }).waitFor()
  assert.equal(commands().length, baseline + 1)
  assert.deepEqual(commands().at(-1).data.input, {
    to: 'all',
    kind: 'broadcast',
    text: '核对后发送给开放成员',
  })
  const post = (await snapshot()).messages.at(-1)
  assert.deepEqual(
    post.audience.map((a) => [a.id, a.revision]),
    [
      ['atlas', 0],
      ['T-01', 2],
      ['T-02', 1],
    ],
  )
  assert.equal(await editor.inputValue(), '')
  console.log(
    'PASS · broadcast list changes, new and replaced assignments, switch and keyboard guard, 375px review, exact audience',
  )
  await click('查看广播名单 · 3', board)
  await assign('又一项外勤核查')
  await button('重新核对', board).waitFor()
  await editor.fill('名单展开后第一次输入')
  assert.ok(await broadcast.isDisabled())
  await editor.press('Control+Enter')
  await editor.fill('')
  await editor.fill('重写草稿')
  assert.ok(await broadcast.isDisabled())
  await click('重新核对', board)
  await click('确认新名单', board)
  assert.ok(await broadcast.isEnabled())
  assert.equal(commands().length, baseline + 1)
  console.log(
    'PASS · first edit and retyping after empty preview still require the changed recipients to be confirmed',
  )
})
