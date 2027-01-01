import assert from 'node:assert/strict'
import { withBoards, errors } from './board-window.mjs'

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
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
    )
    const button = (name) => p.getByRole('button', { name, exact: true })
    const field = (name) => p.getByLabel(name, { exact: true })
    const inbox = field('消息内容'),
      target = field('收件人')
    const memo = '照原清单查询库存，先不要派单。'
    const direct = '单独给库存核对员的草稿'
    await size(1280, 800)
    await button('通信').click()
    const links = () => p.locator('.threads .cable title').allTextContents()
    assert.ok((await links()).includes('T-05 → T-06'))
    const message = p.locator('.feedRow').filter({ hasText: '核对回执 5.txt' }).first()
    await message.waitFor()
    assert.match(await message.locator('.from-name').innerText(), /T-05/)
    assert.match(await message.locator('.to-name').innerText(), /T-06/)
    await message.locator('button[aria-label^="回复"]').click()
    await inbox.fill('收到原交付，先核对清单')
    await inbox.press('Enter')
    await p.locator('.feedRow').filter({ hasText: '收到原交付，先核对清单' }).first().waitFor()
    await field('筛选历史').selectOption('me')
    await button('展开通信中心').click()
    const link = p.locator('.fullMessage .quoted').first()
    const article = p.locator('article#' + row.id)
    await link.waitFor()
    assert.equal(await article.count(), 0)
    await link.press('Enter')
    await p.waitForFunction((id) => document.activeElement?.id === id, row.id)
    await capture('comm-filter-jump')
    const earliest = state.messages.find(
      (m) => m.kind === 'delivery' && m.from.id === 'T-01' && m.to === 'T-04',
    )
    const origin = p.locator('article#' + earliest.id)
    const channel = p.locator('.channel').filter({ hasText: 'T-04' })
    await channel.click()
    await target.selectOption('atlas')
    const privateMemo = '暂时不要把领料单交给下游。'
    await inbox.fill(privateMemo)
    const beforePlay = await snapshot()
    const show = button('在办公室回放 ' + earliest.id)
    await show.scrollIntoViewIfNeeded()
    await capture('comm-open-transfer')
    await show.press('Enter')
    const slider = p.getByRole('slider', { name: '交接进度' })
    await slider.waitFor()
    assert.ok(await slider.evaluate((el) => el === document.activeElement))
    assert.match(await slider.getAttribute('aria-valuetext'), /第 1 条.*T-01 发给 T-04.*v1/)
    assert.equal(
      await p.locator('.inspector').count(),
      0,
      'the last inspector would offer a decision on an unrelated task',
    )
    await capture('comm-exact-transfer')
    await slider.press('End')
    assert.match(await slider.getAttribute('aria-valuetext'), /T-05 发给 T-06/)
    assert.ok(!beforePlay.tasks.find((task) => task.id === 'T-06').handoff)
    assert.equal(await p.locator('.office-input').innerText(), '仅有交付记录')
    await capture('comm-delivered-only')
    const surface = await p.locator('.office-stage > canvas').boundingBox()
    await p.mouse.move(surface.x + 28, surface.y + surface.height * 0.58)
    await p.mouse.down()
    await p.mouse.move(surface.x + 132, surface.y + surface.height * 0.58 - 29, { steps: 4 })
    await p.mouse.up()
    assert.ok(await slider.evaluate((el) => el === document.activeElement))
    await p.keyboard.press('Escape')
    await origin.waitFor()
    assert.ok(await origin.evaluate((el) => el === document.activeElement))
    assert.ok(await channel.evaluate((el) => el.classList.contains('is-sel')))
    assert.equal(await inbox.inputValue(), privateMemo)
    assert.equal(await target.inputValue(), 'atlas')
    assert.deepEqual(await snapshot(), beforePlay)
    await p.locator('.channel').filter({ hasText: '全部频道' }).click()
    console.log(
      'PASS · exact earlier handoff by ID, Escape returns to original channel and memo after stepping',
    )
    await button('收起通信中心').click()
    await p.locator('.inspector .taskBanner').waitFor()
    await button('通信').click()
    await target.selectOption('T-05')
    await inbox.fill(direct)
    await message.locator('button[aria-label^="回复"]').click()
    assert.match(await p.locator('.reply-bar').first().innerText(), /Lumen.+T-05/)
    await inbox.fill(memo)
    await button('添加交付物').click()
    await field('选择交付物').selectOption(row.file)
    await capture('comm-reply')
    await command('many', 'assign', {
      task: 'T-05',
      spec: { ...many.board.tasks[1].spec, title: '核对本周培训费' },
      confirmed: true,
    })
    await p
      .getByText(/指派 T-05 · 核对本周培训费 · v2/)
      .first()
      .waitFor()
    const changed = await snapshot()
    assert.ok(!(await links()).includes('T-05 → T-06'))
    assert.match(await p.locator('[data-node="T-05"]').innerText(), /1 条消息/)
    assert.equal(await inbox.inputValue(), memo)
    assert.ok(await inbox.evaluate((e) => e.readOnly))
    assert.match(await target.getAttribute('title'), /Lumen.*核对回执 5/)
    assert.match(await p.locator('.comm-foot').innerText(), /Lumen.*T-05/)
    assert.doesNotMatch(await p.locator('.comm-foot').innerText(), /回复 Echo/)
    assert.ok(await button('发送消息').isDisabled())
    assert.equal(await field('选择交付物').count(), 0)
    await inbox.press('Enter')
    await capture('comm-reassigned')
    await message.locator('.from-name').click()
    await article.waitFor()
    assert.match(await article.innerText(), /Lumen.*T-05.*v1/s)
    assert.match(await article.innerText(), /T-06/)
    assert.match(await article.innerText(), /核对回执 5 → 核对回执 6/)
    assert.equal(await article.locator('[aria-label^="回复"]').count(), 0)
    assert.equal(await p.locator('.taskBanner h2').count(), 0)
    await p.waitForFunction((id) => document.activeElement?.id === id, row.id, { timeout: 1800 })
    assert.ok(await article.evaluate((e) => document.activeElement === e))
    await capture('comm-history')
    await button('在办公室回放 ' + row.id).click()
    await p.locator('.office-review').getByText('历史', { exact: true }).waitFor()
    assert.equal(await p.locator('.office-review button.office-party,.office-route').count(), 0)
    assert.match(await p.locator('.office-file').innerText(), /核对回执 5/)
    await capture('comm-past-transfer')
    await p.locator('.office-review').getByText('历史', { exact: true }).click()
    assert.ok(await slider.evaluate((el) => el === document.activeElement))
    await button('返回原消息 ' + row.id).click()
    await article.waitFor()
    assert.equal(await inbox.inputValue(), memo)
    assert.ok(await inbox.evaluate((el) => el.readOnly))
    assert.deepEqual(await snapshot(), changed)
    console.log('PASS · historical delivery opens the original artifact without animating a new assignment')
    await button('写给 Echo · T-05').click()
    assert.equal(await inbox.inputValue(), '')
    assert.equal(await target.inputValue(), 'T-05')
    assert.ok(await inbox.isEditable())
    assert.equal(await field('选择交付物').count(), 0)
    await inbox.fill('请核对培训费。')
    await button('查看旧草稿').click()
    const oldOptions = await target
      .locator('option')
      .evaluateAll((nodes) =>
        nodes.filter((n) => n.textContent.includes('旧草稿')).map((n) => [n.value, n.textContent]),
      )
    assert.equal(oldOptions.length, 2)
    await target.selectOption(oldOptions.find(([, caption]) => !caption.includes(row.id))[0])
    assert.equal(await inbox.inputValue(), direct)
    await button('收起通信中心').click()
    await size(960, 680)
    assert.equal(await inbox.inputValue(), direct)
    await button('选中文字').click()
    assert.equal(await inbox.evaluate((e) => e.value.slice(e.selectionStart, e.selectionEnd)), direct)
    assert.ok(await p.locator('.comm-foot').evaluate((e) => e.scrollWidth <= e.clientWidth))
    await capture('comm-old-narrow')
    await button('写给 Echo · T-05').click()
    assert.equal(await inbox.inputValue(), '请核对培训费。')
    assert.equal((await snapshot()).version, changed.version)
    await button('发送消息').click()
    await p.locator('.feedRow').filter({ hasText: '请核对培训费。' }).waitFor()
    const final = await snapshot()
    const posts = final.messages.slice(changed.messages.length)
    assert.equal(posts.length, 1)
    assert.deepEqual(posts[0].audience, [{ id: 'T-05', agent: 'echo', revision: 2 }])
    assert.equal(posts[0].text, '请核对培训费。')
    assert.equal(posts[0].quote, null)
    assert.equal(posts[0].file, null)
    assert.deepEqual(errors, [])
    console.log(
      'PASS · two Lumen assignments, stale reply and direct draft preserved, historical source, isolated Echo delivery',
    )
    console.log('PASS · filtered keyboard quote jump, live graph excludes previous assignment')

    await size(1280, 800)
    await command('many', 'assign', {
      task: 'T-05',
      spec: { ...spec, title: '周末盘点', reviewer: 'me' },
      confirmed: true,
    })
    await command('many', 'accept', { task: 'T-05' })
    for (let i = 0; i < 100; i++) {
      if ((await snapshot()).tasks[4].status === 'review') break
      await new Promise((r) => setTimeout(r, 100))
    }
    const review = (await snapshot()).messages.find((m) => m.from.id === 'T-05' && m.kind === 'review')
    assert.ok(review?.file)
    const reply = p.locator('.feedRow button[aria-label$=" · ' + review.id + '"]')
    await reply.click()
    await inbox.fill('依据盘点初稿调整')
    assert.ok(await button('发送消息').isEnabled())
    const before = await command('many', 'review', {
      task: 'T-05',
      file: review.file,
      verdict: 'return',
      feedback: '补充二次盘点数量',
    })
    await p.locator('.feedRow').filter({ hasText: '补充二次盘点数量' }).first().waitFor()
    assert.ok(await button('发送消息').isDisabled())
    assert.ok(await inbox.evaluate((e) => e.readOnly))
    assert.equal(await inbox.inputValue(), '依据盘点初稿调整')
    assert.equal(await reply.count(), 0)
    await p.getByText(/已送达 · Echo · T-05 v2/).waitFor({ state: 'hidden' })
    await inbox.press('Enter')
    await capture('comm-expired')
    assert.equal((await snapshot()).version, before.board.version)
    assert.deepEqual(errors, [])
    console.log('PASS · returned attachment prevents a reply with no new file, text stays available')

    await target.selectOption('all')
    await button('添加交付物').click()
    await field('选择交付物').selectOption('F-1')
    await command('many', 'assign', { spec: { ...spec, title: '新增外勤核查' }, confirmed: true })
    const reviewList = button('核对广播名单')
    await reviewList.waitFor()
    await inbox.fill('等待完整核对后再分发')
    await inbox.press('Enter')
    assert.ok(await button('发送消息').isDisabled())
    await target.selectOption('atlas')
    assert.equal(await inbox.inputValue(), privateMemo)
    await target.selectOption('all')
    assert.equal(await inbox.inputValue(), '等待完整核对后再分发')
    assert.equal(await field('选择交付物').inputValue(), 'F-1')
    await capture('broadcast-blocked')
    await reviewList.click()
    const dialog = p.getByRole('dialog')
    await dialog.getByText('新增外勤核查', { exact: true }).waitFor()
    await p.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    assert.ok(await button('发送消息').isDisabled())
    await reviewList.click()
    await command('many', 'assign', {
      task: 'T-05',
      spec: { ...many.board.tasks[1].spec, title: '独立复核成本' },
      confirmed: true,
    })
    await button('重新核对').waitFor()
    assert.equal(await button('确认新名单').count(), 0)
    await button('重新核对').click()
    assert.match(await dialog.innerText(), /周末盘点/)
    assert.match(await dialog.innerText(), /独立复核成本/)
    await capture('broadcast-review')
    const changedList = await snapshot()
    await button('确认新名单').click()
    await dialog.waitFor({ state: 'hidden' })
    assert.equal((await snapshot()).version, changedList.version)
    assert.ok(await button('发送消息').isEnabled())
    const restricted = await command('many', 'assign', {
      spec: { ...spec, title: '限定通信任务', channel: 'limited', recipients: ['T-01'] },
      confirmed: true,
    })
    await p.locator('.feedRow').filter({ hasText: '限定通信任务' }).first().waitFor()
    assert.ok(await button('发送消息').isEnabled())
    await inbox.press('Enter')
    await p.locator('.feedRow').filter({ hasText: '等待完整核对后再分发' }).first().waitFor()
    const delivered = (await snapshot()).messages.slice(restricted.board.messages.length)
    assert.equal(delivered.length, 1)
    assert.equal(delivered[0].file, 'F-1')
    assert.deepEqual(
      delivered[0].audience.map((a) => a.id),
      ['atlas', 'T-01', 'T-02', 'T-03', 'T-04', 'T-05', 'T-06', 'T-07'],
    )
    assert.equal(delivered[0].audience.find((a) => a.id === 'T-05').revision, 4)
    assert.deepEqual(errors, [])
    console.log(
      'PASS · attachment-first draft, switch and Esc, changing list while open, explicit confirmation, restricted member excluded',
    )
    await button('查看广播名单').click()
    const afterAdd = await command('many', 'assign', {
      spec: { ...spec, title: '新进单据核对' },
      confirmed: true,
    })
    await button('重新核对').waitFor()
    await p.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await inbox.fill('看过旧名单后首次输入')
    await inbox.press('Enter')
    assert.ok(await button('发送消息').isDisabled())
    await reviewList.click()
    await dialog.getByText('新进单据核对', { exact: true }).waitFor()
    await button('确认新名单').click()
    assert.ok(await button('发送消息').isEnabled())
    const last = await snapshot()
    console.log(
      'Broadcast IDs after preview',
      last.messages.filter((m) => m.kind === 'broadcast').map((m) => [m.id, m.from.id, m.text]),
    )
    assert.equal(last.version, afterAdd.board.version)
    assert.deepEqual(last.messages, afterAdd.board.messages)
    assert.equal(last.messages.length, restricted.board.messages.length + 2)
    assert.deepEqual(errors, [])
    console.log('PASS · prior list inspection guards a first edit when the recipients have changed')
  })
})

