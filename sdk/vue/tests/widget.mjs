import assert from 'node:assert/strict'
import { runHost } from './host.mjs'
import { standalone } from './global.mjs'

await runHost(async ({ page, requests, button, field, click, fit, snap }) => {
  const widget = page.locator('.jg-widget')
  const launcher = widget.locator('.jg-widget-launcher')
  const dialog = widget.getByRole('dialog')
  const ask = field('会话输入', widget)
  const records = widget.locator('.jg-record')
  const card = (id) => page.locator('[data-id="' + id + '"]')
  const sends = () => requests.filter((r) => r.path === '/api/jagent/runs' && r.method === 'POST')
  await launcher.waitFor()
  await card('BX-1043').click()
  await fit()
  await snap('widget-closed')
  assert.equal(await widget.locator('.jg-chat').count(), 0)
  assert.equal(requests.filter((r) => /sessions|workers|boards|runs/.test(r.path)).length, 0)
  await launcher.click()
  await dialog.waitFor()
  await ask.waitFor()
  assert.ok(await ask.evaluate((el) => document.activeElement === el))
  assert.match(await records.innerText(), /BX-1043/)
  await fit()
  await snap('widget-open')
  assert.equal(await widget.getAttribute('data-skin'), 'water')
  const drop = launcher.locator('img')
  assert(
    await drop.evaluate(
      (image) => image.complete && image.naturalWidth >= 150 && image.src.startsWith('data:image/webp'),
    ),
  )
  assert.equal(await launcher.isVisible(), true)
  const dropBounds = await launcher.boundingBox()
  const frame = await dialog.boundingBox()
  assert(frame.y + frame.height <= dropBounds.y)
  await click('超过 1,000 元有什么要求？', dialog)
  await dialog.getByText('单笔费用超过 1000 元时，请选择归属项目。').waitFor()
  await click('返回核对结果', dialog)
  await ask.fill('这张单还缺什么？')
  assert.equal(sends().length, 0)
  await ask.press('Shift+Enter')
  assert.ok((await ask.inputValue()).includes('\n'))
  await ask.fill('')
  await click('核对单据', dialog)
  const answer = widget.locator('.jg-answer').last()
  await answer.filter({ hasText: '还需确认归属项目' }).waitFor()
  assert.equal(sends().length, 1)
  assert.deepEqual(sends()[0].data, {
    worker: 'finance',
    task: '这张单还缺什么？',
    record: { panelId: 'travel', recordId: 'BX-1043' },
  })
  assert.doesNotMatch(await answer.innerText(), /杭州/)
  await fit()
  await snap('widget-answer')
  const select = field('选择归属项目', dialog)
  const panel = page.locator('.portal-content .jg-panel')
  const project = panel.getByLabel(/归属项目/).first()
  await select.selectOption({ index: 1 })
  const current = await select.inputValue()
  assert.match(current, /P-317/)
  const writes = () => requests.filter((r) => r.method === 'POST' && r.path.includes('/actions/submit'))
  assert.equal(await project.inputValue(), '')
  await click('填入单据', dialog)
  await dialog.getByText(/仅修改了表单草稿/).waitFor()
  assert.equal(await project.inputValue(), current)
  assert.equal(writes().length, 0)
  await snap('widget-filled')
  await click('撤销填写', dialog)
  assert.equal(await project.inputValue(), '')
  await click('查看依据', dialog)
  await dialog
    .locator('.jg-widget-detail')
    .getByText(/缺少项目编号/)
    .first()
    .waitFor()
  await click('返回对话', dialog)
  await click('本单最近提问', dialog)
  await click('这张单还缺什么？', dialog)
  assert.equal(await ask.inputValue(), '这张单还缺什么？')
  assert.equal(sends().length, 1)
  await ask.fill('成都的草稿')
  await click('收起助手', dialog)
  await launcher.waitFor()
  assert(await launcher.evaluate((el) => document.activeElement === el))
  await card('BX-1042').click()
  await launcher.click()
  assert.equal(await ask.inputValue(), '')
  assert.equal(await widget.locator('.jg-answer').count(), 0)
  await click('本单最近提问', dialog)
  await dialog.getByText('还没有提问记录').waitFor()
  await click('本单最近提问', dialog)
  await ask.fill('杭州的草稿')
  await card('BX-1043').click()
  assert.equal(await ask.inputValue(), '成都的草稿')
  assert.match(await answer.innerText(), /还需确认归属项目/)
  await click('单据详情', dialog)
  await widget.locator('.portal-ticket').waitFor()
  assert.match(await widget.locator('.portal-ticket').innerText(), /BX-1043/)
  await snap('widget-slot')
  await click('返回对话', dialog)
  assert.equal(await ask.inputValue(), '成都的草稿')
  await click('单据详情', dialog)
  await click('带着单据提问', dialog)
  assert.match(await ask.inputValue(), /请核对这张单的项目归属/)
  assert.equal(sends().length, 1)
  await click('更多操作', dialog)
  await click('放大助手', dialog)
  assert((await dialog.boundingBox()).width > 600)
  await ask.press('Escape')
  await button('更多操作', dialog).waitFor()
  await ask.press('Escape')
  await launcher.waitFor()
  await launcher.press('ArrowLeft')
  assert((await launcher.boundingBox()).x < 65)
  await launcher.press('ArrowRight')
  const box = await launcher.boundingBox()
  await page.mouse.move(box.x + 22, box.y + 22)
  await page.mouse.down()
  await page.mouse.move(45, 245, { steps: 9 })
  await page.mouse.up()
  await launcher.waitFor()
  const placed = await launcher.boundingBox()
  assert(placed.x < 60 && placed.y < 280 && placed.y > 150)
  await launcher.click()
  assert((await dialog.boundingBox()).x < 65)
  await click('收起助手', dialog)
  await launcher.press('ArrowRight')
  await click('切换深色')
  await launcher.click()
  assert.equal(await widget.getAttribute('data-theme'), 'dark')
  await fit()
  await snap('widget-dark')
  for (const [width, height] of [
    [390, 844],
    [320, 590],
    [790, 360],
    [1280, 810],
  ]) {
    await page.setViewportSize({ width, height })
    await page.waitForFunction(
      (w) => Math.abs(document.querySelector('.jg-widget').getBoundingClientRect().width - w) <= 1,
      width,
    )
    await fit()
    const rect = await dialog.boundingBox()
    assert(
      rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= width + 1 && rect.y + rect.height <= height + 1,
    )
    if (width === 390) await snap('widget-mobile', false)
  }
  await ask.fill('查询 BX-1042')
  await ask.press('Enter')
  await dialog.locator('.jg-answer').last().filter({ hasText: '请先切换单据' }).waitFor()
  assert.equal(await button('填入单据', dialog).count(), 0)
  assert.equal(writes().length, 0)
  await click('新建会话', dialog)
  assert.equal(await ask.inputValue(), '')
  assert.equal(await dialog.locator('.jg-answer').count(), 0)
  assert.match(await records.innerText(), /BX-1043/)
  await click('组队复核', dialog)
  const team = widget.locator('.jg-team-review')
  await button('开始协作', team).waitFor()
  assert.equal(await launcher.isVisible(), true)
  assert.match(await team.innerText(), /BX-1043/)
  assert.equal(requests.filter((r) => r.method === 'POST' && r.path.endsWith('/boards')).length, 0)
  await click('调整分工', team)
  await field('工具调用上限', team).fill('3')
  await click('返回分工', team)
  await click('开始协作', team)
  await team.locator('.jr-picks').waitFor()
  const start = requests.find((r) => r.data?.type === 'assignTeam')
  assert.equal(start.data.input.steps.length, 3)
  assert.equal(start.data.input.steps[0].spec.maxCalls, 3)
  assert.deepEqual(start.data.input.steps[2].spec.deps, ['T-01', 'T-02'])
  assert(await button('答复并继续', team).isDisabled())
  await fit()
  await snap('review-dispute', false)
  await click('查看交接记录', team)
  await team.getByText(/培训通知指向 P-317/).waitFor()
  await click('返回复核', team)
  await click('培训通知', team)
  await team.getByText(/住宿费用据实报销/).waitFor()
  await snap('review-evidence', false)
  await click('选用此项目', team)
  await click('收起助手', dialog)
  await launcher.waitFor()
  await launcher.click()
  assert(!(await button('答复并继续', team).isDisabled()))
  await click('答复并继续', team)
  await button('退回一项', team).waitFor()
  await click('退回一项', team)
  await button('只重做 2 项', team).waitFor()
  assert.match(await team.innerText(), /行程核对 · F-/)
  await snap('review-impact', false)
  await click('只重做 2 项', team)
  await team
    .locator('[data-step="T-02"]')
    .first()
    .filter({ hasText: /已更新 · v2/ })
    .waitFor()
  await button('采纳并填入草稿', team).waitFor()
  assert.match(await team.innerText(), /已沿用 · v1/)
  assert.equal(requests.filter((r) => r.data?.type === 'post' && r.data.input.kind === 'reply').length, 1)
  await click('采纳并填入草稿', team)
  await team.getByText(/项目已填入草稿/).waitFor()
  assert.match(await project.inputValue(), /P-317/)
  assert.equal(writes().length, 0)
  await snap('review-approved', false)
  await click('打开完整任务板', team)
  await page.locator('.jg-board .jg-item').filter({ hasText: '财务汇总' }).first().waitFor()
  assert.equal(requests.filter((r) => r.data?.type === 'assignTeam').length, 1)
  assert.equal(await launcher.isVisible(), false)
  console.log(
    'PASS · live three-role branch, citations, one human choice, selective rerun, verified draft and same board expansion',
  )
  assert.equal(sends().length, 2)
  console.log(
    'PASS · transparent water launcher, guarded project draft, one-click undo, record-scoped history and mismatched reference',
  )
  console.log(
    'PASS · lazy assistant, isolated draft and context, IME-friendly sending, custom business panel, snap positioning and team handoff',
  )
})

