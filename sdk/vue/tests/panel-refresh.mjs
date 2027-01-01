import assert from 'node:assert/strict'
import { runHost } from './host.mjs'
import { standalone } from './global.mjs'
await runHost(async ({ page, demo, click, button, field, snap, requests, settled, fit }) => {
  await standalone(page, demo)
  await page.evaluate(() => {
    const { h, createApp, ref } = Vue
    const first = ref(),
      second = ref(),
      id = ref('BX-1042')
    // Hold an actual Java snapshot after the response. A host bridge may finish
    // work despite cancellation, so make it arrive last, without using a timer.
    const service = JAgentVue.createJAgentClient()
    let hold = false
    const client = {
      ...service,
      async call(method, ...args) {
        const value = await service.call(method, ...args)
        // Older gateways could read a running status and a completed result in
        // separate calls. The result is terminal even when the status lags.
        if (method === 'run' && value.result) return { ...value, run: { ...value.run, status: 'RUNNING' } }
        if (method === 'panel' && hold) {
          hold = false
          await new Promise((resolve) => {
            window.releaseRead = resolve
          })
        }
        return value
      },
    }
    const app = createApp({
      setup() {
        window.delayRead = () => {
          hold = true
          window.releaseRead = undefined
          window.oldRead = first.value.refresh()
        }
        window.switchRecord = (key) => {
          id.value = key
        }
        window.reload = () => first.value.refresh()
        window.refreshWhileWaiting = () => second.value.refresh()
        window.guest = () => first.value
        return () =>
          h('div', [
            h('section', { id: 'left' }, [
              h(JAgentVue.JAgentPanel, { ref: first, client, panelId: 'travel', recordId: id.value }),
            ]),
            h('section', { id: 'right' }, [
              h(JAgentVue.JAgentPanel, { ref: second, panelId: 'travel', recordId: 'BX-1042' }),
            ]),
          ])
      },
    })
    app.mount('#host')
    window.teardown = () => app.unmount()
  })
  const left = page.locator('#left'),
    right = page.locator('#right')
  const note = field('补充说明', left),
    send = button('提交复核', left)
  const delayRead = async () => {
    await page.evaluate(() => window.delayRead())
    await page.waitForFunction(() => typeof window.releaseRead === 'function')
    assert.ok(await send.isDisabled())
  }
  const finishRead = () =>
    page.evaluate(() => {
      window.releaseRead()
      return window.oldRead
    })
  await note.fill('我的草稿，待补行程单。')
  const project = field('归属项目', left)
  await project.selectOption({ index: 2 })
  await click('核对材料', left)
  await left
    .getByText(/金额与类型一致/)
    .first()
    .waitFor()
  await settled(() => send.isEnabled(), 'read completed')
  assert.equal(await left.locator('.jg-run [role=status]').first().innerText(), '已完成')
  await delayRead()
  await field('归属项目', right).selectOption({ index: 1 })
  await field('补充说明', right).fill('同事已核对行程单。')
  await click('提交复核', right)
  await button('允许本次', right).waitFor()
  const reads = () =>
    requests.filter((q) => q.path === '/api/jagent/panels/travel' && q.method === 'GET').length
  const before = reads()
  await page.evaluate(() => window.refreshWhileWaiting())
  assert.equal(reads(), before, 'do not replace a panel while its write awaits approval')
  assert.ok(await button('允许本次', right).isEnabled())
  await click('允许本次', right)
  // The approval preview also says "已送审" before any write reaches the server.
  await right
    .locator('.jg-pill')
    .filter({ hasText: /^已送审$/ })
    .waitFor()
  await page.evaluate(() => window.reload())
  await finishRead()
  const saved = await (await fetch(demo.origin + '/api/jagent/panels/travel')).json()
  const item = saved.items.find((x) => x.id === 'BX-1042')
  assert.equal(item.values.memo, '同事已核对行程单。')
  assert.equal(await note.inputValue(), '我的草稿，待补行程单。')
  const posts = () => requests.filter((q) => q.method === 'POST').length
  const initial = posts()
  const selection = (key) => page.evaluate((key) => window.switchRecord(key), key)
  const refresh = () => page.evaluate(() => window.reload())
  const memo = left.getByRole('group', { name: '补充说明变更' })
  const changed = left.getByRole('group', { name: '归属项目变更' })
  const canPatch = () =>
    page.evaluate(() => {
      const api = window.guest()
      const before = api.draftValue('BX-1042', 'memo')
      const after = '未确认的回填'
      return [
        api.setDraftField('BX-1042', 'memo', after, before),
        api.patchDraft('BX-1042', [{ field: 'memo', before, after }]),
      ]
    })
  assert.equal(await memo.count(), 1, 'a late first response must not mask a newer conflicting edit')
  await memo.getByText(item.values.memo, { exact: true }).waitFor()
  assert.equal(
    await left
      .locator('.jg-pill')
      .filter({ hasText: /^已送审$/ })
      .count(),
    1,
  )
  console.log(
    'PASS · latest host refresh sees the committed edit and survives late completion of an older read',
  )
  await changed.getByText(item.values.project, { exact: true }).waitFor()
  await left.getByText(/单据已更新，以下是此前的分析/).waitFor()
  assert.equal(await left.locator('.jg-run [role=status]').first().innerText(), '已完成')
  assert(await send.isDisabled())
  assert.deepEqual(await canPatch(), [false, false])
  await fit()
  await snap('vue-conflict')
  await page.setViewportSize({ width: 375, height: 820 })
  await fit()
  await snap('vue-conflict-narrow')
  await selection('BX-1043')
  await note.fill('另一笔的草稿')
  await selection('BX-1042')
  await click('采用最新值', changed)
  assert.equal(await project.inputValue(), item.values.project)
  assert(await send.isDisabled())
  await note.fill('我的草稿，金额待确认。')
  await click('保留我的输入', memo)
  await refresh()
  assert.equal(await note.inputValue(), '我的草稿，金额待确认。')
  assert(await send.isEnabled())
  assert.equal(posts(), initial)
  console.log(
    'PASS · two panels update a single Java claim, review fields independently, flag the old read and block draft helpers without running an action.',
  )
  const endpoint = '**/api/jagent/panels/travel'
  const fail = (status) =>
    page.route(endpoint, (route) => route.fulfill({ status, json: { error: 'unavailable' } }), { times: 1 })
  await fail(503)
  await refresh()
  await left.getByText(/服务暂时不可用/).waitFor()
  assert(await send.isDisabled())
  assert(!(await note.isEditable()))
  assert.deepEqual(await canPatch(), [false, false])
  await fit()
  await snap('vue-refresh-failed')
  await click('重试', left)
  await settled(() => send.isEnabled(), 'reload recovered')
  assert.equal(await note.inputValue(), '我的草稿，金额待确认。')
  assert.equal(posts(), initial)
  await page.setViewportSize({ width: 1210, height: 850 })
  const revise = async (fn) => {
    await page.route(
      endpoint,
      async (route) => {
        const response = await route.fetch()
        const view = await response.json()
        fn(view)
        await route.fulfill({ response, json: view })
      },
      { times: 1 },
    )
    await refresh()
  }
  await revise((view) => {
    view.items = view.items.filter((row) => row.id !== 'BX-1042')
  })
  await left.getByText(/单据已失效/).waitFor()
  assert.equal(await send.count(), 0)
  await refresh()
  assert.equal(await note.inputValue(), item.values.memo)
  await selection('BX-1043')
  assert.equal(await note.inputValue(), '另一笔的草稿')
  console.log(
    'PASS · transient errors lock edits until retry. Removed and restored rows do not revive drafts for the old record.',
  )
  await selection('BX-1042')
  await revise((view) => {
    view.items.find((row) => row.id === 'BX-1043').values.memo = '另一笔的草稿'
  })
  await refresh()
  await selection('BX-1043')
  assert.notEqual(await note.inputValue(), '另一笔的草稿')
  assert.equal(await memo.count(), 0)
  await note.fill('不应复活的内容')
  await delayRead()
  await fail(403)
  await refresh()
  assert.equal(await note.count(), 0)
  await finishRead()
  assert.equal(await note.count(), 0, 'a stale successful response cannot undo an access denial')
  console.log('PASS · late success cannot restore the panel or its drafts after a newer 403')
  await refresh()
  assert.notEqual(await note.inputValue(), '不应复活的内容')
  assert.equal(await memo.count(), 0)
  assert.equal(posts(), initial)
  assert.equal(await page.evaluate(() => window.submitAttempts), 0)
  await page.evaluate(() => window.teardown())
  console.log('PASS · edits settled off-screen are retired, and a forbidden panel drops its local drafts.')
})

