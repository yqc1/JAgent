import assert from 'node:assert/strict'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { fixtureApp } from './fixture-app.mjs'
import { accessWindow, locked } from './access-window.mjs'

const home = temporaryDirectory('browser-login')
let ui
try {
  ui = await accessWindow(home.path, fixtureApp, { JAGENT_FIXTURE_ID: '701', JAGENT_FIXTURE_LOGIN: 'code' })
  {
    const { page, click, resize, field, button, snap } = ui
    await locked(page, 'login')
    assert.equal(
      await ui.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()),
      false,
    )
    await resize(1460, 900)
    await snap('login-web')
    await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
    for (const [w, h] of [
      [1502, 939],
      [1024, 700],
      [860, 600],
    ]) {
      await resize(w, h)
      const layout = await page.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect()
        const surface = box('.access-surface')
        const side = document.querySelector('.access-side')
        const primary = box('.github-primary')
        const secondary = box('.github-local')
        return {
          centered: Math.abs(surface.left * 2 + surface.width - innerWidth) < 2,
          fits:
            surface.width <= 1161 &&
            surface.top >= 38 &&
            surface.bottom <= innerHeight &&
            side.scrollHeight <= side.clientHeight + 1 &&
            side.scrollWidth <= side.clientWidth + 1,
          aligned:
            primary.left === secondary.left &&
            primary.right === secondary.right &&
            primary.height >= 42 &&
            secondary.top > primary.bottom &&
            primary.left === box('.access-steps').left,
        }
      })
      assert.deepEqual(layout, { centered: true, fits: true, aligned: true })
      if (w === 1502) await snap('login-light')
      if (w === 860) await snap('login-compact')
    }
    await resize(1360, 884)
    console.log('PASS · login aligned across compact, medium and wide windows')

    await click('通过 GitHub 网页登录')
    await page.getByText(/仓库读写/).waitFor()
    await snap('login-permissions')
    await click('返回')
    assert(!(await page.evaluate(() => window.jagent.identity('current'))).pending)
    await resize(860, 600)
    await click('通过 GitHub 网页登录')
    await click('获取网页授权码')
    await button('复制并打开 GitHub').waitFor()
    await locked(page, 'login')
    const fits = await page.evaluate(() => [
      document.documentElement.scrollWidth - innerWidth,
      ...Array.from(
        document.querySelectorAll('.access-side,.access-actions,.login-code,.access-actions button'),
      ).map((e) => e.scrollWidth - e.clientWidth),
    ])
    assert(fits.every((w) => w <= 1))
    await snap('login-small')
    await click('取消登录')
    await button('通过 GitHub 网页登录').waitFor()
    assert(!(await page.evaluate(() => window.jagent.identity('current'))).pending)
    await resize(1360, 884)
    await click('通过 GitHub 网页登录')
    await click('获取网页授权码')
    await button('复制并打开 GitHub').waitFor()
    await snap('login-approval')
    await click('复制并打开 GitHub')
    await field('API Key').waitFor()
    await locked(page, 'provider')
    await snap('provider-light')
    const current = await page.evaluate(() => window.jagent.access())
    assert.equal(current.identity.account.via, 'cli')
    assert(!current.identity.pending)
    await click('切换账号')
    await locked(page, 'login')
    assert.equal(await page.getByLabel('设备验证码').count(), 0)
    console.log(
      'PASS · browser sign-in consent, cancellation, simulated code copy, login on approval and account switch',
    )
  }
  await ui.close()
  ui = await accessWindow(home.path, fixtureApp, { JAGENT_FIXTURE_ID: '702', JAGENT_FIXTURE_LOGIN: 'web' })
  {
    const { page, click, field } = ui
    await locked(page, 'login')
    await click('通过 GitHub 网页登录')
    await field('API Key').waitFor()
    await locked(page, 'provider')
    const state = await page.evaluate(() => window.jagent.access())
    assert.equal(state.identity.account.via, 'web')
    assert.equal(state.identity.account.id, 702)
    assert(!state.identity.pending)
    assert(!JSON.stringify(state).includes('fixture-only'))
    console.log(
      'PASS · real loopback callback and renderer transition with a simulated OAuth provider, no key bypass',
    )
  }
} finally {
  await ui?.close()
  home.close()
}
