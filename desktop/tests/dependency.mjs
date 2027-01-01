import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { withBoards, errors } from './board-window.mjs'

await withBoards(async ({ launch, create, command, request }) => {
  const id = 'sources'
  await create(id, '原件交接核查')
  const send = (type, input) => command(id, type, input)
  const read = async () => (await request('/boards/' + id)).board
  for (const [agent, title, deps] of [
    ['lumen', '逐项核对库存', []],
    ['vega', '逐项核对采购', []],
    ['iris', '核对两份证据', ['T-01', 'T-02']],
  ]) {
    const long = !deps.length
    const goal = long
      ? Array.from(
          { length: 215 },
          (_, i) => title + ' · 批次-' + (i + 1) + ' 冻结数量待核实，记录单号和日期。',
        ).join('\n')
      : '根据两份交接材料，给出复核建议。'
    const prompt = long
      ? Array.from({ length: 12 }, (_, i) => '第' + (i + 1) + '区 · 请按下列清单逐项核对\n{{goal}}').join(
          '\n',
        )
      : '请{{goal}}'
    await send('assign', {
      spec: {
        title,
        agent,
        goal,
        prompt,
        deps,
        tools: [],
        skills: [],
        context: [],
        model: 'offline',
        channel: 'team',
        recipients: [],
        reviewer: long ? 'none' : 'me',
        format: 'markdown',
        maxCalls: 2,
        deadline: 2,
        onError: 'pause',
      },
    })
  }
  for (const [task, status] of [
    ['T-01', 'done'],
    ['T-02', 'done'],
    ['T-03', 'review'],
  ]) {
    await send('accept', { task })
    const end = Date.now() + 12000
    while (true) {
      const t = (await read()).tasks.find((t) => t.id === task)
      if (t.status === status) break
      if (Date.now() >= end || t.status === 'failed') throw Error(t.status + ' ' + t.summary.slice(0, 120))
      await delay(100)
    }
  }
  const board = await read()
  const receipt = board.tasks[2].handoff
  const refs = receipt.dependencies
  console.log(
    'file lengths',
    board.files.map((f) => f.text.length),
    'task input',
    receipt.beforeChars,
    receipt.afterChars,
    'refs',
    refs,
  )
  assert.equal(refs.length, 2)
  assert.ok(refs.every((r) => r.excerpt))
  const raw = board.files.find((f) => f.id === refs[0].file)
  await launch(async (p, size, capture, app) => {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
    )
    const button = (name) => p.getByRole('button', { name, exact: true })
    await size(1366, 840)
    await p.locator('[data-node="T-03"]').click()
    await button('记忆').click()
    const source = p.locator('.memory-source').first()
    await source.click()
    const dialog = p.getByRole('dialog', { name: raw.title, exact: true })
    await dialog.waitFor()

    const cut = refs[0].cut
    const excerpt = raw.text.slice(0, cut.prefixEnd) + cut.marker + raw.text.slice(cut.suffixStart)
    const shown = dialog.locator('.file-comparison pre')
    const verifyStart = async () => {
      const first = await shown.locator('mark').evaluate((mark) => {
        const view = mark.parentElement.getBoundingClientRect()
        return Array.from(mark.getClientRects()).find((line) => line.width > 0).top - view.top
      })
      console.log('first visible cut line at', first)
      assert.ok(first >= 0 && first < 180, 'cut start y=' + first)
    }
    // Intercept only this hidden renderer. Do not replace the operating system clipboard.
    await p.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(text) {
            window.testCopy = text
          },
        },
      }),
    )
    const copied = async (name, expected) => {
      await button(name).click()
      assert.ok((await p.evaluate(() => window.testCopy)) === expected, name + ' changed the expected text')
    }
    assert.equal(await button('任务摘录').getAttribute('aria-pressed'), 'true')
    await dialog.getByText('分隔标记取自启动输入', { exact: true }).waitFor()
    assert.ok((await shown.textContent()) === excerpt)
    assert.equal(await shown.locator('mark').textContent(), cut.marker)
    await verifyStart()
    await capture('dependency-excerpt')
    await copied('复制摘录', excerpt)
    await button('完整原件').click()
    await dialog.getByText('高亮部分已从启动输入中省略', { exact: true }).waitFor()
    assert.ok((await shown.textContent()) === raw.text)
    assert.ok((await shown.locator('mark').textContent()) === raw.text.slice(cut.prefixEnd, cut.suffixStart))
    await verifyStart()
    await shown.evaluate((box) => {
      box.scrollTop = 0
    })
    await button('定位省略处').click()
    await verifyStart()
    await copied('复制原件', raw.text)
    assert.deepEqual(await read(), board)
    console.log(
      'PASS · exact file excerpt and original, correct clipboard text and start of the omitted span',
    )
    await size(984, 710)
    await capture('dependency-original')
    assert.ok(
      await dialog.evaluate(
        (el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().height <= innerHeight,
      ),
    )
    await button('任务摘录').click()
    assert.ok((await shown.textContent()) === excerpt)
    await verifyStart()
    await button('完成').click()
    await size(1366, 840)
    await button('办公室').click()
    await p.locator('.office-stage[data-renderer]').waitFor()
    await button('交接回放').click()
    const panel = p.locator('.office-review')
    const file = panel.locator('.office-file')
    await panel.getByText('带入摘录', { exact: true }).waitFor()
    assert.match(await file.getAttribute('aria-label'), /T-03 启动时带入摘录，对照摘录与原件/)
    assert.match(await panel.getByRole('slider').getAttribute('aria-valuetext'), /T-02 发给 T-03.*带入摘录/)
    await button('上一条交接').click()
    assert.ok((await file.innerText()).includes(raw.title))
    await p.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    )
    await capture('office-file-input')
    await size(984, 710)
    await panel.getByText('带入摘录', { exact: true }).waitFor()
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await capture('office-file-small')
    await file.press('Enter')
    await dialog.waitFor()
    assert.ok((await shown.textContent()) === excerpt)
    await copied('复制摘录', excerpt)
    await button('完整原件').click()
    assert.ok((await shown.textContent()) === raw.text)
    await button('任务摘录').click()
    assert.deepEqual(await read(), board)
    console.log(
      'PASS · office replay opens the exact recipient excerpt, including after stepping to another sender',
    )
    const after = await send('assign', {
      task: 'T-01',
      spec: { ...board.tasks[0].spec, goal: '改查次日出库量。' },
      confirmed: true,
    })
    await button('查看原件').waitFor()
    assert.equal(await dialog.locator('pre').count(), 0)
    assert.equal(await button('复制摘录').count(), 0)
    assert.equal(await button('复制原件').count(), 0)
    await capture('dependency-unavailable')
    await button('查看原件').click()
    assert.ok((await dialog.locator('pre').first().textContent()) === raw.text)
    assert.equal(await button('任务摘录').count(), 0)
    assert.equal(await button('复制内容').count(), 1)
    assert.deepEqual(await read(), after.board)
    assert.deepEqual(errors, [])
    console.log(
      'PASS · assignment change withdraws the stale receipt, no implicit switch to copying the full file',
    )
  })
})

