import assert from 'node:assert/strict'
import { withBoards, errors } from './board-window.mjs'
import { handoffSample } from './office-sample.mjs'
await withBoards(async ({ launch, create, command, request }) => {
  const critical = '退货区的 18 件暂不计入现货。'
  const longNote = '第三方退回的商品按质检时间单独复核。'
  const sample = async (id, type, input) => {
    if (type === 'post' && input?.kind === 'broadcast') {
      if (input.text.startsWith('演练巡检记录 · A01')) input = { ...input, text: critical }
      if (input.text.startsWith('演练巡检记录 · A06'))
        input = {
          ...input,
          to: 'T-03',
          kind: 'question',
          text: '先核对登记人。'.repeat(30) + '\n' + longNote + '\n' + '再对照库存。'.repeat(32),
        }
    }
    return command(id, type, input)
  }
  const { board } = await handoffSample({ command: sample, create, request })
  const snapshot = async () => (await request('/boards/' + board.id)).board
  const task = board.tasks[2],
    receipt = task.handoff
  const missing = board.messages.find((m) => m.text === critical)
  const shortened = board.messages.find((m) => m.text.includes(longNote))
  console.log('omitted', missing.id, missing.from, 'shortened', shortened.id, 'saved note', task.memory.text)
  assert.ok(receipt.omittedMessages.includes(missing.id))
  assert.ok(receipt.memory.includes(shortened.id))
  assert.equal(missing.from.id, 'me')
  assert.equal(shortened.kind, 'question')
  assert.equal(shortened.from.id, 'me')
  assert.ok(!task.memory.text.includes(critical))
  await launch(async (p, size, capture, app) => {
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
    )
    const button = (name) => p.getByRole('button', { name, exact: true })
    await size(1366, 840)
    await p.locator('[data-node="T-03"]').click()
    await button('记忆').click()
    const panel = p.locator('.memory-panel')
    const field = panel.locator('#task-memory')
    const pending = task.memory.text + '\n别删掉现有草稿。'
    await field.fill(pending)
    const openMissing = async () => {
      const expand = panel.locator('.handoff-skipped [aria-expanded]')
      if ((await expand.getAttribute('aria-expanded')) === 'false') await expand.click()
      const item = panel.locator('.handoff-post').filter({ hasText: missing.id + ' · 未带入' })
      if ((await item.getAttribute('open')) === null) await item.locator('summary').click()
      await item.evaluate((node) => node.scrollIntoView({ block: 'center' }))
      return item
    }
    const item = await openMissing()
    assert.equal(await item.locator('.handoff-original').textContent(), critical)
    assert.equal(await field.inputValue(), pending)
    const add = (source) => source.getByRole('button', { name: '补到记忆草稿', exact: true })
    const quoted = pending + '\n[' + missing.id + '] ' + critical
    await capture('memory-quote-source')
    await add(item).click()
    assert.equal(await field.inputValue(), quoted)
    assert.ok(await field.evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
    assert.ok(await field.evaluate((el) => el === document.activeElement))
    assert.deepEqual(await snapshot(), board)
    await capture('memory-quote-draft')
    const undo = button('撤回本次补充')
    await undo.click()
    assert.equal(await field.inputValue(), pending)
    await add(item).press('Enter')
    assert.equal(await field.inputValue(), quoted)
    await add(item).click()
    assert.equal(await field.inputValue(), quoted)
    assert.deepEqual(await snapshot(), board)
    console.log(
      'PASS · append and undo preserve existing draft, repeated click does not duplicate, board untouched',
    )

    const source = panel.locator('.handoff-post').filter({ hasText: shortened.id + ' · 查看摘录来源' })
    await source.locator('summary').click()
    const body = source.locator('.handoff-original')
    assert.ok((await body.locator('mark').textContent()).includes(longNote))
    const range = async () =>
      body.locator('mark').evaluate((node, sentence) => {
        const i = node.textContent.indexOf(sentence)
        const range = new Range()
        range.setStart(node.firstChild, i)
        range.setEnd(node.firstChild, i + sentence.length)
        const selection = getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
        return selection.toString()
      }, longNote)
    assert.equal(await range(), longNote)
    await add(source).click()
    const combined = quoted + '\n[' + shortened.id + '] ' + longNote
    assert.equal(await field.inputValue(), combined)
    assert.deepEqual(await snapshot(), board)
    await undo.click()
    assert.equal(await field.inputValue(), quoted)
    await add(source).press('Enter')
    const picker = p.getByRole('textbox', { name: '从 ' + shortened.id + ' 选取原文' })
    await picker.waitFor()
    const confirm = button('补入所选文字')
    assert.ok(await confirm.isDisabled())
    await picker.press('Control+a')
    assert.ok(await confirm.isDisabled())
    assert.equal(await field.inputValue(), quoted)
    const start = shortened.text.indexOf(longNote)
    await picker.evaluate((el, [a, b]) => el.setSelectionRange(a, b), [start, start + longNote.length])
    const preview = source.locator('.quote-preview')
    await preview.waitFor()
    assert.equal(await preview.textContent(), longNote)
    assert.equal(await confirm.isDisabled(), false)
    await source.locator('.quote-picker').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    assert.ok(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await capture('memory-quote-pick')
    await confirm.press('Enter')
    assert.equal(await field.inputValue(), combined)
    assert.deepEqual(await snapshot(), board)
    console.log(
      'PASS · selected original only, no truncation of overlong quotes, keyboard selection and attribution',
    )
    await command(board.id, 'taskMemory', {
      task: task.id,
      revision: task.revision,
      text: '另一窗口已经复核。',
    })
    await panel.getByText('任务记忆已在别处更新').waitFor()
    assert.ok(await button('保存记忆').isDisabled())
    assert.equal(await field.inputValue(), combined)
    assert.equal(await undo.count(), 0)
    assert.equal(await add(source).count(), 0)
    await capture('memory-quote-conflict')
    await button('保留我的草稿').click()
    await button('保存记忆').click()
    await panel.getByText('下次执行时带入').waitFor()
    const committed = (await snapshot()).tasks[2]
    assert.equal(committed.memory.text, combined)
    assert.equal(committed.handoff.memoryId, task.memory.id)
    assert.notEqual(committed.memory.id, task.memory.id)
    await command(board.id, 'review', {
      task: task.id,
      file: task.output,
      verdict: 'return',
      feedback: '请按复查过的备注重新计算。',
    })
    await command(board.id, 'resume', { task: task.id })
    await panel.getByText('本次已带入').waitFor()
    const next = (await snapshot()).tasks[2]
    assert.equal(next.handoff.memoryId, committed.memory.id)
    assert.notEqual(next.run, task.run)
    assert.equal(next.memory.text, combined)
    assert.deepEqual(errors, [])
    console.log('PASS · concurrent edit guarded, explicit save changes only the next run and its receipt')
  })
})
