import { fixtureApp } from './fixture-app.mjs'
// Exercise exactly the UI the user opens, in an independent profile and against the production Java API.
import { _electron as electron } from 'playwright-core'
import assert from 'node:assert/strict'
import { assertWindow } from './window.mjs'
import { join, resolve } from 'node:path'
import { readFileSync, mkdirSync } from 'node:fs'
import { desktop, resolveElectron } from '../scripts/paths.mjs'
import { temporaryDirectory } from '../scripts/temp.mjs'

const installed = process.env.JAGENT_TEST_EXE
const visible = !!installed || process.env.JAGENT_TEST_VISIBLE === '1'
const executablePath = installed ? resolve(installed) : resolveElectron()
const temp = temporaryDirectory('backend')
const env = { ...process.env, JAGENT_DATA_DIR: temp.path, JAGENT_TEST: visible ? '0' : '1' }
for (const key of ['JAGENT_CONFIG', 'JAGENT_DESKTOP_PORT', 'JAGENT_TOKEN', 'ELECTRON_RUN_AS_NODE'])
  delete env[key]
const errors = []
let app
let p
async function snap(name) {
  if (!process.env.JAGENT_TEST_SCREENSHOTS || !visible) return
  const directory = join(desktop, 'test-results', 'display')
  mkdirSync(directory, { recursive: true })
  await p.waitForTimeout(460)
  await p.screenshot({ path: join(directory, name + '.png'), scale: 'css', timeout: 9000 })
}
try {
  app = await electron.launch({
    executablePath,
    args: installed ? [] : [fixtureApp],
    env,
    timeout: 30000,
    slowMo: visible ? 170 : 0,
  })
  p = await app.firstWindow()
  p.setDefaultTimeout(15000)
  p.on('pageerror', (e) => errors.push(e.message))
  await p.waitForSelector('.shell')
  await assertWindow(app, installed, visible)
  const click = (name, scope = p) => scope.getByRole('button', { name, exact: true }).click()
  const field = (name) => p.getByLabel(name, { exact: true })
  const mast = p.locator('.mast')
  const dialog = p.getByRole('dialog')
  const board = (id) => p.evaluate((id) => window.jagent.call('board', { id }), id)
  const health = await p.evaluate(() => window.jagent.call('health'))
  assert.equal(health.backend.mode, 'demo')
  await click('偏好设置')
  await dialog.getByText('Java 已连接', { exact: true }).waitFor()
  assert((await dialog.innerText()).includes('127.0.0.1:' + health.port))
  await click('重新检测')
  await dialog.getByText('Java 已连接', { exact: true }).waitFor()
  await snap('connection')
  await click('完成', dialog)
  console.log('PASS · actual Java health and port in settings', health.java, health.port)
  await p.keyboard.press('Control+n')
  await field('任务名称').fill('华南仓 · 音箱补货复核')
  await click('补货示例')
  await field('补货商品').selectOption('WH-318')
  await click('创建协作任务')
  await mast.getByText('华南仓 · 音箱补货复核', { exact: true }).waitFor()
  const id = await p.evaluate(
    async () =>
      (await window.jagent.call('boards')).boards.find((b) => b.title === '华南仓 · 音箱补货复核').id,
  )
  const created = await board(id)
  const supply = created.projections.replenishment
  assert.equal(supply.sku, 'WH-318')
  assert.equal(supply.units, 32)
  assert.equal(supply.orderId, 'PO-315')
  const decision = p.locator('.decision-card')
  await decision.getByText('PO-315', { exact: true }).waitFor()
  const summary = await decision.innerText()
  assert.match(summary, /这 12 件/)
  assert.match(summary, /52/)
  assert.match(summary, /40/)
  await snap('decision')
  await decision.locator('.decision-option').filter({ hasText: '确认计入' }).click()
  await click('业务面板', mast)
  const area = p.locator('.bizPage')
  const value = p.locator('.supply-value')
  await value.filter({ hasText: '40' }).waitFor()
  const displayed = await area.innerText()
  for (const item of [supply.sku, supply.warehouse, supply.product, supply.orderId, '84', '32'])
    assert(displayed.includes(item), item)
  assert.doesNotMatch(displayed, /华东仓|PO-208|WH-204|无线降噪耳机/)
  assert(
    (await area.locator('svg[role="img"]').getAttribute('aria-label')).includes(supply.orders.join('、')),
  )
  const view = await board(id)
  const save = JSON.parse(
    readFileSync(join(temp.path, 'workspaces', 'demo', 'boards', id + '.board.json'), 'utf8'),
  )
  assert.equal(save.board.version, view.board.version)
  assert.equal(save.board.data.quantity, '40')
  await click('查看草稿')
  await dialog.getByText(/华南仓 · WH-318/).waitFor()
  assert((await dialog.innerText()).includes('40 件'))
  await p.keyboard.press('Escape')
  console.log('PASS · preset, projections, decision, chart, generated file and saved board agree', id)
  await p.getByText(/已生成 40 件补货草稿/).waitFor({ state: 'hidden' })
  await p.mouse.move(31, 28)
  await snap('south')
  await click('核对模拟申请')
  await dialog.getByText('华南仓 · WH-318', { exact: true }).waitFor()
  assert((await dialog.innerText()).includes('计入 12 件'))
  await snap('confirm')
  await p.keyboard.press('Escape')
  await click('7 天')
  await click('确认重算')
  await area.getByText('已覆盖本期需求', { exact: true }).waitFor()
  const changed = await board(id)
  assert.equal(changed.board.data.quantity, '0')
  assert.equal(changed.board.data.intent, undefined)
  assert.equal(changed.projections.replenishment.demand, 42)
  assert.equal(await area.getByRole('button', { name: '核对模拟申请' }).count(), 0)
  await snap('zero')
  await click('协作', mast)
  await p
    .getByRole('button', { name: /华东仓补货计划/ })
    .first()
    .click()
  await p.locator('.decision-card').getByText('PO-208', { exact: true }).waitFor()
  assert.equal((await board('welcome')).board.data.choice, undefined)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · zero quantity suppresses submission, invalidates prior approval and leaves other boards untouched',
  )
} catch (e) {
  if (p && !p.isClosed()) {
    console.error(
      (
        await p
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-810),
    )
    await snap('error').catch(() => {})
  }
  throw e
} finally {
  if (app) await app.close()
  temp.close()
}
