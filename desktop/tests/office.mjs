import assert from 'node:assert/strict'
import { withBoards, errors } from './board-window.mjs'
import { handoffSample, historySample, showCompaction, showSampleBoard } from './office-sample.mjs'

// All transitions and version changes below go through the actual local Java service.
await withBoards(async ({ launch, command, request, bound, create }) => {
  await bound('office', '到货核查', 'stock-review', '按华东仓 14 天需求核对现货与在途量，给出补货建议。')
  const note = '复核在途日期，列明发货单和版本。'
  const snapshot = async () => (await request('/boards/office')).board
  const last = async () => (await snapshot()).tasks[2]
  const button = (p, name) => p.getByRole('button', { name, exact: true })
  const open = async (p) => {
    await button(p, '办公室').click()
    await p.locator('.office-stage[data-renderer]').waitFor({ timeout: 30000 })
    await p.locator('.office-pin[data-task="T-03"]').waitFor()
  }
  await launch(
    async (p, size, capture, app) => {
      // Keep the isolated hidden Electron window rendering while testing projections.
      await app.evaluate(({ BrowserWindow }) =>
        BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
      )
      const warnings = []
      p.on('console', (m) => {
        if (m.type() === 'warning' && /Office scene|THREE\./i.test(m.text())) warnings.push(m.text())
      })
      const settle = async () =>
        p.evaluate(
          () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
        )
      const snap = async (name) => {
        if (!process.env.JAGENT_TEST_SCREENSHOTS) return
        await settle()
        await capture(name)
      }
      await size(1500, 938)
      const click = (name) => button(p, name).click()
      await button(p, '验收本次交付').waitFor()
      const first = await last()
      const receipt = (await snapshot()).tasks[0].output
      const officeAssets = () =>
        p.evaluate(() =>
          Array.from(document.querySelectorAll('script[src],link[rel="modulepreload"]'))
            .map((entry) => new URL(entry.src || entry.href).pathname)
            .filter((name) => /assets\/(three|runtime|still)-.*\.js$/.test(name)),
        )
      assert.deepEqual(await officeAssets(), [], 'the original graph should not load the scene')
      await open(p)
      const renderer = await p.locator('.office-stage').getAttribute('data-renderer')
      const capable = await p.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2')
        gl?.getExtension('WEBGL_lose_context')?.loseContext()
        return !!gl
      })
      assert.equal(renderer, capable ? '3d' : 'still')
      assert.equal(p.url(), 'jagent://studio/')
      assert.match(await p.title(), /JAgent/)
      console.log('Office renderer:', renderer, '·', p.url(), await p.title())
      assert.equal(await p.locator('.office-pin').count(), 3)
      assert.equal(await p.locator('.progress-head b').innerText(), '待你验收')
      if (capable) {
        const loaded = await officeAssets()
        assert.ok(loaded.some((name) => name.includes('/three-')))
        assert.ok(!loaded.some((name) => name.includes('/still-')))
        if (await button(p, '暂停场景动画').count()) await click('暂停场景动画')
        await button(p, '播放场景动画').waitFor()
        const camera = () => p.locator('.office-pin[data-task="T-03"]').evaluate((el) => el.style.transform)
        await settle()
        const initial = await camera()
        const box = await p.locator('.office-stage').boundingBox()
        await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
        await p.mouse.down()
        await p.mouse.move(box.x + box.width / 2 + 110, box.y + box.height / 2 + 35)
        await p.mouse.up()
        await settle()
        assert.notEqual(await camera(), initial)
        await click('复位视角')
        await settle()
        assert.equal(await camera(), initial)
      }
      await snap('office-stock')
      await click('交接回放')
      await p.locator('.office-review').getByText('当前', { exact: true }).waitFor()
      assert.equal(await p.locator('.office-pin.receiving').count(), 2)
      await p.locator('.office-route path[d^="M"]').waitFor()
      const progress = p.getByRole('slider', { name: '交接进度' })
      const replayInput = p.locator('.office-review .office-input')
      assert.equal(await replayInput.innerText(), '带入全文')
      const original = (await snapshot()).files.find(
        (f) => f.id === first.handoff.dependencies.find((d) => d.task === 'T-02').file,
      )
      await p.locator('.office-file').click()
      await p
        .getByRole('dialog')
        .getByText(/T-03 · 指派 v1 · 启动时带入全文/)
        .waitFor()
      assert.equal(await p.getByRole('dialog').locator('pre').textContent(), original.text)
      assert.equal(await button(p, '复制原件').count(), 1)
      await click('完成')
      await button(p, '上一条交接').press('Enter')
      await settle()
      assert(await progress.evaluate((el) => el === document.activeElement))
      assert.match(await p.locator('.office-file').innerText(), /库存核对\.md\s*·\s*v1$/)
      await button(p, '下一条交接').press('Enter')
      await settle()
      assert(await progress.evaluate((el) => el === document.activeElement))
      assert.match(await p.locator('.office-file').innerText(), /在途核查\.md\s*·\s*v1$/)
      await p.keyboard.press('ArrowLeft')
      assert.equal(await progress.inputValue(), '1')
      await p.keyboard.press('Escape')
      assert(await button(p, '交接回放').evaluate((el) => el === document.activeElement))
      await click('交接回放')
      if (capable) await click('切换到夜晚')
      await snap('office-night')
      await click('退出回放')
      if (capable) {
        const lost = await p.locator('.office-stage canvas').evaluate((canvas) => {
          const ext = canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')
          ext?.loseContext()
          return !!ext
        })
        if (lost) {
          await p.locator('.office-stage[data-renderer="still"] > img').waitFor()
          console.log('PASS · context loss kept the board usable')
        }
      }
      await p.locator('.office-pin[data-task="T-01"]').click()
      await p.locator('.taskBanner h2').getByText('库存核对', { exact: true }).waitFor()
      await click('显示协作图')
      await p.locator('[data-node="T-01"][aria-pressed="true"]').waitFor()
      await click('以列表查看任务')
      await p.locator('.ledger-row').first().waitFor()
      await p.emulateMedia({ reducedMotion: 'reduce' })
      await open(p)
      if (capable) await button(p, '播放场景动画').waitFor()
      await p.locator('.office-pin[data-task="T-03"]').click()
      await click('记忆')
      await p.getByLabel('任务记忆', { exact: true }).fill(note)
      await click('概览')
      await click('记忆')
      assert.equal(await p.getByLabel('任务记忆', { exact: true }).inputValue(), note)
      await click('保存记忆')
      await p.getByText('下次执行时带入', { exact: true }).waitFor()
      assert.equal((await last()).memory.text, note)
      assert.equal((await last()).handoff.dependencies.length, 2)
      await p.locator('.memory-source').first().click()
      await p
        .getByRole('dialog')
        .getByText(/交付 v1/)
        .waitFor()
      await click('完成')
      await snap('office-memory')
      await click('概览')
      await click('交接回放')
      await p.locator('.office-file').click()
      const receiptDialog = p.getByRole('dialog')
      await receiptDialog.getByText(/启动时带入全文/).waitFor()
      await command('office', 'host.delay')
      await receiptDialog.getByText('业务依据已变化，以下为更新前的交付').waitFor()
      assert.equal(await receiptDialog.locator('pre').textContent(), original.text)
      await snap('office-open-delay')
      await click('完成')
      await p.getByText('业务依据已更新', { exact: true }).waitFor()
      assert.equal(await button(p, '验收本次交付').count(), 0)
      await p.locator('.office-review').getByText('依据已变化', { exact: true }).waitFor()
      assert.equal(await replayInput.count(), 0)
      assert.equal(await p.locator('.office-review button.office-party').count(), 0)
      assert.equal(await p.locator('.office-pin.receiving').count(), 0)
      assert.equal(await p.locator('.office-route').count(), 0)
      await click('上一条交接')
      await p.locator('.office-review').getByText('依据已变化', { exact: true }).waitFor()
      assert.equal(await replayInput.count(), 0)
      assert.equal(await p.locator('.office-review button.office-party,.office-route').count(), 0)
      await snap('office-receiver-delay')
      console.log(
        'PASS · changed business evidence warns in the open file and both deliveries to the pending review',
      )
      await click('退出回放')
      await snap('office-outdated')
      await click('预览局部重做')
      await p.locator('.impact-list').getByText('沿用 v1').waitFor()
      await snap('office-preview')
      await click('只重做 2 项')
      await p.locator('.review-delta strong').getByText('94', { exact: true }).waitFor()
      const after = await snapshot()
      assert.equal(after.tasks[0].output, receipt)
      assert.deepEqual(
        after.tasks.map((t) => t.revision),
        [1, 2, 2],
      )
      assert.equal(after.tasks[2].handoff.memoryId, after.tasks[2].memory.id)
      assert.equal(after.tasks[2].handoff.revision, 2)
      assert.notEqual(after.tasks[2].output, first.output)
      assert.equal(after.tasks[2].handoff.dependencies[0].file, receipt)
      await p.locator('.office-pin[data-task="T-01"]').getByText('沿用 v1', { exact: true }).waitFor()
      await p.getByRole('dialog').waitFor({ state: 'hidden' })
      await p.getByText('已启动 2 项，沿用 1 项交付', { exact: true }).waitFor({ state: 'hidden' })
      await snap('office-reworked')
      await click('交接回放')
      await p.locator('.office-review').getByText('当前', { exact: true }).waitFor()
      assert.match(await p.locator('.office-file').innerText(), /在途核查\.md\s*·\s*v2$/)
      assert.equal(await replayInput.innerText(), '带入全文')
      await click('上一条交接')
      await p.locator('.office-review').getByText('历史', { exact: true }).waitFor()
      assert.equal(await replayInput.count(), 0)
      assert.equal(await p.locator('.office-review button.office-party,.office-route').count(), 0)
      await snap('office-past')
      await p.locator('.office-file').click()
      await p.getByRole('dialog').getByText('历史版本，不能再作为当前任务交付物转发').waitFor()
      await click('完成')
      await click('退出回放')
      await click('记忆')
      await p.getByText('本次已带入', { exact: true }).waitFor()
      await snap('office-receipt')
      await click('概览')
      await size(988, 710)
      await p.locator('.office-pin[data-task="T-03"]').focus()
      await p.keyboard.press('Enter')
      await p.getByRole('dialog', { name: '任务详情', exact: true }).waitFor()
      await p.keyboard.press('Escape')
      await p.waitForFunction(() => document.activeElement?.dataset.task === 'T-03')
      await snap('office-narrow')
      await click('展开办公室')
      await p.locator('.office-pin[data-task="T-01"]').click()
      await p
        .getByRole('dialog', { name: '任务详情', exact: true })
        .getByRole('button', { name: '发消息', exact: true })
        .click()
      await p.locator('.feed .composer textarea').waitFor()
      await p.waitForFunction(() => document.activeElement?.matches('.feed .composer textarea'))
      assert.equal(await p.getByLabel('收件人', { exact: true }).inputValue(), 'T-01')
      assert.deepEqual(warnings, [])
    },
    { graphics: true },
  )
  await launch(
    async (p, size, snap) => {
      await size(1500, 938)
      await button(p, '验收本次交付').waitFor()
      await button(p, '记忆').click()
      assert.equal(await p.getByLabel('任务记忆', { exact: true }).inputValue(), note)
      await p.getByText('本次已带入', { exact: true }).waitFor()
      const editor = p.getByLabel('任务记忆', { exact: true })
      await editor.fill('新草稿，尚未确认')
      await p.getByText('未保存，仍使用原记忆', { exact: true }).waitFor()
      assert.equal((await last()).memory.text, note)
      await editor.fill(note)
      await p.getByText('本次已带入', { exact: true }).waitFor()
      await button(p, '忘记这条记忆').click()
      await button(p, '确认忘记').click()
      await p.waitForFunction(
        async () => !(await window.jagent.call('board', { id: 'office' })).board.tasks[2].memory,
      )
      await button(p, '概览').click()
      await button(p, '验收本次交付').click()
      await p.locator('.progress-head b').getByText('协作完成', { exact: true }).waitFor()
      assert.equal((await last()).status, 'done')
      const { board, important } = await handoffSample({ create, command, request })
      const receipt = board.tasks[2].handoff
      assert.equal(receipt.messages.length, 24)
      assert.equal(receipt.memory.length, 8)
      assert.equal(receipt.omitted, 5)
      assert.ok(receipt.memory.includes(important))
      assert.ok(receipt.beforeChars > receipt.afterChars)
      assert.equal(receipt.memoryId, board.tasks[2].memory.id)
      await p.emulateMedia({ reducedMotion: 'reduce' })
      await p.reload()
      await p.locator('aside.rail .thread').filter({ hasText: '交接压缩演练' }).first().click()
      await p.locator('.taskBanner h2').getByText('交接复核', { exact: true }).waitFor()
      await open(p)
      await button(p, '记忆').click()
      await p.getByText('本次已带入', { exact: true }).waitFor()
      await p
        .locator('.memory-budget')
        .getByText('原文 24 条，摘录 8 条，未带入 5 条', { exact: true })
        .waitFor()
      await snap('office-compressed')
      const source = p.locator('.memory-panel details').filter({ hasText: important + ' · 查看摘录来源' })
      await source.locator('summary').click()
      await source
        .locator('p')
        .getByText('冻结库存不可计入。只做核对，不提交采购申请。', { exact: true })
        .waitFor()
      assert.equal(await p.locator('.memory-panel details').count(), 32)
      console.log(
        'PASS · dispatch input',
        receipt.beforeChars,
        '→',
        receipt.afterChars,
        '· owner direction',
        important,
      )
      await p.addInitScript(() => {
        const original = HTMLCanvasElement.prototype.getContext
        HTMLCanvasElement.prototype.getContext = function (id, ...args) {
          return id === 'webgl2' ? null : original.call(this, id, ...args)
        }
      })
      await p.reload()
      await open(p)
      await p.locator('.office-stage[data-renderer="still"] > img').waitFor()
      await p.waitForFunction(() => document.querySelector('.office-stage > img')?.naturalWidth > 800)
      await snap('office-fallback')
      await p.locator('.office-pin[data-task="T-01"]').click()
      await p.locator('.taskBanner h2').getByText('盘点库存', { exact: true }).waitFor()
      const many = await create('many', '七人协作', 'retail')
      const spec = many.board.tasks[0].spec
      for (let i = many.board.tasks.length; i < 7; i++)
        await command('many', 'assign', {
          spec: { ...spec, title: '核对回执 ' + (i + 1), deps: i === 6 ? ['T-05'] : [] },
          confirmed: true,
        })
      await command('many', 'accept', { task: 'T-05' })
      await p.waitForFunction(async () => {
        const { board } = await window.jagent.call('board', { id: 'many' })
        return board.messages.some((m) => m.kind === 'delivery' && m.from.id === 'T-05' && m.to === 'T-07')
      })
      const original = (await request('/boards/many')).board
      await p.reload()
      await p.locator('aside.rail .thread').filter({ hasText: '七人协作' }).first().click()
      await p.locator('.ledger-row').filter({ hasText: '核对回执 7' }).waitFor()
      assert.equal(await p.locator('.team-session .graphArea').count(), 1, 'old board must unmount on switch')
      await button(p, '办公室').click()
      const taskOne = p.locator('aside.rail .member[title^="T-01"]')
      await taskOne.click()
      await p.locator('.office-pin[data-task="T-01"]').waitFor()
      assert.equal(await p.locator('.office-pin').count(), 6)
      await snap('office-six')
      await button(p, '下一组工位').click()
      await p.locator('.office-pin[data-task="T-07"]').waitFor()
      assert.equal(await p.locator('.office-pin').count(), 1)
      const trigger = button(p, '交接回放')
      const participants = () =>
        p.locator('.office-pin.receiving').evaluateAll((pins) => pins.map((pin) => pin.dataset.task))
      const slider = p.getByRole('slider', { name: '交接进度' })
      await trigger.click()
      await p.locator('.office-path[data-from="T-05"][data-to="T-07"][d^="M"]').waitFor()
      assert.deepEqual(await participants(), ['T-05', 'T-07'])
      const sender = p.getByRole('button', { name: /^查看发送方.*T-05.*核对回执 5/ })
      const target = p.getByRole('button', { name: /^查看接收方.*T-07.*核对回执 7/ })
      await sender.waitFor()
      await target.waitFor()
      await snap('office-cross-static')
      await slider.press('ArrowLeft')
      assert.deepEqual(await participants(), ['T-02', 'T-04'])
      await slider.press('End')
      assert.match(await slider.getAttribute('aria-valuetext'), /T-05 发给 T-07.*v1/)
      await slider.press('Escape')
      assert(await trigger.evaluate((el) => el === document.activeElement))
      assert.deepEqual(
        await p.locator('.office-pin').evaluateAll((pins) => pins.map((pin) => pin.dataset.task)),
        ['T-07'],
      )
      await size(988, 710)
      await trigger.click()
      await sender.focus()
      await p.keyboard.press('Enter')
      const drawer = p.getByRole('dialog', { name: '任务详情', exact: true })
      await drawer.getByText('核对回执 5', { exact: true }).first().waitFor()
      await p.keyboard.press('Escape')
      await p.waitForFunction(() =>
        document.activeElement?.getAttribute('aria-label')?.startsWith('查看发送方'),
      )
      await snap('office-cross-narrow')
      const fits = await p.locator('.office-review').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)
      assert(fits)
      await target.click()
      await drawer.getByText('核对回执 7', { exact: true }).first().waitFor()
      await p.keyboard.press('Escape')
      await size(1500, 938)
      await taskOne.click()
      await p.locator('.office-pin[data-task="T-01"][aria-pressed="true"]').waitFor()
      assert.equal(await p.locator('.office-review').count(), 0)
      assert.deepEqual((await request('/boards/many')).board, original)
      console.log(
        'PASS · cross-page delivery, same worker on two assignments, keyboard inspection, return to original group, no mutation',
      )
      console.log('PASS · forced WebGL fallback and seven-task pagination')
      const step = original.messages.find(
        (m) => m.from.id === 'T-05' && m.to === 'T-07' && m.kind === 'delivery',
      )
      await size(988, 710)
      await trigger.click()
      await button(p, '查看交接消息 ' + step.id).press('Enter')
      const post = p.locator('article#' + step.id)
      await post.waitFor()
      assert.ok(await post.evaluate((el) => el === document.activeElement))
      await snap('office-origin-narrow')
      await button(p, '在办公室回放 ' + step.id).click()
      await slider.waitFor()
      assert.deepEqual(await participants(), ['T-05', 'T-07'])
      assert.ok(await slider.evaluate((el) => el === document.activeElement))
      await p.locator('.office-stage[data-renderer="still"]').waitFor()
      await p.keyboard.press('Escape')
      await button(p, '收起通信中心').click()
      await p.locator('.ledger-row').first().waitFor()
      await button(p, '办公室').click()
      assert.equal(
        await p.locator('.office-review').count(),
        0,
        'opening the office independently must not repeat a previous jump',
      )
      assert.deepEqual((await request('/boards/many')).board, original)
      console.log('PASS · original message round-trip across pages, narrow static renderer, one-time jump')
      await size(1500, 938)
      await button(p, '展开通信中心').click()
      await button(p, '在办公室回放 ' + step.id).click()
      await slider.waitFor()
      await p.locator('aside.rail .thread').filter({ hasText: '到货核查' }).first().click()
      await p.locator('[data-node="T-03"]').waitFor()
      await button(p, '办公室').click()
      await p.locator('.office-stage[data-renderer="still"]').waitFor()
      assert.equal(await slider.count(), 0)
      assert.equal(await p.locator('.office-pin').count(), 3)
      console.log('PASS · switching boards clears the pending office link, including reused message IDs')

      const { session, code } = await historySample(request)
      const { messages } = await request('/sessions/' + session)
      assert.equal(messages.length, 12)
      assert.equal(messages[4].text, code)
      const sizeOf = (m) => m.text.length + m.calls.reduce((sum, c) => sum + c.arguments.length, 0)
      const chars = (list) => list.reduce((sum, m) => sum + sizeOf(m), 0)
      const before = chars(messages.slice(0, 8))
      const after = chars([messages[0], messages[3], messages[4], messages[7]])
      const summary = await showCompaction(p)
      assert.equal(summary.replace(/[^0-9→]/g, ''), before + '→' + after)
      assert.ok(after < before)
      await snap('office-history')
      console.log('PASS · conversation history', summary, '· all twelve original messages are intact')
      await p.keyboard.press('Escape')
      await p.getByRole('dialog').waitFor({ state: 'hidden' })
      await p.getByRole('button', { name: /^已保存会话/ }).click()
      await p.getByLabel('查找已保存会话').fill('不会命中的标题')
      assert.equal(await showCompaction(p), summary)
      await p.keyboard.press('Escape')
      await p.getByRole('dialog').waitFor({ state: 'hidden' })
      await button(p, '收起侧栏').click()
      await showSampleBoard(p, '交接压缩演练')
      await open(p)
      assert.equal(await p.locator('aside.rail').count(), 0)
      await size(860, 600)
      await showSampleBoard(p, '到货核查')
      await open(p)
      assert.equal(await showCompaction(p), summary)
      await p.keyboard.press('Escape')
      await p.getByRole('dialog').waitFor({ state: 'hidden' })
      assert.equal(await p.locator('aside.rail').count(), 0)
      console.log('PASS · sample navigation with a collapsed rail and the compact drawer')
    },
    { graphics: true },
  )
})
assert.deepEqual(errors, [])
console.log('PASS · Office selection, local review, task memory and restart')