await runHost(async ({ page, demo, requests, click, field, button, fit, settled }) => {
  await standalone(page, demo)
  const before = requests.length
  await page.evaluate(() => {
    const { h } = Vue
    window.log = []
    window.widget = JAgentVue.mountJAgentWidget({
      worker: 'finance',
      title: '企业小助手',
      placement: 'bottom-left',
      style: {
        '--jagent-accent': '#056b5f',
        '--jagent-widget-width': '430px',
        '--jagent-launcher-size': '54px',
      },
      offset: [42, 64],
      zIndex: 1501,
      actions: [
        { id: 'scan', label: '取件' },
        { id: 'draft', label: '写入问题', prompt: '这张单还缺什么？' },
        { id: 'info', label: '查状态', panel: true },
      ],
      record: { panelId: 'travel', recordId: 'BX-1043', title: '仅前端展示的标题' },
      clearableRecord: true,
      onClearRecord: () => window.widget.update({ record: undefined }),
      onAction: (item, scope) => window.log.push(['action', item.id, scope.record?.recordId]),
      onOpenChange: (opened) => window.log.push(['open', opened]),
      onStatusChange: (status) => window.log.push(['status', status]),
      onMove: (where, y) => window.log.push(['move', where, y]),
      onStart: () => window.log.push(['start']),
      onComplete: (r) => window.log.push(['complete', r.status]),
      beforeSend: async ({ text, signal, record }) => {
        if (text === '阻止') return false
        if (text === '待校验')
          return new Promise((resolve) => {
            signal.addEventListener(
              'abort',
              () => {
                window.log.push(['aborted'])
                resolve(false)
              },
              { once: true },
            )
          })
        if (text === '业务查询') {
          await new Promise((resolve) => {
            window.finishGuard = resolve
          })
          return '核对 ' + record.recordId
        }
      },
      slots: {
        launcher: ({ unread }) => h('span', { id: 'custom-launch' }, unread ? '新答复' : '小助手'),
        avatar: () => h('b', { class: 'host-avatar' }, '小'),
        toolbar: ({ api }) =>
          h('button', { type: 'button', onClick: () => api.showPanel('info') }, '打开业务卡'),
        welcome: ({ api }) =>
          h('button', { type: 'button', onClick: () => api.setDraft('来自欢迎区') }, '宿主欢迎区'),
        composer: ({ api }) =>
          h('button', { type: 'button', onClick: () => api.setDraft('来自业务按钮') }, '插入编号'),
        panel: ({ id, record }) => h('div', { id: 'host-pane' }, id + '-' + record?.recordId),
        message: ({ message }) => h('div', { class: 'host-message' }, message.text),
      },
    })
  })
  const widget = page.locator('.jg-widget')
  const launcher = widget.locator('.jg-widget-launcher')
  const ask = field('会话输入', widget)
  const sent = () => requests.slice(before).filter((r) => r.path.endsWith('/runs') && r.method === 'POST')
  await launcher.waitFor()
  assert.equal(requests.length, before)
  assert.equal(await widget.evaluate((e) => getComputedStyle(e).zIndex), '1501')
  assert.equal(await launcher.evaluate((e) => getComputedStyle(e).width), '54px')
  const at = await launcher.boundingBox()
  assert(Math.abs(at.x - 42) < 1)
  assert(Math.abs(at.y - 816) < 1)
  await page.evaluate(() => widget.open('预填业务问题'))
  await ask.waitFor()
  assert.equal(await ask.inputValue(), '预填业务问题')
  assert.equal((await widget.getByRole('dialog').boundingBox()).width, 430)
  await click('宿主欢迎区', widget)
  assert.equal(await ask.inputValue(), '来自欢迎区')
  await click('插入编号', widget)
  assert.equal(await ask.inputValue(), '来自业务按钮')
  await click('取件', widget)
  assert(
    await page.evaluate(() => log.some(([k, a, ref]) => k === 'action' && a === 'scan' && ref === 'BX-1043')),
  )
  await click('写入问题', widget)
  assert.equal(await ask.inputValue(), '这张单还缺什么？')
  await click('打开业务卡', widget)
  await page.locator('#host-pane').waitFor()
  assert.equal(await page.locator('#host-pane').innerText(), 'info-BX-1043')
  await page.evaluate(() => widget.back())
  await ask.waitFor()
  assert.equal(sent().length, 0)
  await ask.fill('阻止')
  await ask.press('Enter')
  await settled(() => ask.isEditable(), 'blocked request')
  assert.equal(sent().length, 0)
  assert.equal(await ask.inputValue(), '阻止')
  await ask.fill('业务查询')
  await ask.dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  assert.equal(await page.evaluate(() => typeof window.finishGuard), 'undefined')
  await ask.press('Enter')
  await page.waitForFunction(() => typeof window.finishGuard === 'function')
  await page.evaluate(() => {
    widget.close()
    finishGuard()
  })
  await launcher.waitFor()
  await page.locator('#custom-launch').filter({ hasText: '新答复' }).waitFor()
  assert.equal(sent().length, 1)
  assert.deepEqual(sent()[0].data, {
    worker: 'finance',
    task: '核对 BX-1043',
    record: { panelId: 'travel', recordId: 'BX-1043' },
  })
  await launcher.click()
  await widget.locator('.host-message').filter({ hasText: '缺少项目编号' }).waitFor()
  assert.equal(await widget.locator('.jg-widget-badge').count(), 0)
  await ask.fill('待校验')
  await ask.press('Enter')
  await page.waitForFunction(() => document.querySelector('.jg-widget textarea').disabled)
  await page.evaluate(() => widget.update({ record: { panelId: 'travel', recordId: 'BX-1042' } }))
  await page.waitForFunction(() => window.log.some((e) => e[0] === 'aborted'))
  assert.equal(sent().length, 1)
  assert.equal(await ask.inputValue(), '')
  await ask.fill('租户甲的草稿')
  await page.evaluate(() =>
    widget.update({ client: JAgentVue.createJAgentClient(), title: '租户乙', open: true }),
  )
  await widget.getByRole('dialog', { name: '租户乙' }).waitFor()
  assert.equal(await ask.inputValue(), '')
  assert.equal(await widget.locator('.jg-record,.host-message').count(), 0)
  assert.equal(requests.filter((r) => r.path.includes('/sessions/')).length, 0)
  await page.evaluate(() => widget.update({ skin: 'classic', slots: {}, open: false }))
  await widget.locator('.jg-widget-launcher .jg-widget-robot').waitFor()
  assert.equal(await widget.getAttribute('data-skin'), 'classic')
  await launcher.click()
  await ask.waitFor()
  assert.equal(await launcher.isVisible(), false)
  await ask.fill('保留样式切换前的草稿')
  await page.evaluate(() => widget.update({ skin: 'water' }))
  await launcher.locator('.jg-drop-img').waitFor()
  assert.equal(await ask.inputValue(), '保留样式切换前的草稿')
  await fit()
  await page.evaluate(() => {
    widget.unmount()
    widget.unmount()
  })
  assert.equal(await page.locator('.jg-widget,[data-jagent-widget-mount]').count(), 0)
  assert.equal(await page.evaluate(() => submitAttempts), 0)
  console.log(
    'PASS · one-line mount, slots, hook block and transform, cancellation, unread, client reset and idempotent unmount',
  )

  await page.evaluate(() => {
    const { h, createApp, ref } = Vue
    const open = ref(false)
    const target = document.createElement('div')
    target.id = 'my-overlay'
    document.body.appendChild(target)
    const client = JAgentVue.createJAgentClient()
    const bridge = {
      call(method, payload, options) {
        if (method === 'start')
          return client.call(
            'act',
            {
              id: 'purchase',
              action: 'purchase',
              fields: { reference: 'WIDGET-120', product: '样例键盘', quantity: '1', unitPrice: '86.50' },
            },
            options,
          )
        return client.call(method, payload, options)
      },
      watch: client.watch,
    }
    const app = createApp({
      setup() {
        window.switchVisible = (value) => (open.value = value)
        return () =>
          h(
            Vue.resolveComponent('JAgentWidget'),
            {
              title: '审批助手',
              client: bridge,
              worker: 'finance',
              open: open.value,
              teleport: '#my-overlay',
              enterToSend: false,
              draggable: false,
              'onUpdate:open': (v) => {
                open.value = v
                window.log.push(['controlled', v])
              },
            },
            { approval: ({ approval }) => h('b', { id: 'host-approval' }, '业务确认 · ' + approval.tool) },
          )
      },
    })
    app.use(JAgentVue.JAgentPlugin)
    app.mount('#host')
    window.detach = () => app.unmount()
  })
  await launcher.waitFor()
  assert.equal(await page.locator('#my-overlay .jg-widget').count(), 1)
  await page.evaluate(() => switchVisible(true))
  await ask.fill('测试审批')
  await ask.press('Enter')
  assert((await ask.inputValue()).includes('\n'))
  await ask.press('Control+Enter')
  await page.locator('#host-approval').waitFor()
  assert.match(await page.locator('#host-approval').innerText(), /purchase/)
  assert.match(await widget.locator('.jg-review').innerText(), /86.50/)
  await click('收起助手', widget)
  await launcher.waitFor()
  await widget.locator('.jg-widget-badge').filter({ hasText: '!' }).waitFor()
  assert.match(await launcher.getAttribute('aria-label'), /等待审批/)
  await launcher.click()
  await click('拒绝', widget)
  await widget.getByText('失败', { exact: true }).first().waitFor()
  assert.equal(await widget.locator('.jg-widget-badge').count(), 0)
  await page.evaluate(() => detach())
  assert.equal(await page.locator('#my-overlay .jg-widget').count(), 0)
  assert.equal(await page.evaluate(() => submitAttempts), 0)
  console.log(
    'PASS · plugin with controlled visibility, custom portal target, approval badge and refusal in real Java run',
  )
})

