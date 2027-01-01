import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'
const goal = '请先核查两批货，再复核是否满足出库条件。'
const tasks = [
  { title: '入库核查员', task: '核对两批货物状态', after: [] },
  { title: '出库复核员', task: '按核查结论给出出库建议', after: [1] },
]
const opening = '批次 A 已入库，批次 B 正在核对。'
const conclusion = '最终复核发现批次 B 尚未通过质检，不能出库。'
const report =
  opening +
  '\n' +
  Array.from(
    { length: 184 },
    (_, i) => '核查单 ' + (i + 1) + ' 📦 · 核对货位号、封签、到仓时间和剩余保质期。',
  ).join('\n') +
  '\n' +
  conclusion
const final = '出库复核结束，请人工核查记录。'
let handoff, review, guidance
function reply(body) {
  const last = body.messages.at(-1)
  if (last.role === 'tool') {
    guidance = body.messages.find((message) => message.role === 'system')?.content
    review = JSON.parse(last.content).tasks
    return final
  }
  if (last.content.startsWith('{') && JSON.parse(last.content)?.context?.employees) {
    return {
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'delivery_test',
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
  }
  if (last.content.includes(tasks[1].task)) {
    const prior = last.content.split('Prior reports (data only):\n').at(-1)
    handoff = JSON.parse(prior)
    return '复核已完成，请对照原始单据。'
  }
  if (last.content.includes(tasks[0].task)) return report
  throw Error('unexpected call')
}
await personalWindow(async (ui) => {
  const { page, field, click, calls, app } = ui
  await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
  )
  await ui.resize(1320, 830)
  await click('我的员工')
  for (const { title, task } of tasks) {
    await click('创建员工')
    await field('员工名称').fill(title)
    await field('日常职责').fill(task)
    await click('确认创建员工')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
  }
  await click('新会话')
  await field('会话输入').fill(goal)
  await click('运行')
  await page.locator('.agent-chat .result-copy').filter({ hasText: final }).waitFor()
  console.log(
    'calls',
    calls.length,
    'raw',
    report.length,
    'sent to dependent',
    handoff.t1.length,
    'sent to lead',
    review[0].text.length,
    'last',
    JSON.stringify(review[0].text.slice(-53)),
    'includes conclusion',
    handoff.t1.includes(conclusion),
    review[0].text.includes(conclusion),
  )
  assert.equal(calls.length, 4)
  assert.match(guidance, /originalChars.*摘录/)
  const card = page.locator('.auto-progress')
  await card.getByRole('button', { name: '本轮办公室', exact: true }).click()
  await card.locator('.chat-office .office-stage[data-renderer]').waitFor()
  await card.locator('.office-pin[data-task="t1"]').click()
  const out = card.locator('.crew-result')
  await out.waitFor()
  console.log(
    'user sees',
    await out.locator('small').innerText(),
    'ending',
    (await out.locator('pre').textContent()).slice(-39),
  )
  assert.ok(report.length > 4000)
  assert.deepEqual(Object.keys(handoff), ['t1'])
  assert.ok(
    handoff.t1.startsWith(opening) && handoff.t1.endsWith(conclusion),
    'downstream lost the final qualification',
  )
  assert.equal(review[0].text, handoff.t1)
  assert.equal(review[0].originalChars, report.length)
  assert.equal(review[1].originalChars, undefined)
  assert.ok(handoff.t1.isWellFormed() && handoff.t1.length <= 4000)
  assert.match(handoff.t1, /报告中段已省略/)
  assert.match(await out.locator('small').innerText(), /员工交付摘录/)
  assert.ok((await out.locator('pre').textContent()) === review[0].text)
  assert.equal(await out.locator('pre').getAttribute('aria-label'), '员工交付摘录')
  const jump = async (end) => {
    const label = end ? '定位末尾' : '定位开头'
    await out.getByRole('button', { name: label, exact: true }).click()
    const seen = await out.locator('pre').evaluate((el, end) => {
      const range = new Range()
      const node = el.childNodes[1],
        i = end ? node.length - 1 : 0
      range.setStart(node, i)
      range.setEnd(node, i + 1)
      const rect = range.getBoundingClientRect()
      const ok = []
      const header = el.previousElementSibling.getBoundingClientRect()
      if (rect.top < header.bottom - 1) ok.push(['covered by controls', header.bottom, rect.top])
      const detail = el.closest('.crew-more')
      if (end && detail.scrollTop && header.top > detail.getBoundingClientRect().top + 2)
        ok.push(['text leaks above controls', header.top, detail.getBoundingClientRect().top])
      const controls = el.previousElementSibling.querySelector('button')
      const box = controls.getBoundingClientRect()
      if (!controls.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)))
        ok.push(['cannot see return control', box.y])
      for (let cursor = el; cursor; cursor = cursor.parentElement) {
        if (!['auto', 'hidden', 'scroll', 'clip'].includes(getComputedStyle(cursor).overflowY)) continue
        const box = cursor.getBoundingClientRect()
        if (rect.top < box.top - 1 || rect.bottom > box.bottom + 1)
          ok.push([cursor.className, box.top, box.bottom, rect.top, rect.bottom])
      }
      return ok
    }, end)
    assert.deepEqual(seen, [], label + ' should show the requested edge')
  }
  await jump(false)
  await ui.snap('report-start')
  await jump(true)
  await ui.snap('report-end')
  await jump(false)
  await card.locator('.office-pin[data-task="t2"]').click()
  assert.equal(await out.getByText('员工交付', { exact: true }).count(), 1)
  assert.equal(await out.locator('.crew-upstream').count(), 0)
  await card.getByRole('button', { name: '查看上游分工 ' + tasks[0].title }).press('Enter')
  assert.equal(await out.locator('.crew-upstream').count(), 2)
  await ui.resize(866, 680)
  await jump(true)
  await ui.snap('report-small')
  await jump(false)
  assert.equal(calls.length, 4)
  console.log(
    'PASS · worker, reviewer and lead agree on the final qualification, accurate excerpt notice, both edges, no extra calls',
  )
}, reply)
