import assert from 'node:assert/strict'
import { withBoards, errors } from './board-window.mjs'
// Keep the Java fixture running. Drop only the board stream through the same IPC
// notification that the desktop uses when the connection is lost.
async function trackStream(app, p) {
  const fail = await app.evaluateHandle(({ ipcMain, BrowserWindow }) => {
    const wc = BrowserWindow.getAllWindows()[0].webContents
    wc.setBackgroundThrottling(false)
    let subscription
    ipcMain.on('jagent:watch', (event, key, topic) => {
      if (event.sender === wc && topic === 'boards') subscription = key
    })
    return () => {
      if (!subscription) throw Error('missing board subscription')
      wc.send('jagent:notice', subscription, { error: '服务暂时不可用' })
    }
  })
  await p.reload({ waitUntil: 'domcontentloaded' })
  await p.locator('.shell').waitFor()
  return async () => {
    await fail.evaluate((drop) => drop())
    const reconnect = p.getByRole('button', { name: '重新连接', exact: true })
    await reconnect.waitFor()
    return reconnect
  }
}
await withBoards(async ({ launch, command, request, bound }) => {
  await bound('office', '到货核查', 'stock-review', '按华东仓 14 天需求核对现货与在途量，给出补货建议。')
  await launch(async (p, size, capture, app) => {
    const interrupt = await trackStream(app, p)
    await size(1366, 840)
    const button = (name) => p.getByRole('button', { name, exact: true })
    await button('验收本次交付').waitFor()
    const original = await request('/boards/office')
    const task = p.locator('[data-node="T-03"]')
    await task.click()
    await button('记忆').click()
    const editor = p.getByLabel('任务记忆', { exact: true })
    const msg = p.getByLabel('消息内容', { exact: true })
    const note = '只按华东仓盘点时间，附批次编号。'
    const draft = '这条回复还没发出去。'
    await editor.fill(note)
    const field = (name) => p.getByLabel(name, { exact: true })
    const target = field('收件人')
    await msg.fill('给协调人的私信。')
    await target.selectOption('T-03')
    await msg.fill(draft)
    await button('添加交付物').click()
    const file = original.board.tasks[0].output
    await field('选择交付物').selectOption(file)
    const guarded = () =>
      p.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
    assert.equal(await guarded(), true)
    const previous = await p.locator('.shell').elementHandle()
    await interrupt()
    const remote = '财务已确认收货日期。'
    const changed = await command('office', 'taskMemory', { task: 'T-03', revision: 1, text: remote })
    // Activate immediately. Hidden Electron can take two animation frames longer
    // than the two-second automatic retry, which removes the button.
    await button('重新连接').evaluate((button) => button.click())
    await previous.waitForElementState('hidden')
    await p.locator('.memory-conflict').getByText(remote, { exact: true }).waitFor()
    assert.equal(await editor.inputValue(), note)
    assert.ok(await button('保存记忆').isDisabled())
    assert.equal(await target.inputValue(), 'T-03')
    assert.equal(await field('选择交付物').inputValue(), file)
    assert.equal(await msg.inputValue(), draft)
    assert.equal(await guarded(), true)
    await capture('reconnect-edits')
    await target.selectOption('atlas')
    assert.equal(await msg.inputValue(), '给协调人的私信。')
    assert.equal(await field('选择交付物').count(), 0)
    assert.deepEqual((await request('/boards/office')).board, changed.board)
    const storage = await p.evaluate(() => JSON.stringify([localStorage, sessionStorage]))
    assert.ok(!storage.includes(draft) && !storage.includes(note))
    console.log(
      'PASS · reconnect restores both recipients, attachment and editor with a new conflict, no storage or remote write',
    )
    // Exercise the renderer lock boundary without logging in or out of any real account.
    const shell = await p.locator('.shell').elementHandle()
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.send('account:locked'),
    )
    await shell.waitForElementState('hidden')
    await button('验收本次交付').waitFor()
    await task.click()
    await button('记忆').click()
    assert.equal(await editor.inputValue(), remote)
    assert.equal(await msg.inputValue(), '')
    await target.selectOption('T-03')
    assert.equal(await msg.inputValue(), '')
    assert.equal(await field('选择交付物').count(), 0)
    assert.equal(await guarded(), false)
    assert.deepEqual((await request('/boards/office')).board, changed.board)
    console.log('PASS · a lock discards unsent work and preserves only the committed note')
    await editor.fill(note)
    await target.selectOption('T-03')
    await msg.fill(draft)
    await interrupt()
    const afterRetry = await command('office', 'taskMemory', {
      task: 'T-03',
      revision: 1,
      text: '自动重试期间的新备注。',
    })
    await button('重新连接').waitFor({ state: 'detached' })
    await p.locator('.memory-conflict').getByText('自动重试期间的新备注。', { exact: true }).waitFor()
    assert.equal(await editor.inputValue(), note)
    assert.equal(await msg.inputValue(), draft)
    assert.deepEqual((await request('/boards/office')).board, afterRetry.board)
    console.log('PASS · an automatic resubscription keeps both drafts and compares against a fresh note')
    // The headless host acknowledges the native guard automatically.
    const event = await app.evaluate(({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents
      return new Promise((resolve) => {
        let guarded = false
        wc.once('will-prevent-unload', () => {
          guarded = true
        })
        wc.once('did-finish-load', () => resolve(guarded))
        wc.reload()
      })
    })
    console.log('real webContents reload triggered will-prevent-unload', event)
    assert.equal(event, true)
    await button('验收本次交付').waitFor()
    assert.equal(await guarded(), false)
    assert.equal(await msg.inputValue(), '')
    await button('记忆').click()
    assert.equal(await editor.inputValue(), '自动重试期间的新备注。')
  })
})