await withBoards(async ({ launch, bound, request }) => {
  await bound('stock', '到货核查', 'stock-review', '按华东仓 14 天需求核对现货与在途量，给出补货建议。')
  await launch(async (p, size, capture, app) => {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
    )
    const button = (name) => p.getByRole('button', { name, exact: true })
    await size(1366, 840)
    await button('验收本次交付').waitFor()
    await p.evaluate(() =>
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          async writeText(text) {
            window.testCopy = text
          },
        },
      }),
    )
    const board = (await request('/boards/stock')).board
    const ref = board.tasks[2].handoff.dependencies.find((r) => r.task === 'T-02')
    const file = board.files.find((f) => f.id === ref.file)
    assert.equal(ref.excerpt, false)
    await p.locator('[data-node="T-03"]').click()
    await button('记忆').click()
    await p.locator('.memory-source').filter({ hasText: '在途核查' }).click()
    const dialog = p.getByRole('dialog', { name: file.title, exact: true })
    await dialog.waitFor()
    const copy = dialog.getByRole('button', { name: /^复制/ })
    assert.equal(await copy.innerText(), '复制摘要')
    const summary = await dialog.locator('pre').first().textContent()
    assert.ok(summary !== file.text)
    await copy.click()
    assert.equal(await p.evaluate(() => window.testCopy), summary)
    await dialog.getByText('原始交付数据', { exact: true }).click()
    assert.equal(await copy.innerText(), '复制原件')
    assert.ok((await dialog.locator('pre').last().textContent()) === file.text)
    await copy.click()
    const pasted = await p.evaluate(() => window.testCopy)
    console.log(
      'displayed raw',
      file.text.length,
      'copied',
      pasted.length,
      'JSON fields preserved?',
      pasted === file.text,
    )
    await capture('business-copy')
    await dialog.getByText('业务摘要', { exact: true }).click()
    assert.equal(await dialog.locator('pre').textContent(), summary)
    await copy.click()
    assert.equal(await p.evaluate(() => window.testCopy), summary)
    assert.deepEqual((await request('/boards/stock')).board, board)
    assert.deepEqual(errors, [])
    assert.equal(pasted, file.text)
  })
})