await runHost(async ({ page, demo, requests, fit, button, field }) => {
  await standalone(page, demo)
  const sent = requests.length
  await page.setViewportSize({ width: 390, height: 760 })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
  await page.evaluate(() => {
    window.float = JAgentVue.mountJAgentWidget()
  })
  const launcher = page.locator('.jg-widget-launcher')
  await launcher.waitFor()
  assert.equal(requests.length, sent)
  const hit = async (type, x, y) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] })
  const center = async () => {
    const { x, y, width, height } = await launcher.boundingBox()
    return [x + width / 2, y + height / 2]
  }
  const [x, y] = await center()
  await hit('touchStart', x, y)
  for (let i = 1; i < 9; i++) await hit('touchMove', x - ((x - 45) * i) / 8, y - ((y - 260) * i) / 8)
  await hit('touchEnd')
  await page.waitForTimeout(260)
  assert(await launcher.isVisible())
  const [a, b] = await center()
  assert(a < 90 && Math.abs(b - 260) < 12)
  await hit('touchStart', a, b)
  await hit('touchEnd')
  await page.getByRole('dialog').waitFor()
  await page.locator('.jg-chat select option').first().waitFor({ state: 'attached' })
  assert.equal(await page.locator('.jg-chat select').first().inputValue(), 'finance')
  const prompt = field('会话输入')
  await prompt.fill('查询 BX-1042')
  await button('发送').click()
  await page.locator('.jg-answer').filter({ hasText: '杭州' }).first().waitFor()
  assert.equal(
    requests.slice(sent).filter((r) => r.path === '/api/jagent/runs' && r.method === 'POST').length,
    1,
  )
  await fit()
  await page.evaluate(() => float.unmount())
  await cdp.detach()
  console.log(
    'PASS · zero-option mount, 390px touch drag with no false activation, tap, automatic role loading and synthetic Java conversation',
  )
})
