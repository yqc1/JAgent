import assert from 'node:assert/strict'
import { withBoards, errors } from './board-window.mjs'

await withBoards(async ({ launch, bound, command }) => {
  await bound('stock', '到货核查', 'stock-review', '按华东仓 14 天需求核对现货与在途量，给出补货建议。')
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
    assert.equal(await button(p, '协作演练').count(), 0)
    await button(p, '验收本次交付').waitFor()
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
    await p.locator('.infoBody').getByText('workflow').waitFor()
    await p.locator('.infoBody').getByText('读取在途核查依据').waitFor()
    await click('概览')
    await click('返回补货建议')
    await snap('desktop-stock')
    // Simulate a revision upstream without adding a special action to the product.
    assert.equal(await button(p, '模拟供应商延期').count(), 0)
    await command('stock', 'host.delay')
    await p.getByText('业务依据已更新', { exact: true }).waitFor()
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
    await p.locator('.review-result').getByText('已验收').waitFor()
    assert.equal((await current(p)).board.files.length, 5)
    await bound('travel', '归属核查', 'evidence-review', '对照出差申请和培训通知，确认这笔住宿费的归属项目。')
    await p.reload()
    await p.locator('aside.rail .thread').filter({ hasText: '归属核查' }).first().click()
    await button(p, 'P-317 · 云帆培训').waitFor()
    assert.equal((await current(p, 'evidence-review')).board.tasks[2].run, null)
    await snap('desktop-travel')
    console.log(
      'PASS · hidden Electron, source drill-down, stale receipt, preview, v1 retention, 70 → 94 and explicit acceptance',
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
    await p.locator('.review-result').getByText('已验收').waitFor()
    const v = await current(p, 'evidence-review')
    assert.equal(v.projections.review.project, 'P-317 · 云帆培训')
    assert.equal(v.board.tasks[2].status, 'done')
    assert.equal((await current(p)).board.files.length, 5)
    assert.equal(await button(p, '再次演练').count(), 0)
    await button(p, '关闭任务详情').click()
    await size(1500, 938)
    await p.keyboard.press('Control+n')
    await p.getByLabel('任务名称').fill('自由组队')
    await button(p, '创建协作任务').click()
    await button(p, '任务分工').waitFor()
    await button(p.locator('.mast'), '指派 Agent').waitFor()
    console.log(
      'PASS · saved owner checkpoint, narrow inspector, two decisions isolated, return to regular work',
    )
  })
  assert.deepEqual(errors, [])
})
