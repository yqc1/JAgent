// Explicit opt-in check for a machine with an authenticated GitHub CLI. Never print account or key.
import assert from 'node:assert/strict'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { accessWindow, locked } from './access-window.mjs'
const tmp = temporaryDirectory('identity')
let ui
try {
  ui = await accessWindow(tmp.path)
  const { page, click } = ui
  await locked(page, 'login')
  const initial = await page.evaluate(() => window.jagent.identity('current'))
  assert.ok(initial.cli && !initial.account)
  await click('使用 GitHub CLI 登录')
  await page.locator('[data-access="provider"]').waitFor({ timeout: 35000 })
  await locked(page, 'provider')
  const state = await page.evaluate(() => window.jagent.identity('current'))
  assert.deepEqual(Object.keys(state.account).sort(), ['id', 'login', 'via'])
  assert.equal(state.account.via, 'cli')
  assert(
    await page
      .locator('.access-profile')
      .getByText('@' + state.account.login, { exact: true })
      .isVisible(),
  )
  await click('切换账号')
  await locked(page, 'login')
  assert.deepEqual(await page.evaluate(() => window.jagent.identity('current')), initial)
  console.log('PASS · real GitHub CLI sign-in, provider required, logout returns to locked screen')
} finally {
  await ui?.close()
  tmp.close()
}
