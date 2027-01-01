import assert from 'node:assert/strict'
import { withBoards, errors } from './board-window.mjs'
import { handoffSample } from './office-sample.mjs'

for (const long of [false, true]) {
  await withBoards(async ({ launch, request, create, command }) => {
    let seeded = false
    const extended = async (id, type, input) => {
      if (type === 'post' && input?.kind === 'broadcast') {
        if (!seeded) {
          seeded = true
          for (let i = 0; i < 29; i++) await command(id, type, { ...input, text: '更早巡检记录 ' + i })
        }
        if (input.text.startsWith('演练巡检记录 · A06'))
          input = { ...input, text: input.text + '\n' + '逐件盘点，登记收货单号与冻结状态。\n'.repeat(280) }
      }
      return command(id, type, input)
    }
    const { board, important } = await handoffSample({ command: long ? extended : command, request, create })
    const receipt = board.tasks[2].handoff
    const excluded = board.messages.filter(
      (m) => m.kind === 'broadcast' && !receipt.memory.includes(m.id) && !receipt.messages.includes(m.id),
    )
    assert.equal(receipt.omitted, long ? 34 : 5)
    assert.equal(excluded.length, receipt.omitted)
    const omitted = excluded.slice(-24)
    const excerpt = board.messages.find((m) => m.id !== important && receipt.memory.includes(m.id))
    assert.deepEqual(
      receipt.omittedMessages,
      omitted.map((m) => m.id),
    )
    assert.equal(omitted.length, long ? 24 : 5)
    assert.ok(excerpt.text.length > 192)
    const later = await command(board.id, 'post', {
      kind: 'message',
      to: 'T-03',
      text: '执行之后补充的新消息，不能倒填到交接记录。',
    })
    assert.deepEqual(later.board.tasks[2].handoff, receipt)
    await launch(async (p, size, capture, app) => {
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
      )
      await size(1366, 840)
      const button = (name) => p.getByRole('button', { name, exact: true })
      const panel = p.locator('.memory-panel')
      const task = p.locator('[data-node="T-03"]')
      const open = async () => {
        await task.click()
        await button('记忆').click()
      }
      const checkFit = async () => {
        assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
        assert.ok(await p.evaluate(() => document.body.scrollWidth <= innerWidth + 1))
      }
      const center = async (el) => el.evaluate((node) => node.scrollIntoView({ block: 'center' }))
      await open()
      const source = panel.locator('details').filter({ hasText: excerpt.id + ' · 查看摘录来源' })
      await source.locator('summary').click()
      const sent = excerpt.text.slice(0, 96) + ' … ' + excerpt.text.slice(-96)
      assert.equal(await source.locator('.handoff-excerpt p').textContent(), sent)
      assert.equal(await source.locator('.handoff-original').textContent(), excerpt.text)
      const marked = source.locator('mark')
      assert.equal(await marked.textContent(), excerpt.text.slice(96, -96))
      await button('定位未带入的 ' + (excerpt.text.length - 192) + ' 个字符').click()
      assert.ok(
        await marked.evaluate((el) => {
          const area = el.parentElement.getBoundingClientRect()
          const start = el.getClientRects()[0]
          return start.top >= area.top - 1 && start.bottom <= area.bottom + 1
        }),
      )
      assert.equal(await panel.getByText(/执行之后补充/).count(), 0)
      await center(source)
      await checkFit()
      await capture(long ? 'handoff-excerpt-long' : 'handoff-excerpt')
      const jump = async (id) => {
        await button('在通信中心查看 ' + id).click()
        await p.waitForFunction((expected) => document.activeElement?.id === expected, id)
        assert.equal(
          await p
            .locator('.channels .is-sel')
            .innerText()
            .then((t) => t.includes('T-03')),
          true,
        )
        await button('返回协作').click()
      }
      await jump(excerpt.id)
      console.log(
        'PASS · the text actually in the dispatch and the full original stay distinct, exact jump to ' +
          excerpt.id,
      )
      await size(984, 710)
      await open()
      const expand = button(long ? '查看最近未带入的 24 条消息' : '查看未带入的 5 条消息')
      assert.equal(await expand.getAttribute('aria-expanded'), 'false')
      await expand.click()
      const list = panel.locator('.handoff-skipped')
      if (long) await list.getByText(/另有 10 条未保留编号/).waitFor()
      assert.equal(await list.locator('details').count(), omitted.length)
      assert.deepEqual(
        await list.locator('.handoff-original').allTextContents(),
        omitted.map((m) => m.text),
      )
      const selected = list.locator('details').first()
      await selected.locator('summary').click()
      await center(selected)
      await checkFit()
      await capture(long ? 'handoff-omissions-long' : 'handoff-omissions')
      await jump(omitted[0].id)
      assert.deepEqual((await request('/boards/' + board.id)).board, later.board)
      assert.deepEqual(errors, [])
      console.log(
        'PASS · narrow view identifies the recorded omissions, no later post, no mutation, exact jump to ' +
          omitted[0].id,
      )
    })
  })
}
