import { resolve } from 'node:path'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import { runHost } from './host.mjs'

// Exercise the standalone IIFE in a host with its own form, session headers and global CSS.
export async function standalone(page, demo) {
  const folder = process.env.JAGENT_PACKED_DIST ? resolve(process.env.JAGENT_PACKED_DIST) : resolve('dist')
  const files = {
    '/proof/vue.js': resolve('node_modules/vue/dist/vue.runtime.global.prod.js'),
    '/proof/sdk.js': resolve(folder, 'jagent-vue.global.js'),
    '/proof/styles.css': resolve(folder, 'style.css'),
  }
  for (const file of Object.values(files)) assert.ok(existsSync(file), 'Missing build artifact')
  await page.route('**/proof/**', async (route) => {
    const p = new URL(route.request().url()).pathname
    if (files[p]) return route.fulfill({ path: files[p] })
    if (p === '/proof/app')
      return route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html lang="zh"><head><meta charset="utf-8"><link rel="icon" href="data:,"><style>body{background:#f9fbfc;margin:18px;color:#121314} #business{padding:18px;color:#185544;font-size:19px} #host{max-width:950px}</style><link rel="stylesheet" href="/proof/styles.css"><script src="/proof/vue.js"></script><script src="/proof/sdk.js"></script></head><body><form id="outer"><button id="business" type="button">业务系统</button><div id="host"></div></form></body></html>',
      })
    await route.abort()
  })
  await page.goto(demo.origin + '/proof/app')
  await page.evaluate(() => {
    window.submitAttempts = 0
    document.querySelector('#outer').addEventListener('submit', (e) => {
      e.preventDefault()
      window.submitAttempts++
    })
  })
}
export async function runGlobal() {
  await runHost(async ({ page, demo, requests, click, field, settled, button, fit }) => {
    await standalone(page, demo)
    const first = requests.length
    await page.evaluate(() => {
      const { h, createApp, shallowRef, ref } = Vue
      let sequence = 0
      const make = () =>
        JAgentVue.createJAgentClient({ headers: () => ({ 'X-Host-Revision': String(++sequence) }) })
      const client = shallowRef(make()),
        id = ref('BX-1042')
      const app = createApp({
        setup() {
          window.switchTenant = () => (client.value = make())
          window.changeRecord = (next) => (id.value = next)
          return () =>
            h(
              Vue.resolveComponent('JAgentWorkbench'),
              {
                client: client.value,
                pages: ['panels'],
                panelId: 'travel',
                recordId: id.value,
                readonlyFields: ['claimId'],
                theme: 'dark',
                style: { '--jagent-accent': '#6bdfa5' },
              },
              { record: ({ item }) => h('h3', { id: 'host-record' }, item?.title) },
            )
        },
      })
      app.use(JAgentVue.JAgentPlugin)
      window.teardown = () => app.unmount()
      app.mount('#host')
    })
    const panel = page.locator('.jg-panel')
    await field('报销单号', panel).waitFor()
    assert.equal(await field('报销单号', panel).isEditable(), false)
    assert.match(await page.locator('#host-record').innerText(), /杭州/)
    assert.equal(await page.locator('.jg-kit form').count(), 0)
    assert.equal(await page.locator('.jg-kit button:not([type=button])').count(), 0)
    assert.equal(await page.locator('.jg-chat,.jg-board').count(), 0)
    assert.deepEqual(
      await page
        .locator('#business')
        .evaluate((b) => [
          getComputedStyle(b).color,
          getComputedStyle(b).fontSize,
          getComputedStyle(b).padding,
        ]),
      ['rgb(24, 85, 68)', '19px', '18px'],
    )
    assert.equal(
      await panel.locator('.jg-primary').evaluate((b) => getComputedStyle(b).backgroundColor),
      'rgb(107, 223, 165)',
    )
    await field('补充说明', panel).fill('仅限原租户的草稿')
    await page.evaluate(() => {
      window.switchTenant()
      return true
    })
    await field('报销单号', panel).waitFor()
    assert.ok(!(await field('补充说明', panel).inputValue()).includes('仅限原租户'))
    assert.ok(requests.slice(first).length >= 2)
    assert.ok(
      requests
        .slice(first)
        .every((r) => r.path === '/api/jagent/panels/travel' && r.headers['x-host-revision']),
    )
    await page.evaluate(() => {
      window.changeRecord('missing')
    })
    await panel.getByText(/单据已失效/).waitFor()
    assert.equal(await button('提交复核', panel).count(), 0)
    await page.evaluate(() => {
      window.changeRecord('BX-1043')
    })
    await field('报销金额（元）', panel).press('Enter')
    await field('补充说明', panel).fill('项目编号 TRAVEL-42')
    await page.route('**/api/jagent/runs/*', (r) => r.fulfill({ status: 404, json: { error: 'no run' } }), {
      times: 1,
    })
    await click('核对材料', panel)
    await panel.getByText(/找不到记录/).waitFor()
    assert.ok(await button('核对材料', panel).isEnabled())
    await click('核对材料', panel)
    await panel
      .getByText(/金额与类型一致/)
      .first()
      .waitFor()
    assert.equal(await page.evaluate(() => window.submitAttempts), 0)
    assert.equal(await field('补充说明', panel).inputValue(), '项目编号 TRAVEL-42')
    await fit()
    await page.evaluate(() => window.teardown())
    await settled(async () => (await page.locator('.jg-kit').count()) === 0, 'global unmount')
    console.log(
      'PASS · IIFE and Vue plugin, host form, scoped styling, lazy routes, tenant change, missing record and expired run recovery',
    )
    const start = requests.length
    await page.evaluate(() => {
      const { createApp, h } = Vue
      const panel = Vue.ref()
      const app = createApp({
        setup() {
          JAgentVue.provideJAgent({ baseUrl: '/api/jagent' })
          return () => h(JAgentVue.JAgentPanel, { ref: panel, panelId: 'travel' })
        },
      })
      app.mount('#host')
      window.reloadPanel = () => panel.value.refresh()
      window.teardown = () => app.unmount()
    })
    await field('报销单号', panel).waitFor()
    assert.equal(await field('报销单号', panel).isEditable(), false)
    await page.evaluate(() => window.reloadPanel())
    assert.equal(requests.slice(start).filter((r) => r.path.endsWith('panels/travel')).length, 2)
    await page.evaluate(() => window.teardown())
    console.log('PASS · direct component, provideJAgent, component refs and refresh')
    const startCustom = requests.length
    await page.evaluate(() => {
      const { createApp, h } = Vue
      window.events = []
      window.panelLocks = []
      const app = createApp({
        render() {
          return h(
            JAgentVue.JAgentWorkbench,
            {
              pages: ['panels'],
              panelId: 'travel',
              recordId: 'BX-1042',
              disabledActions: ['submit'],
              onComplete: (result, page) => window.events.push([page, result.status]),
              onPanelPendingChange: (pending) => window.panelLocks.push(pending),
            },
            {
              fields: ({ values, setField, errors, disabled }) =>
                h('div', [
                  h('input', {
                    'aria-label': '宿主金额',
                    value: values.amount,
                    disabled,
                    onInput: (e) => setField('amount', e.target.value),
                  }),
                  h('span', { role: 'status' }, errors.amount || ''),
                  h(
                    'button',
                    { type: 'button', onClick: () => setField('claimId', 'BX-1044') },
                    '尝试改动锁定编号',
                  ),
                ]),
              actions: ({ actions, submit, disabled }) =>
                h(
                  'div',
                  actions.map((action) =>
                    h(
                      'button',
                      { type: 'button', disabled, onClick: () => submit(action) },
                      '宿主' + action.label,
                    ),
                  ),
                ),
              result: ({ result, item }) => h('div', { id: 'host-result' }, item.id + ' ' + result.text),
            },
          )
        },
      })
      app.mount('#host')
      window.teardown = () => app.unmount()
    })
    const amount = field('宿主金额')
    await amount.fill('bad')
    await click('宿主核对材料')
    await panel.getByText(/请输入 64 位/).waitFor()
    await amount.fill('368')
    await click('尝试改动锁定编号')
    await click('宿主提交复核')
    await click('宿主核对材料')
    await page
      .locator('#host-result')
      .filter({ hasText: /金额与类型一致/ })
      .waitFor()
    assert.deepEqual(await page.evaluate(() => window.events), [['panels', 'SUCCEEDED']])
    assert.deepEqual(await page.evaluate(() => window.panelLocks), [true, false])
    const calls = requests.slice(startCustom).filter((r) => r.method === 'POST')
    assert.equal(calls.length, 1)
    assert.equal(calls[0].data.fields.claimId, 'BX-1042')
    assert.deepEqual(calls[0].data.record, { panelId: 'travel', recordId: 'BX-1042' })
    assert.equal(calls[0].data.fields.amount, '368')
    await amount.fill('370')
    await page.route(
      '**/api/jagent/panels/travel',
      async (route) => {
        const response = await route.fetch()
        const json = await response.json()
        json.items.find((row) => row.id === 'BX-1042').values.amount = '372'
        await route.fulfill({ response, json })
      },
      { times: 1 },
    )
    await click('刷新面板', panel)
    const conflict = panel.getByRole('group', { name: '报销金额（元）变更' })
    await conflict.getByText('372', { exact: true }).waitFor()
    assert(await button('宿主核对材料').isDisabled())
    // A host slot ignoring its disabled prop must still go through the component's submit guard.
    await button('宿主核对材料').evaluate((el) => {
      el.disabled = false
      el.click()
    })
    await click('采用最新值', conflict)
    assert.equal(await amount.inputValue(), '372')
    assert.equal(requests.slice(startCustom).filter((r) => r.method === 'POST').length, 1)
    assert.deepEqual(await page.evaluate(() => window.panelLocks), [true, false])
    await page.evaluate(() => window.teardown())
    console.log(
      'PASS · host-owned fields, actions and results preserve validation, disabled operations and locked identifiers',
    )
    await page.evaluate(() => {
      const { createApp, h } = Vue
      const app = createApp({
        render: () => h(JAgentVue.JAgentPanel, { panelId: 'travel', recordId: 'BX-1044' }),
      })
      app.mount('#host')
      window.teardown = () => app.unmount()
    })
    // Gateway rejects the write before an ID exists. The same panel must allow a deliberate retry.
    await page.route('**/submit', (route) => route.fulfill({ status: 503, json: { error: 'busy' } }), {
      times: 1,
    })
    await click('提交复核', panel)
    await panel.getByText(/服务暂时不可用/).waitFor()
    assert.ok(await button('提交复核', panel).isEnabled())
    await click('提交复核', panel)
    await button('允许本次', panel).waitFor()
    await click('停止', panel)
    await panel.getByText('已取消', { exact: true }).waitFor()
    assert.ok(await button('提交复核', panel).isEnabled())
    const response = await fetch(demo.origin + '/api/jagent/panels/travel')
    assert.equal((await response.json()).items.find((i) => i.id === 'BX-1044').status, '待处理')
    await page.evaluate(() => window.teardown())
    console.log('PASS · cancelling while awaiting approval releases the form without modifying the record')
  })
}
