import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'

import { fixturePage } from './web-fixture.ts'
const sourceURL = 'https://orders.example.com/'
const targetURL = 'https://desk.example.com/'
// No user-facing seed data or testing routes in the shipped browser.
async function attach(ui) {
  await ui.app.evaluate(
    ({ app }, pages) => {
      app.on('session-created', (session) => {
        session.protocol.handle('https', (request) => {
          if (!Object.hasOwn(pages, request.url)) throw Error('Unexpected fixture URL')
          return new Response(pages[request.url], {
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
            },
          })
        })
      })
    },
    { [sourceURL]: fixturePage('source'), [targetURL]: fixturePage('target') },
  )
}
async function authorize(field, click, source) {
  await click(source ? '识别表头' : '识别表单')
  const labels = source
    ? ['订单编号', '客户名称', '来源渠道', '跟进事项', '当前状态']
    : ['客户名称', '来源渠道', '跟进备注']
  for (const label of labels) await field('使用' + label).check({ force: true })
}
function sites({ app }) {
  const find = (url) => app.windows().find((w) => w.url() === url)
  const target = () => find(targetURL)
  const source = () => find(sourceURL)
  const values = () =>
    target().evaluate(() => [...document.querySelectorAll('input,select,textarea')].map((e) => e.value))
  return { source, target, values }
}
async function menus({ field, page, resize, button, click }) {
  const model = field('会话模型')
  await resize(860, 600)
  await model.click()
  const info = await model.evaluate((el) => ({
    appearance: getComputedStyle(el).appearance,
    open: el.matches(':open'),
    fits: [...el.options].every(
      (o) => o.getBoundingClientRect().left >= 0 && o.getBoundingClientRect().right <= innerWidth + 1,
    ),
    indicator: getComputedStyle(el.selectedOptions[0], '::after').borderLeftStyle,
    label: el.options[0].getAttribute('aria-label'),
  }))
  assert.equal(info.appearance, 'base-select')
  assert(info.open && info.fits)
  assert.equal(info.indicator, 'solid')
  assert.match(info.label, /日常对话.*默认/)
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  assert.equal(await model.inputValue(), 'm_alt')
  await model.press('Space')
  await page.keyboard.press('End')
  await page.keyboard.press('Escape')
  assert.equal(await model.inputValue(), 'm_alt')
  await model.selectOption('m_long')
  assert(
    await model.evaluate(
      (el) =>
        el.getBoundingClientRect().right <= innerWidth && document.documentElement.scrollWidth <= innerWidth,
    ),
  )
  if (!(await button('我的员工').count())) await click('展开侧栏')
  await click('我的员工')
  assert.equal(await page.locator('.web-member').count(), 0)
  await page.locator('.web-kind.transfer').click()
  await field('工作类型').click()
  await page.keyboard.press('Escape')
  await button('打开业务窗口').waitFor()
  assert(!(await field('工作类型').evaluate((el) => el.matches(':open'))))
  assert.equal(await field('工作类型').inputValue(), 'transfer')
  await field('来源系统网址').fill(sourceURL)
  await field('目标系统网址').fill(targetURL)
  await click('打开业务窗口')
  await authorize(field, click, true)
  await click('继续设置目标')
  await authorize(field, click, false)
  await field('跟进备注的来源').selectOption('3')
  assert.equal(await field('跟进备注的来源').inputValue(), '3')
  await click('核对工作范围')
  assert.equal(await page.locator('.web-member').count(), 0)
  await click('确认创建员工')
  await click('读取授权列')
  assert(await button('预览填入').isDisabled())
  await field('选择记录').click()
  await page.keyboard.press('Home')
  await page.keyboard.press('Enter')
  assert.equal(await field('选择记录').inputValue(), '0')
}
async function flows(ui) {
  const { page, app, click, button, field, calls } = ui
  const { source, target, values } = sites(ui)
  const dialog = page.getByRole('dialog')
  const chat = field('会话输入')
  const beforeHiring = '登记客户\n客户名称：样例商户'
  await chat.fill(beforeHiring)
  await page.locator('aside .draft-thread').filter({ hasText: '登记客户' }).waitFor()
  await menus(ui)
  await field('选择记录').selectOption('1')
  await click('预览填入')
  await button('确认填入').waitFor()
  assert.match(await dialog.innerText(), /SO-0102/)
  assert.deepEqual(await values(), ['', '', ''])
  assert(await target().evaluate(() => !window.jagent && !window.require && !window.process))
  assert(
    await app.evaluate(({ BrowserWindow }) => {
      const web = BrowserWindow.getAllWindows().filter((w) => w.webContents.getURL().startsWith('https:'))
      return (
        web.length === 2 &&
        web[0].webContents.session !== web[1].webContents.session &&
        web.every((w) => !w.isVisible() && !w.webContents.session.isPersistent())
      )
    }),
  )
  // A live table can reorder while the person is reviewing.
  await source()
    .locator('tbody tr')
    .nth(1)
    .locator('td')
    .nth(1)
    .evaluate((el) => (el.textContent = '已改变'))
  await click('确认填入')
  await page.getByText(/来源记录已变化/).waitFor()
  assert.deepEqual(await values(), ['', '', ''])
  await source().reload()
  await click('读取授权列')
  await field('选择记录').selectOption('1')
  await click('预览填入')
  await click('确认填入')
  await page.getByText('已填入，未点击提交', { exact: true }).waitFor()
  assert.deepEqual(await values(), ['青屿咖啡', '门店', '周二回访样品反馈'])
  await click('结束本次')
  await click('继续查看')
  await click('结束本次')
  await click('关闭业务窗口')
  await dialog.waitFor({ state: 'hidden' })
  await ui.resize(1192, 774)
  await click('新会话')
  await chat.fill('请 @订单跟进助理 处理记录')
  await page.getByText(/仅在本机处理/).waitFor()
  assert.equal(await field('会话模型').count(), 0)
  await click('运行')
  await click('打开来源系统')
  await click('读取授权列')
  await field('选择记录').selectOption('2')
  await click('打开目标系统')
  await click('预览填入')
  await click('停止本次')
  await click('关闭业务窗口')
  await dialog.waitFor({ state: 'hidden' })
  assert.equal(await chat.inputValue(), '请 @订单跟进助理 处理记录')
  await chat.fill('')
  await click('我的员工')
  await page.locator('.web-kind.read').click()
  await field('来源系统网址').fill(sourceURL)
  await click('打开业务窗口')
  await authorize(field, click, true)
  await click('核对工作范围')
  await click('确认创建员工')
  await click('读取授权列')
  await field('汇总列').waitFor()
  assert.equal(await dialog.locator('tbody tr').count(), 4)
  assert.deepEqual(await dialog.locator('.web-groups strong').allTextContents(), ['2 条', '2 条'])
  await field('汇总列').selectOption('2')
  assert.deepEqual(await dialog.locator('.web-groups strong').allTextContents(), ['2 条', '1 条', '1 条'])
  await click('完成')
  await page.locator('.web-kind.fill').click()
  await field('目标系统网址').fill('http://desk.jagent.invalid/')
  await click('打开业务窗口')
  await dialog.getByRole('alert').waitFor()
  await field('目标系统网址').fill(targetURL)
  await click('打开业务窗口')
  await authorize(field, click, false)
  await click('核对工作范围')
  await click('确认创建员工')
  await click('读取网页选项')
  await dialog.locator('select[aria-label="来源渠道"]').waitFor()
  assert.deepEqual(await field('来源渠道').locator('option').allTextContents(), [
    '请选择来源渠道',
    '门店',
    '展会',
    '官网',
  ])
  await field('客户名称').fill('青屿咖啡')
  await field('来源渠道').selectOption({ label: '门店' })
  await field('跟进备注').fill('周五回访')
  await click('预览填入')
  await click('返回修改')
  assert.deepEqual(await values(), ['', '', ''])
  await click('停止本次')
  await click('关闭业务窗口')
  const localDraft = page.locator('aside .draft-thread').filter({ hasText: '本机草稿' })
  await localDraft.click()
  assert.equal(await chat.inputValue(), beforeHiring)
  await click('运行')
  await button('改为发给会话模型').waitFor()
  await chat.fill('')
  await click('新会话')
  await chat.fill('登记资料\n客户名称：青屿咖啡')
  await click('运行')
  await button('改为发给会话模型').waitFor()
  assert.equal(calls.length, 0)
  await chat.fill('@客户登记助理\n客户名称：青屿咖啡\n来源渠道：门店\n跟进备注：周五回访')
  await click('运行')
  await click('打开目标系统')
  await click('预览填入')
  await click('确认填入')
  await button('结束本次').waitFor()
  assert.deepEqual(await values(), ['青屿咖啡', '门店', '周五回访'])
  await click('结束本次')
  await click('关闭业务窗口')
  assert.equal(await chat.inputValue(), '')
  assert.equal(calls.length, 0)
  const saved = await page.evaluate(() => JSON.stringify(localStorage))
  assert.doesNotMatch(saved, /青屿咖啡|周五回访|SO-0102|周二回访样品反馈/)
  console.log(
    'PASS · small windows, keyboard menus, all three local workflows, stale row, stop, handoff, no model requests',
  )
}
async function guards(ui) {
  const { page, click, field, button } = ui
  const { source, target, values } = sites(ui)
  await click('我的员工')
  assert.equal(await page.locator('.web-member').count(), 3)
  await page.locator('.web-member summary').first().click()
  await click('移除员工')
  await click('确认移除')
  assert.equal(await page.locator('.web-member').count(), 2)
  await click('新会话')
  await field('会话输入').fill('请帮我创建一个网页员工')
  await click('运行')
  await field('工作类型').waitFor()
  await page.keyboard.press('Escape')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await field('会话输入').fill('')
  // Exercise the URL entry path without a real site, credentials or a persistent browser session.
  await field('会话输入').fill('帮我创建一位网页员工，查询订单 ' + sourceURL)
  await click('运行')
  assert.equal(await field('工作类型').inputValue(), 'read')
  assert.equal(await field('来源系统网址').inputValue(), sourceURL)
  await field('员工名称').fill('状态统计')
  await field('日常职责').fill('按客户登记状态统计')
  await click('打开业务窗口')
  await click('重新设置')
  await button('关闭并重设').waitFor()
  await click('继续设置')
  await click('识别表头')
  assert(await button('核对工作范围').isDisabled())
  await field('使用当前状态').check()
  await click('核对工作范围')
  await click('确认创建员工')
  await click('读取授权列')
  await field('汇总列').waitFor()
  assert.equal(await page.locator('.web-table th').count(), 1)
  await click('完成')
  assert.equal(await field('会话输入').inputValue(), '')
  await click('我的员工')
  const member = page.locator('.web-member').filter({ hasText: '状态统计' })
  await member.locator('summary').click()
  await member.getByRole('button', { name: '重新配置' }).click()
  await field('员工名称').fill('不保存此修改')
  await click('打开业务窗口')
  await page.getByRole('dialog').getByRole('button', { name: '关闭', exact: true }).click()
  await click('放弃')
  assert.equal(await member.count(), 1)
  await member.getByRole('button', { name: '重新配置' }).click()
  const ids = () =>
    page.evaluate(() => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('web-employees:'))
      return JSON.parse(localStorage.getItem(key)).map((e) => e.id)
    })
  const oldIds = await ids()
  await field('员工名称').fill('新的状态统计')
  await click('打开业务窗口')
  await click('识别表头')
  await field('使用当前状态').check({ force: true })
  await click('核对工作范围')
  await click('确认更新员工')
  await click('停止本次')
  assert.equal(await page.locator('.web-member').count(), 3)
  await member.getByText('新的状态统计', { exact: true }).waitFor()
  assert.equal(
    (await ids()).filter((id) => oldIds.includes(id)).length,
    2,
    'editing one recipe invalidates only its old receipt',
  )
  const web = (method, input) =>
    page.evaluate(([method, input]) => window.jagent.web(method, input), [method, input])
  await assert.rejects(web('open', { kind: 'source', start: 'https://not-practice.invalid/' }))
  const src = await web('open', { kind: 'source', start: sourceURL })
  const handle = await web('open', { kind: 'target', start: targetURL })
  const scan = await web('scan', { handle: src })
  const read = (fields) => web('read', { handle: src, ticket: scan.ticket, fields })
  await assert.rejects(read([{ label: '未知列', type: 'column' }]))
  assert.equal((await read([scan.fields[2]])).rows[1].length, 1)
  await source().evaluate(() => {
    const tbody = document.querySelector('tbody')
    for (let n = 0; n < 50; n++) tbody.append(tbody.firstElementChild.cloneNode(true))
  })
  const many = await read([scan.fields[0]])
  assert.equal(many.rows.length, 50)
  assert.equal(many.more, true)
  await source()
    .locator('th')
    .last()
    .evaluate((el) => (el.textContent = '其他'))
  await assert.rejects(read([scan.fields[0]]))
  const sample = ['青屿咖啡', '门店', '周二回访']
  async function preview(values = sample) {
    const info = await web('scan', { handle })
    return web('preview', { handle, ticket: info.ticket, fields: info.fields, values })
  }
  const fill = (approval) => web('fill', { handle, approval })
  await assert.rejects(preview(['青屿咖啡', '不存在的选项', '回访']), /选项/)
  assert.deepEqual(await values(), ['', '', ''])
  // A SPA can reuse the exact same blank editor for another customer. No event may fire.
  for (const change of [
    'other',
    'hidden',
    'form',
    'select',
    'dialog',
    'heading',
    'output',
    'dataset',
    'summary',
    'outside-select',
    'outside-input',
    'outside-hidden',
    'active-button',
    'outer-record',
  ]) {
    await target().reload()
    await target().evaluate(() => {
      const id = document.createElement('input')
      id.type = 'hidden'
      id.name = 'recordId'
      id.value = 'A'
      const form = document.querySelector('form')
      const dialog = document.createElement('dialog')
      dialog.open = true
      dialog.dataset.customer = 'A'
      dialog.innerHTML =
        '<h2>客户 A</h2><h3>客户 A</h3><output>客户 A</output><p>客户 A</p>' +
        '<input id="related" readonly value="A"><select aria-label="当前客户" id="client"><option>A</option><option>B</option></select>' +
        '<input id="context" type="hidden" value="A"><button id="current" aria-pressed="true">A</button>'
      const marker = document.createElement('div')
      marker.dataset.recordId = 'A'
      dialog.append(marker)
      form.replaceWith(dialog)
      dialog.append(form)
      form.append(id)
      document.querySelector('#customer').value = 'A'
      window.dirty = 0
      for (const kind of ['input', 'change']) document.addEventListener(kind, () => window.dirty++)
    })
    const info = await web('scan', { handle })
    const ready = await web('preview', {
      handle,
      ticket: info.ticket,
      fields: info.fields.filter((f) => f.label === '跟进备注'),
      values: ['only for A'],
    })
    await target().evaluate((change) => {
      if (change === 'outer-record') document.querySelector('dialog [data-record-id]').dataset.recordId = 'B'
      if (change === 'outside-select') document.querySelector('#client').selectedIndex = 1
      if (change === 'outside-input') document.querySelector('#related').value = 'B'
      if (change === 'outside-hidden') document.querySelector('#context').value = 'B'
      if (change === 'active-button') document.querySelector('#current').setAttribute('aria-pressed', 'false')
      if (change === 'dataset') document.querySelector('dialog').dataset.customer = 'B'
      const ids = { dialog: 'h2', heading: 'h3', output: 'output', summary: 'p' }
      if (Object.hasOwn(ids, change)) document.querySelector('dialog ' + ids[change]).textContent = '客户 B'
      if (change === 'other') document.querySelector('#customer').value = 'B'
      if (change === 'hidden') document.querySelector('[name=recordId]').value = 'B'
      if (change === 'select') document.querySelector('#source').selectedIndex = 1
      if (change === 'form') {
        const old = document.querySelector('form')
        const next = document.createElement('form')
        next.append(...old.childNodes)
        old.replaceWith(next)
      }
    }, change)
    await assert.rejects(fill(ready), /未填入/)
    assert.equal(await target().evaluate(() => window.dirty), 0, change)
    assert.equal(await target().locator('#note').inputValue(), '', change)
  }
  await target().reload()
  await target().evaluate(() => {
    const login = document.createElement('input')
    login.type = 'hidden'
    login.name = 'username'
    login.value = 'A'
    document.querySelector('form').append(login)
    window.dirty = 0
    for (const type of ['input', 'change']) document.addEventListener(type, () => window.dirty++)
  })
  await assert.rejects(preview(), /手动填写/)
  assert.equal(await target().evaluate(() => window.dirty), 0)
  await target().reload()
  // Incomplete native numbers can have an empty value while the control is being edited.
  await target()
    .locator('#customer')
    .evaluate((el) => (el.type = 'number'))
  const numeric = await preview(['12', '门店', '回访'])
  await target().locator('#customer').press('-')
  assert(
    await target()
      .locator('#customer')
      .evaluate((el) => el.validity.badInput && !el.value),
  )
  await assert.rejects(fill(numeric), /未填入/)
  assert(
    await target()
      .locator('#customer')
      .evaluate((el) => el.validity.badInput),
  )
  await target().reload()
  let approval = await preview()
  await web('discard', { handle })
  await assert.rejects(fill(approval))
  approval = await preview()
  await target().reload()
  await assert.rejects(fill(approval))
  approval = await preview()
  await target().locator('#customer').fill('已有资料')
  await assert.rejects(fill(approval))
  assert.deepEqual(await values(), ['已有资料', '', ''])
  await target().reload()
  approval = await preview()
  await target()
    .locator('label')
    .last()
    .evaluate((label) => (label.textContent = '其他字段'))
  await assert.rejects(fill(approval))
  assert.deepEqual(await values(), ['', '', ''])
  await target().reload()
  approval = await preview()
  await target()
    .locator('#source option')
    .nth(1)
    .evaluate((option) => (option.value = 'other'))
  await assert.rejects(fill(approval))
  assert.deepEqual(await values(), ['', '', ''])
  await target().reload()
  await target().evaluate(() => {
    const field = document.createElement('input')
    field.type = 'password'
    document.body.append(field)
  })
  await assert.rejects(web('scan', { handle }))
  await target().reload()
  approval = await preview()
  await target().evaluate(() =>
    document.querySelector('#customer').addEventListener('input', () => {
      document.querySelector('label[for=note]').textContent = '变化'
    }),
  )
  await assert.rejects(fill(approval))
  assert.equal((await values())[2], '')
  await target().reload()
  approval = await preview()
  await fill(approval)
  await assert.rejects(fill(approval))
  assert.deepEqual(await values(), sample)
  await web('close', { handle })
  await web('close', { handle: src })

  await click('新会话')
  await field('会话输入').fill('@旧员工 客户名称：样例商户')
  await button('改为发给会话模型').waitFor()
  await page.locator('aside .draft-thread').filter({ hasText: '本机草稿' }).first().waitFor()
  // Stopping a web task keeps a local draft. Removing its employee may not turn it into a prompt.
  await click('新会话')
  const chat = field('会话输入')
  const text = '@客户登记助理\n客户名称：青屿咖啡'
  await chat.fill(text)
  await click('运行')
  await click('停止本次')
  await click('我的员工')
  const removed = page.locator('.web-member').filter({ hasText: '客户登记助理' })
  await removed.locator('summary').click()
  await removed.getByRole('button', { name: '移除员工' }).click()
  await removed.getByRole('button', { name: '确认移除' }).click()
  const locals = page.locator('aside .draft-thread').filter({ hasText: '本机草稿' })
  assert.equal(await locals.count(), 2)
  await locals.first().click()
  assert.equal(await chat.inputValue(), '@旧员工 客户名称：样例商户')
  await button('改为发给会话模型').waitFor()
  const draft = locals.last()
  assert(!(await draft.innerText()).includes('青屿咖啡'))
  await draft.click()
  assert.equal(await chat.inputValue(), text)
  await chat.press('Control+Enter')
  await button('改为发给会话模型').waitFor()
  await click('改为发给会话模型')
  assert.equal(await button('改为发给会话模型').count(), 0)
  await chat.fill(text + '。')
  await button('改为发给会话模型').waitFor()
  assert.equal(ui.calls.length, 0)
  console.log(
    'PASS · restart, removal, scoped reads, isolation, disabled login forms, stale previews, changing forms, one-shot approvals',
  )
}

await personalWindow(async (ui) => {
  try {
    await attach(ui)
    await flows(ui)
    ui = await ui.reopen()
    await attach(ui)
    await guards(ui)
  } catch (e) {
    await ui.snap('web-fail').catch(() => {})
    throw e
  }
})