await withBoards(async ({ launch, command, request, create }) => {
  const snapshot = async () => (await request('/boards/many')).board
  const many = await create('many', '六人协作', 'retail')
  const spec = many.board.tasks[0].spec
  for (let i = many.board.tasks.length; i < 6; i++)
    await command('many', 'assign', {
      spec: { ...spec, title: '核对回执 ' + (i + 1), deps: i === 5 ? ['T-05'] : [] },
      confirmed: true,
    })
  await command('many', 'accept', { task: 'T-05' })
  for (let i = 0; i < 100; i++) {
    const state = await snapshot()
    if (state.tasks[4].status === 'done') break
    await new Promise((r) => setTimeout(r, 100))
  }
  const state = await snapshot()
  const row = state.messages.find((m) => m.from.id === 'T-05' && m.to === 'T-06')
  assert.ok(row?.file)
  await launch(async (p, size, capture, app) => {
    const interrupt = await trackStream(app, p)
    const button = (name) => p.getByRole('button', { name, exact: true })
    const field = (name) => p.getByLabel(name, { exact: true })
    const inbox = field('消息内容'),
      target = field('收件人')
    await size(1280, 800)
    await p.locator('[data-node="T-05"]').click()
    await button('记忆').click()
    const memory = field('任务记忆')
    const note = '只在原盘点任务中核对封签。'
    const draft = '核对之前不要发布。'
    await memory.fill(note)
    const message = p.locator('.feedRow').filter({ hasText: '核对回执 5.txt' }).first()
    await message.locator('button[aria-label^="回复"]').click()
    await inbox.fill(draft)
    await button('添加交付物').click()
    await field('选择交付物').selectOption(row.file)
    const previous = await p.locator('.shell').elementHandle()
    await interrupt()
    const result = await command('many', 'assign', {
      task: 'T-05',
      spec: { ...many.board.tasks[1].spec, title: '核对本周培训费' },
      confirmed: true,
    })
    await button('重新连接').evaluate((button) => button.click())
    await previous.waitForElementState('hidden')
    await p.locator('.memory-draft summary').click()
    assert.equal(await memory.inputValue(), '')
    assert.equal(await p.locator('.memory-draft p').innerText(), note)
    assert.equal(await inbox.inputValue(), draft)
    assert.equal(await inbox.evaluate((el) => el.readOnly), true)
    assert.equal(await field('选择交付物').count(), 0)
    const bar = await p.locator('.comm-foot').innerText()
    assert.ok(
      bar.includes('T-05 v1') && bar.includes('回复 ' + row.id) && bar.includes('原附件 ' + row.file),
      bar,
    )
    assert.ok(await p.locator('.composer [aria-label="发送消息"]').isDisabled())
    await capture('reconnect-past')
    const guard = () =>
      p.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
    const discardMessage = p.locator('.comm-foot').getByRole('button', { name: '丢弃旧草稿' })
    assert.equal(await guard(), true)
    await discardMessage.click()
    const modal = p.getByRole('dialog')
    await modal.getByText(/T-05 v1.*回复/).waitFor()
    await p.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
    assert.equal(await inbox.inputValue(), draft)
    await discardMessage.click()
    await button('确认丢弃').click()
    assert.equal(await inbox.inputValue(), '')
    assert.equal(await p.locator('.memory-draft p').innerText(), note)
    assert.equal(await guard(), true)
    await p.locator('.memory-draft').getByRole('button', { name: '丢弃旧草稿' }).click()
    await modal.getByText(/T-05 v1.*任务记忆/).waitFor()
    await button('确认丢弃').click()
    assert.equal(await p.locator('.memory-draft').count(), 0)
    assert.equal(await guard(), false)
    console.log(
      'PASS · Esc preserves an old draft, discarding one never clears its sibling, last discard releases the close guard',
    )
    await target.selectOption('T-05')
    assert.equal(await inbox.inputValue(), '')
    assert.equal(await field('选择交付物').count(), 0)
    assert.deepEqual(await snapshot(), result.board)
    assert.deepEqual(errors, [])
    console.log(
      'PASS · reconnect after reassignment keeps the old note, reply and file read-only with original addresses',
    )
  })
})

