import { fixtureApp } from './fixture-app.mjs'
import assert from 'node:assert/strict'
import { assertWindow } from './window.mjs'
import { _electron as electron } from 'playwright-core'
import { withExpenseService } from '../scripts/expense.mjs'
import { join, resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
import { desktop, resolveElectron } from '../scripts/paths.mjs'

const installed = process.env.JAGENT_TEST_EXE
const visible = !!installed || process.env.JAGENT_TEST_VISIBLE === '1'
await withExpenseService(async (env) => {
  const url = 'http://127.0.0.1:' + env.JAGENT_DESKTOP_PORT + '/v1/panels/expense'
  assert.equal((await fetch(url)).status, 401)
  const app = await electron.launch({
    executablePath: installed ? resolve(installed) : resolveElectron(),
    args: installed ? [] : [fixtureApp],
    env: { ...env, JAGENT_TEST: visible ? '0' : '1' },
    slowMo: visible ? 150 : 0,
  })
  try {
    const p = await app.firstWindow()
    const errors = []
    p.on('pageerror', (error) => errors.push(error.message))
    p.setDefaultTimeout(15000)
    await p.waitForSelector('.shell')
    await assertWindow(app, installed, visible)
    const read = async (path) => {
      const response = await fetch('http://127.0.0.1:' + env.JAGENT_DESKTOP_PORT + '/v1/' + path, {
        headers: { Authorization: 'Bearer ' + env.JAGENT_TOKEN },
        redirect: 'error',
        signal: AbortSignal.timeout(4000),
      })
      assert.equal(response.status, 200)
      return response.json()
    }
    const snap = async (name) => {
      if (!visible || !process.env.JAGENT_TEST_SCREENSHOTS) return
      const dir = join(desktop, 'test-results', 'expense')
      mkdirSync(dir, { recursive: true })
      await p.waitForTimeout(540)
      await p.screenshot({ path: join(dir, name + '.png'), scale: 'css', timeout: 9000 })
    }
    assert.equal((await read('panels/expense')).items[0].status, '待提交')
    const click = (name, scope = p) => scope.getByRole('button', { name, exact: true }).click()
    const runtime = await p.evaluate(() => window.jagent.call('runtime'))
    assert.equal(runtime.mode, 'external')
    assert(!JSON.stringify(runtime).includes(env.JAGENT_TOKEN))
    const roles = await p.evaluate(async () => (await window.jagent.call('boards')).library.roles)
    assert.deepEqual(
      roles.map((r) => r.id),
      ['finance'],
    )
    assert(roles[0].tools.includes('lookup_claim'))
    assert(!roles[0].tools.includes('submit'))
    await click('业务面板', p.locator('.mast'))
    assert.equal(await p.getByLabel('报销单号', { exact: true }).inputValue(), 'BX-1042')
    await click('核对材料')
    await p.locator('.result-copy:visible').filter({ hasText: '已附发票' }).waitFor()
    await click('提交复核')
    await click('发起审批')
    await p.getByRole('button', { name: '允许本次调用', exact: true }).waitFor()
    const [pending] = await read('runs')
    assert.equal(pending.status, 'WAITING_APPROVAL')
    assert.equal((await read('panels/expense')).items[0].status, '待提交')
    await snap('approval')
    await click('允许本次调用')
    await p.locator('.result-copy:visible').filter({ hasText: '已提交复核' }).waitFor()
    await p.locator('.record-item').filter({ hasText: '已提交' }).waitFor()
    assert.equal((await read('runs/' + pending.id)).run.status, 'SUCCEEDED')
    assert.equal((await read('panels/expense')).items[0].status, '已提交')
    await snap('submitted')
    assert.deepEqual(errors, [])
  } finally {
    await app.close()
  }
  const remaining = await fetch(url, { headers: { Authorization: 'Bearer ' + env.JAGENT_TOKEN } })
  assert.equal(remaining.status, 200)
  assert.equal((await remaining.json()).items[0].status, '已提交')
  console.log(
    'PASS · independent Java service, custom agent and panel, approved mutation and service lifetime',
  )
})