await withBoards(async ({ create, command, request, launch }) => {
  const { board } = await create('peers', '多方核算', 'retail')
  const spec = board.tasks[0].spec
  const read = async () => (await request('/boards/peers')).board
  async function until(check) {
    for (let i = 0; i < 120; i++) {
      const current = await read()
      if (check(current)) return current
      await new Promise((r) => setTimeout(r, 80))
    }
    throw Error('No expected state for peer conversation')
  }
  for (const goal of ['/ask-peer T-06 请核算当期需求', '核算本月数量']) {
    await command('peers', 'assign', {
      spec: { ...spec, title: goal.slice(-6), deps: [], goal },
      confirmed: true,
    })
  }
  await command('peers', 'accept', { task: 'T-05' })
  const waiting = await until((b) => b.tasks[4].status === 'waiting')
  const question = waiting.messages.find((m) => m.from.id === 'T-05' && m.kind === 'question')
  await command('peers', 'accept', { task: 'T-06' })
  const after = await until((b) => b.tasks.slice(4).every((t) => t.output))
  const response = after.messages.find((m) => m.from.id === 'T-06' && m.quote === question.id)
  assert.equal(response.to, 'T-05')
  await launch(async (p, size, capture) => {
    await size(1366, 840)
    await p.getByRole('button', { name: '展开通信中心' }).click()
    const row = p.locator('.fullMessage[id="' + response.id + '"]')
    await row.scrollIntoViewIfNeeded()
    await capture('peer-replied')
    const replies = row.locator('button[aria-label^="回复"]')
    await assert.rejects(
      () =>
        command('peers', 'post', { kind: 'reply', to: 'T-06', quote: response.id, text: '收到核算结果。' }),
      /returned 409/,
    )
    assert.equal(await replies.count(), 0, 'ended question is not a valid source for quoting a peer response')
    assert.deepEqual(await read(), after)
    assert.deepEqual(errors, [])
    console.log('PASS · closed peer question stays readable and cannot be quoted through the answer')
  })
})