for (const clear of [false, true]) {
  await withBoards(async ({ launch, command, create, request }) => {
    const { board } = await create('sales', '核查交付', 'retail')
    await launch(async (p, size, capture, app) => {
      const interrupt = await trackStream(app, p)
      await size(1280, 800)
      const button = (name) => p.getByRole('button', { name, exact: true })
      const field = (name) => p.getByLabel(name, { exact: true })
      const target = field('收件人')
      const inbox = field('消息内容')
      await target.selectOption('all')
      if (clear) {
        await inbox.fill('临时广播，重写。')
        await inbox.fill('')
      } else {
        await button('查看广播名单').click()
        await p.getByRole('dialog').waitFor()
        await p.keyboard.press('Escape')
        await p.getByRole('dialog').waitFor({ state: 'hidden' })
      }
      const guarded = () =>
        p.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
      assert.equal(await guarded(), false)
      const previous = await p.locator('.shell').elementHandle()
      const reconnect = await interrupt()
      const after = await command('sales', 'assign', {
        spec: { ...board.tasks[0].spec, title: '断流期间的新同事' },
        confirmed: true,
      })
      await reconnect.evaluate((el) => el.click())
      await previous.waitForElementState('hidden')
      await target.waitFor()
      assert.equal(await guarded(), false)
      await target.selectOption('all')
      await inbox.fill('刚才核对的名单还有效吗？')
      const blocked = await button('发送消息').isDisabled()
      await inbox.press('Enter')
      if (!blocked)
        await p.locator('.feedRow').filter({ hasText: '刚才核对的名单还有效吗？' }).first().waitFor()
      const current = (await request('/boards/sales')).board
      console.log({ clear, blocked, newPosts: current.messages.length - after.board.messages.length })
      assert.ok(blocked)
      assert.deepEqual(current, after.board)
      await button('核对广播名单').click()
      await p.getByRole('dialog').getByText('断流期间的新同事', { exact: true }).waitFor()
      await button('确认新名单').click()
      assert.ok(await button('发送消息').isEnabled())
      assert.deepEqual((await request('/boards/sales')).board, after.board)
      console.log(
        'PASS · reconnect retains ' +
          (clear ? 'a cleared broadcast' : 'a preview-only broadcast') +
          ' and requires confirmation before sending',
      )
    })
  })
}

assert.deepEqual(errors, [])
