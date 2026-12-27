import assert from 'node:assert/strict'
import { launch, errors } from './board-window.mjs'

const button = (p, name) => p.getByRole('button', { name, exact: true })
const current = (p, preset = 'stock-review') =>
  p.evaluate(async (id) => {
    const boards = (await window.jagent.call('boards')).boards.filter((b) => b.preset === id)
    if (boards.length !== 1) throw Error('Expected one instance per bound record')
    return window.jagent.call('board', { id: boards[0].id })
  }, preset)

await launch(async (p, size, snap) => {
  const click = (name, scope = p) => button(scope, name).click()
  async function fits(selector) {
    assert.deepEqual(
      await p
        .locator(selector)
        .evaluateAll((cards) =>
          cards.filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.className),
        ),
      [],
    )
  }
  await size(1500, 938)
  await click('协作演练')
  await button(p, '供应商延期').waitFor()
  await fits('.exercise-case, .exercise-hint')
  await snap('desktop-exercises')
  await click('供应商延期')
  await button(p, '模拟供应商延期').waitFor()
  assert.equal(await p.locator('.review-delta strong').innerText(), '70')
  const before = await current(p)
  assert.equal(before.board.tasks.length, 3)
  assert.equal(
    before.board.tasks.every((t) => t.spec.model === 'workflow'),
    true,
  )
  assert.equal(await button(p, '指派 Agent').count(), 0)
  assert.doesNotMatch(await p.locator('.feed').innerText(), /recordId/)
  await p.locator('.evidence-item').filter({ hasText: '采购回执' }).click()
  await p.locator('.evidence').getByText('来源原文').waitFor()
  await click('配置')
  await p.locator('.infoBody').getByText('离线规则').waitFor()
  await p.locator('.infoBody').getByText('读取在途核查依据').waitFor()
  await click('概览')
  await click('返回补货建议')
  await snap('desktop-stock')
  await click('模拟供应商延期')
  await p.getByText('采购交期从第 3 天延至第 18 天', { exact: true }).waitFor()
  assert.equal(await button(p, '验收本次交付').count(), 0)
  await snap('desktop-delay')
  await click('预览局部重做')
  const impact = p.locator('.impact-list')
  await impact.getByText('沿用 v1').waitFor()
  assert.deepEqual(await impact.locator('b').allTextContents(), ['在途核查', '补货建议', '库存核对'])
  await snap('desktop-impact')
  await click('取消')
  assert.equal((await current(p)).board.tasks[1].revision, 1)
  await click('预览局部重做')
  await click('只重做 2 项')
  await p.locator('.review-delta strong').getByText('94', { exact: true }).waitFor()
  await p.locator('.review-result').getByText('70', { exact: true }).waitFor()
  const after = await current(p)
  assert.equal(after.board.tasks[0].output, before.board.tasks[0].output)
  assert.equal(after.board.tasks[0].run, before.board.tasks[0].run)
  assert.deepEqual(
    after.board.tasks.map((t) => t.revision),
    [1, 2, 2],
  )
  await p.locator('.toaster').waitFor({ state: 'hidden' })
  await fits('.evidence-item, .review-result, .evidence-item>span')
  await snap('desktop-changes')
  await click('验收本次交付')
  await button(p, '再次演练').waitFor()
  await click('切换演练', p.locator('.mast'))
  await click('供应商延期')
  await button(p, '再次演练').waitFor()
  assert.equal((await current(p)).board.files.length, 5)
  await click('再次演练')
  await button(p, '模拟供应商延期').waitFor()
  assert.equal((await current(p)).board.files.length, 8)
  await click('切换演练', p.locator('.mast'))
  await click('差旅归属')
  await button(p, 'P-317 · 云帆培训').waitFor()
  assert.equal((await current(p, 'evidence-review')).board.tasks[2].run, null)
  await snap('desktop-travel')
  console.log(
    'PASS · hidden Electron, source drill-down, stale receipt, preview, v1 retention, 70 → 94 and safe replay',
  )
})

await launch(async (p, size, snap) => {
  await size(1500, 938)
  await button(p, 'P-317 · 云帆培训').waitFor()
  await button(p, '切换主题').click()
  await p.locator('.ja[data-mode=light]').waitFor()
  await snap('desktop-travel-light')
  await size(980, 700)
  const next = button(p, '两份凭证有分歧 · 选择归属项目')
  await next.click()
  await button(p, 'P-317 · 云帆培训').click()
  await button(p, '验收本次交付').click()
  await button(p, '再次演练').waitFor()
  const v = await current(p, 'evidence-review')
  assert.equal(v.projections.review.project, 'P-317 · 云帆培训')
  assert.equal(v.board.tasks[2].status, 'done')
  await button(p, '再次演练').click()
  await button(p, 'P-204 · 青岚交付').waitFor()
  assert.equal((await current(p, 'evidence-review')).board.tasks[2].decision, null)
  await button(p, '关闭任务详情').click()
  await size(1500, 938)
  await p.keyboard.press('Control+n')
  await p.getByLabel('任务名称').fill('自由组队')
  await button(p, '创建协作任务').click()
  await button(p, '一句话组队').waitFor()
  await button(p.locator('.mast'), '指派 Agent').waitFor()
  console.log(
    'PASS · saved owner checkpoint, narrow inspector, two decisions isolated, return to regular work',
  )
})
assert.deepEqual(errors, [])
