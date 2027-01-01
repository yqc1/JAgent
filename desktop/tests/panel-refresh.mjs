// Two isolated desktop profiles connected to the same in-memory Java demo.
import assert from 'node:assert/strict'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { accessWindow } from './access-window.mjs'
import { withBoardService } from './board-service.mjs'
import { fixtureApp } from './fixture-app.mjs'

const ticket = 'JA-1047'
const edit = '我的草稿，等客户补发照片。'
const latest = '门店已收到退换申请，等快递揽件。'
const row = (ui, id = ticket) => ui.page.locator('.record-item').filter({ hasText: id })
const reason = (ui) => ui.field('售后类型')
const note = (ui) => ui.field('客户反馈（选填）')

async function openDesk(host, name, run) {
  const home = temporaryDirectory(name)
  let ui
  try {
    ui = await accessWindow(home.path, fixtureApp, {
      JAGENT_DESKTOP_PORT: host.port,
      JAGENT_TOKEN: host.token,
    })
    const { page, app, field } = ui
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      if (win.isVisible()) throw Error('expected a hidden test window')
      win.webContents.setBackgroundThrottling(false)
    })
    await ui.resize(1320, 830)
    await page.locator('.mast').getByRole('button', { name: '业务面板', exact: true }).click()
    await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
    await field('切换业务面板').selectOption('support')
    await row(ui).click()
    assert.equal(await reason(ui).inputValue(), '缺少配件')
    await run(ui)
  } catch (e) {
    await ui?.snap(name + '-failed').catch(() => {})
    throw e
  } finally {
    try {
      await ui?.close()
    } finally {
      home.close()
    }
  }
}