await runHost(async ({ page, demo, requests, settled }) => {
  await standalone(page, demo)
  const endpoint = '/api/jagent/panels'
  await page.route('**' + endpoint, (route) => route.fulfill({ json: [] }), { times: 1 })
  const start = requests.length
  await page.evaluate(() => {
    const { createApp, h, ref } = Vue
    const panel = ref()
    const app = createApp({ render: () => h(JAgentVue.JAgentPanel, { ref: panel }) })
    app.mount('#host')
    window.loadAvailable = () => panel.value.refresh()
    window.teardown = () => app.unmount()
  })
  await page.getByText('此工作区暂未注册业务面板').waitFor()
  await page.evaluate(() => window.loadAvailable())
  await settled(
    () => requests.slice(start).some((q) => q.path.startsWith(endpoint + '/')),
    'load a newly available panel',
  )
  await page.locator('.jg-panel .jg-stack').first().waitFor()
  assert.equal(requests.slice(start).filter((q) => q.path === endpoint).length, 2)
  assert.ok(requests.slice(start).every((q) => q.method === 'GET'))
  await page.evaluate(() => window.teardown())
  console.log('PASS · the host refreshes an initially empty panel directory without remounting')
})

await runHost(async ({ page, demo, click, field, snap, requests }) => {
  await standalone(page, demo)
  await page.evaluate(() => {
    const { h, createApp, ref } = Vue
    const id = ref('travel')
    window.lost = []
    const app = createApp({
      setup() {
        window.switchPanel = (key) => {
          id.value = key
        }
        return () =>
          h(JAgentVue.JAgentWorkbench, {
            panelId: id.value,
            pages: ['panels'],
            onPanelUnavailable: (key, status) => window.lost.push([key, status]),
          })
      },
    })
    app.mount('#host')
    window.teardown = () => app.unmount()
  })
  const switchTo = (p) => page.evaluate((p) => window.switchPanel(p), p)
  const note = field('补充说明')
  const gotoStock = async () => {
    await switchTo('stock')
    await field('测算依据').waitFor()
  }
  const returnWith = async (status) => {
    await page.route(
      '**/api/jagent/panels/travel',
      (r) => r.fulfill({ status, json: { error: 'unavailable' } }),
      { times: 1 },
    )
    await switchTo('travel')
    await page.getByRole('alert').waitFor()
    await click('重试')
    await note.waitFor()
    console.log('Returned to travel after', status, 'note:', await note.inputValue())
  }
  await note.fill('仅供当前账号填写')
  await gotoStock()
  await returnWith(503)
  assert.equal(await note.inputValue(), '仅供当前账号填写')
  await gotoStock()
  await returnWith(403)
  await snap('return-denied')
  assert.notEqual(await note.inputValue(), '仅供当前账号填写')
  assert.deepEqual(await page.evaluate(() => window.lost), [['travel', 403]])
  assert.equal(requests.filter((r) => r.method === 'POST').length, 0)
  await page.evaluate(() => window.teardown())
  console.log(
    'PASS · switching back through 503 preserves the draft. A 403 on re-entry notifies the workbench and clears the draft.',
  )
})