const other = 'JA-1048'
const secondNote = '包装破损照片已收齐。'
const conflict = (ui) => ui.page.getByRole('group', { name: '客户反馈变更' })
async function register(ui, id, message) {
  await row(ui, id).click()
  await reason(ui).selectOption('退换申请')
  await note(ui).fill(message)
  await ui.click('创建工单')
  await ui.page.locator('.change-review').getByText('登记售后工单，不执行退款或换货').waitFor()
  await ui.click('允许本次调用')
  await row(ui, id).getByText('已登记').waitFor()
}
await withBoardService(async (host) => {
  await host.create('welcome', '售后核对', 'retail')
  await openDesk(host, 'panel-left', async (left) => {
    const { page, field, click, button, snap } = left
    assert(!(await field('订单编号').isEditable()))
    const none = await host.request('/runs')
    const denied = await page.evaluate(() =>
      window.jagent.call('act', {
        id: 'support',
        action: 'open_ticket',
        record: { panelId: 'support', recordId: 'JA-1047' },
        fields: { orderId: 'JA-1046', reason: '缺少配件', note: '来自另一单的反馈' },
      }),
    )
    assert.equal(denied.field, 'orderId')
    assert.deepEqual(await host.request('/runs'), none)
    console.log(
      'PASS · the selected order ID is fixed. A conflicting record reference is rejected before a run or approval starts.',
    )
    await note(left).fill(edit)
    await row(left, other).click()
    await note(left).fill('我收到了一张照片。')
    await reason(left).selectOption('缺少配件')
    await row(left).click()
    const assistant = page.locator('.record-assistant')
    const analysis = page.locator('.form-content .result-copy:visible')
    await click('问这张单')
    await assistant.locator('.result-copy').filter({ hasText: '装箱清单' }).first().waitFor()
    await click('协同分析')
    await analysis.filter({ hasText: '装箱清单' }).first().waitFor()
    await page.locator('.bizPage').evaluate((el) => (el.scrollTop = 0))
    await openDesk(host, 'panel-right', async (right) => {
      await register(right, ticket, latest)
      await right.snap('panel-other')
      await register(right, other, secondNote)
    })
    const initial = await host.request('/runs')
    await click('刷新业务数据')
    await row(left).getByText('已登记').waitFor()
    await page.locator('.bizPage').evaluate((el) => (el.scrollTop = 0))
    await snap('panel-refreshed')
    await page.getByText('单据已更新，以下是此前的分析').waitFor()
    await assistant.getByText('单据已更新，以下是此前的回答').waitFor()
    await analysis.filter({ hasText: '装箱清单' }).first().scrollIntoViewIfNeeded()
    await snap('panel-old-results')
    console.log(
      'PASS · prior answers and the previous read are labelled after a record changes, with no silent rerun.',
    )
    assert.equal(
      await reason(left).inputValue(),
      '退换申请',
      'an untouched field must show the new value from the same ticket',
    )
    assert.equal(await note(left).inputValue(), edit)
    await conflict(left).getByText(latest, { exact: true }).waitFor()
    assert(await button('创建工单').isDisabled())
    assert(await button('协同分析').isDisabled())
    await click('刷新业务数据')
    await row(left, other).click()
    await conflict(left).getByText(secondNote, { exact: true }).waitFor()
    assert.equal(await note(left).inputValue(), '我收到了一张照片。')
    await snap('panel-multiple')
    await conflict(left).getByRole('button', { name: '采用最新值' }).click()
    assert.equal(await note(left).inputValue(), secondNote)
    assert.equal(await conflict(left).count(), 0)
    assert(await button('创建工单').isDisabled())
    await page
      .getByRole('group', { name: '售后类型变更' })
      .getByRole('button', { name: '保留我的输入' })
      .click()
    assert.equal(await reason(left).inputValue(), '缺少配件')
    assert(await button('创建工单').isEnabled())
    await row(left).click()
    assert.equal(await note(left).inputValue(), edit)
    await note(left).fill(edit + ' 已联系。')
    assert(await button('创建工单').isDisabled())
    await click('保留我的输入')
    assert.equal(await conflict(left).count(), 0)
    assert.equal(await note(left).inputValue(), edit + ' 已联系。')
    assert(await button('创建工单').isEnabled())
    assert.deepEqual(await host.request('/runs'), initial)
    console.log(
      'PASS · refresh merges unchanged fields, keeps independent edits, and blocks conflicting submissions. Neither accepting the server value nor keeping the draft starts work.',
    )
    await click('协同分析')
    await page.locator('.form-content .result-copy:visible').filter({ hasText: '处理建议' }).first().waitFor()
    await row(left, other).click()
    assert.equal(await note(left).inputValue(), secondNote)
    await row(left).click()
    assert.equal(await note(left).inputValue(), edit + ' 已联系。')
    assert.equal(await reason(left).inputValue(), '退换申请')
    assert.equal(await conflict(left).count(), 0)
    const saved = await page.evaluate(() => window.jagent.call('panel', { id: 'support' }))
    assert.equal(saved.items.find((item) => item.id === ticket).values.note, latest)
    console.log(
      'PASS · completing a read and reselecting a ticket preserves local edits without updating its saved data.',
    )
    const third = 'JA-1046'
    await row(left, third).click()
    const rejected = '待同事核查，先不登记。'
    await note(left).fill(rejected)
    await click('创建工单')
    await page.locator('.change-review').getByText('登记售后工单，不执行退款或换货').waitFor()
    await click('拒绝')
    await page.locator('.run-pane .pill').filter({ hasText: '失败' }).waitFor()
    await click('刷新业务数据')
    await row(left).click()
    await row(left, third).click()
    assert.equal(await note(left).inputValue(), rejected)
    assert.equal(await field('订单编号').inputValue(), third)
    assert((await row(left, third).innerText()).includes('待处理'))
    assert.equal(await conflict(left).count(), 0)
    console.log(
      'PASS · rejecting a write preserves the exact record draft across refresh and leaves the demo ticket unregistered.',
    )
    const runs = await host.request('/runs')
    await left.app.evaluate((_app, hidden) => {
      const original = globalThis.fetch
      let attempt = 0
      globalThis.fetch = async (url, options) => {
        if (String(url).endsWith('/panels/support') && options?.method === 'GET') {
          attempt++
          if (attempt === 1) return Response.json({ error: 'simulated temporary failure' }, { status: 503 })
          if (attempt === 3) {
            globalThis.fetch = original
            const body = await (await original(url, options)).json()
            return Response.json({ ...body, items: body.items.filter((item) => item.id !== hidden) })
          }
        }
        return original(url, options)
      }
    }, third)
    await click('刷新业务数据')
    await button('重新加载').waitFor()
    assert.equal(await note(left).inputValue(), rejected)
    assert(await button('创建工单').isDisabled())
    await snap('panel-refresh-error')
    await click('重新加载')
    await button('重新加载').waitFor({ state: 'hidden' })
    assert.equal(await note(left).inputValue(), rejected)
    assert(await button('创建工单').isEnabled())
    await click('刷新业务数据')
    const missing = page.getByText(/当前记录已不可用/)
    await missing.waitFor()
    assert(await button('创建工单').isDisabled())
    assert.equal(await field('订单编号').inputValue(), '')
    assert.equal(await note(left).inputValue(), '')
    await snap('panel-missing')
    await row(left).click()
    assert.equal(await note(left).inputValue(), edit + ' 已联系。')
    await click('刷新业务数据')
    await row(left, third).click()
    assert.notEqual(await note(left).inputValue(), rejected)
    assert.equal(await field('订单编号').inputValue(), third)
    assert.deepEqual(await host.request('/runs'), runs)
    console.log(
      'PASS · failed reload blocks stale actions, retry preserves the draft. A missing record retires only that draft, including when its identifier returns.',
    )
  })
})