await runHost(async ({ page, click, button, field, snap, requests }) => {
  const panel = page.locator('.jg-panel')
  const note = field('补充说明', panel)
  const endpoint = '**/api/jagent/panels/travel'
  const card = (id) => page.locator('[data-id="' + id + '"]')
  const draft = '另一笔报销的票据还在路上'
  await note.waitFor()
  await card('BX-1043').click()
  await note.fill(draft)
  await card('BX-1042').click()
  await page.route(
    endpoint,
    async (route) => {
      const response = await route.fetch()
      const json = await response.json()
      json.items = json.items.filter((row) => row.id !== 'BX-1042')
      await route.fulfill({ response, json })
    },
    { times: 1 },
  )
  await click('刷新面板', panel)
  await page
    .getByText(/单据已失效/)
    .first()
    .waitFor()
  await snap('host-removed')
  await card('BX-1043').click()
  await note.waitFor()
  const kept = await note.inputValue()
  console.log('Other valid claim after current row disappeared:', kept)
  await page.route(endpoint, (route) => route.fulfill({ status: 403, json: { error: 'revoked' } }), {
    times: 1,
  })
  await click('刷新面板', panel)
  await panel.getByText(/当前账号没有此权限/).waitFor()
  await page.getByText('暂时无法统计待处理金额').waitFor()
  assert.equal(await page.locator('.portal-intro b').count(), 0)
  assert(await button('问财务助手').isDisabled())
  const visible = await page.locator('.portal-card').count()
  const team = await button('组队核对').isEnabled()
  console.log('After 403, visible card count:', visible, 'team enabled:', team)
  await snap('host-denied')
  await click('重试', panel)
  await note.waitFor()
  assert.equal(kept, draft)
  assert.equal(visible, 0)
  assert(!team)
  assert.notEqual(await note.inputValue(), draft)
  assert(await button('组队核对').isEnabled())
  assert.equal(requests.filter((r) => r.method === 'POST').length, 0)
  console.log(
    'PASS · unrelated rows keep drafts when the current row disappears. Lost permissions clear the host list and disable team actions until retry.',
  )
})

await runHost(async ({ page, demo, click, field, snap }) => {
  await standalone(page, demo)
  let remove = false
  await page.route('**/api/jagent/panels/travel', async (route) => {
    const response = await route.fetch()
    const json = await response.json()
    const row = json.items[0]
    json.items = Array.from({ length: remove ? 4 : 5 }, (_, i) => ({
      ...row,
      id: 'BX-' + i,
      title: '单据' + i,
      subtitle: 'BX-' + i,
      values: { ...row.values, claimId: 'BX-' + i },
    }))
    await route.fulfill({ response, json })
  })
  await page.evaluate(() => {
    const { createApp, h } = Vue
    const app = createApp({ render: () => h(JAgentVue.JAgentPanel, { panelId: 'travel' }) })
    app.mount('#host')
    window.teardown = () => app.unmount()
  })
  const filter = field('查找单据')
  await filter.fill('BX-4')
  await page.locator('.jg-item').filter({ hasText: '单据4' }).click()
  remove = true
  await click('刷新面板')
  await page.getByText(/单据已失效/).waitFor()
  console.log(
    'After 5 to 4 records. Visible cards:',
    await page.locator('.jg-item').count(),
    'search shown:',
    await filter.isVisible(),
  )
  await snap('filter-removed')
  if (await filter.isVisible()) await filter.fill('')
  assert.equal(await page.locator('.jg-item').count(), 4)
  await page.locator('.jg-item').first().click()
  assert.equal(await field('报销单号').inputValue(), 'BX-0')
  await page.evaluate(() => window.teardown())
  console.log(
    'PASS · list remains selectable when a filtered item disappears and results fall below five entries.',
  )
})

await runHost(async ({ page, demo, requests, field, snap, button }) => {
  await standalone(page, demo)
  await page.evaluate(() => {
    const { h, createApp } = Vue
    const app = createApp({ render: () => h(JAgentVue.JAgentPanel) })
    app.mount('#host')
    window.teardown = () => app.unmount()
  })
  const select = field('选择业务面板')
  await select.waitFor()
  const list = await select.locator('option').evaluateAll((nodes) => nodes.map((o) => o.value))

  const other = list.find((id) => id === 'stock')
  assert.ok(other)
  if ((await select.inputValue()) !== 'travel') await select.selectOption('travel')
  const note = field('补充说明')
  await note.fill('未发送的行程备注')
  let failed = true
  await page.route('**/api/jagent/panels/travel', (route) =>
    failed ? route.fulfill({ status: 403, json: { error: 'unavailable' } }) : route.continue(),
  )
  await button('刷新面板').click()
  await note.waitFor({ state: 'hidden' })
  await snap('available-selector')

  assert.ok(await select.isEnabled())
  await select.selectOption(other)
  await page.locator('.jg-panel .jg-stack').first().waitFor()
  failed = false
  await select.selectOption('travel')
  await note.waitFor()
  assert.notEqual(await note.inputValue(), '未发送的行程备注')
  assert.ok(requests.every((q) => q.method === 'GET'))
  await page.evaluate(() => window.teardown())
  console.log('PASS · switch away from a forbidden panel and back without restoring drafts or posting')
})

await runHost(async ({ page, context, demo, requests, field, click, snap }) => {
  const right = await context.newPage()
  const errors = []
  right.on('pageerror', (e) => errors.push(e.message))
  try {
    for (const tab of [page, right]) {
      await standalone(tab, demo)
      await tab.evaluate(() => {
        const { createApp, h } = Vue
        const app = createApp({
          render: () => h(JAgentVue.JAgentPanel, { panelId: 'travel', recordId: 'BX-1042' }),
        })
        app.mount('#host')
        window.teardown = () => app.unmount()
      })
    }
    const first = field('补充说明', page)
    await first.fill('第一页未发送的备注')
    await field('归属项目', right).selectOption({ index: 1 })
    await field('补充说明', right).fill('第二页已核对费用')
    await click('提交复核', right)
    await click('允许本次', right)
    await right
      .locator('.jg-pill')
      .filter({ hasText: /^已送审$/ })
      .waitFor()
    const writes = () => requests.filter((q) => q.method === 'POST').length
    const count = writes()
    await page.bringToFront()
    await click('刷新面板', page)
    await page
      .getByRole('group', { name: '补充说明变更' })
      .getByText('第二页已核对费用', { exact: true })
      .waitFor()
    assert.equal(await first.inputValue(), '第一页未发送的备注')
    assert.equal(writes(), count)
    await snap('separate-pages')
    assert.deepEqual(errors, [])
    console.log(
      'PASS · two independent browser pages, approved Java edit, original draft and explicit conflict, no replay',
    )
  } finally {
    await right.close()
  }
})
