import { _electron as electron } from 'playwright-core'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { desktop, resolveElectron } from '../scripts/paths.mjs'
import assert from 'node:assert/strict'

// Start hidden with an isolated userData directory. No real provider, session or inherited API key.
export async function accessWindow(root, entry = desktop, extra = {}) {
  const env = Object.fromEntries(
    [
      'SystemRoot',
      'WINDIR',
      'HOME',
      'USERPROFILE',
      'TEMP',
      'TMP',
      'Path',
      'PATH',
      'APPDATA',
      'LOCALAPPDATA',
      'ProgramFiles',
      'ProgramW6432',
      'JAVA_HOME',
      'JAGENT_JAVA_HOME',
      'LANG',
      'HTTPS_PROXY',
      'NO_PROXY',
      'ELECTRON_OVERRIDE_DIST_PATH',
    ]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  )
  const app = await electron.launch({
    executablePath: resolveElectron(),
    args: [entry],
    env: { ...env, ...extra, JAGENT_DATA_DIR: root, JAGENT_TEST: '1' },
    timeout: 35000,
  })
  const page = await app.firstWindow({ timeout: 20000 })
  const errors = []
  page.setDefaultTimeout(18000)
  page.on('pageerror', () => errors.push('renderer exception'))
  const button = (name) => page.getByRole('button', { name, exact: true })
  const click = (name) => button(name).click()
  const field = (name) => page.getByLabel(name, { exact: true })
  async function resize(width, height) {
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
      [width, height],
    )
    await page.waitForFunction((w) => Math.abs(innerWidth - w) < 6, width)
  }
  async function snap(name) {
    if (!process.env.JAGENT_TEST_SCREENSHOTS || entry === desktop) return
    const dir = join(desktop, 'test-results', 'access')
    mkdirSync(dir, { recursive: true })
    await page.evaluate(async () => {
      await document.fonts.ready
      for (const effect of document.getAnimations())
        if (effect.effect?.getComputedTiming().endTime <= 500) effect.finish()
    })
    const data = await app.evaluate(async ({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents
      const options = { stayHidden: true, stayAwake: true }
      // Hidden Chromium windows occasionally lose their surface during a resize.
      // Retry the capture only, never the user action or a model request.
      for (let attempt = 0; ; attempt++) {
        try {
          await wc.capturePage(undefined, options)
          wc.invalidate()
          await new Promise((resolve) => setTimeout(resolve, 320))
          return (await wc.capturePage(undefined, options)).toPNG().toString('base64')
        } catch (error) {
          if (attempt >= 2 || !String(error).includes('UnknownVizError')) throw error
          wc.invalidate()
          await new Promise((resolve) => setTimeout(resolve, 500))
        }
      }
    })
    writeFileSync(join(dir, name + '.png'), Buffer.from(data, 'base64'))
  }
  async function close() {
    await page
      .evaluate(() => {
        window.onbeforeunload = null
      })
      .catch(() => {})
    await app.close()
    assert.deepEqual(errors, [])
  }
  return { app, page, button, click, field, resize, snap, close }
}

export async function locked(page, stage) {
  await page.locator('[data-access="' + stage + '"]').waitFor()
  assert.equal(await page.locator('.shell').count(), 0)
  const denied = await page.evaluate(async (s) => {
    const api = window.jagent
    const attempts = [
      () => api.call('runtime'),
      () => api.call('health'),
      () => api.call('employeeDirectory', { namespace: 'none' }),
      () => api.call('saveEmployees', { namespace: 'none', snapshot: { revision: 0, entries: [] } }),
      () => api.call('boards'),
      () => api.sessionAccess('other', 'chat', 'full'),
      () => api.connect('config'),
      () => api.connect('restart'),
      () => api.connect('startup'),
      () => api.pickLocal('files'),
      () => api.openLocal(null),
      () => api.showLocal(),
      () => api.pickModelFile('server'),
      () => api.web('open', { kind: 'source', start: 'https://orders.example.com/' }),
    ]
    if (s === 'login')
      attempts.push(
        () => api.resume(),
        () => api.resetModels(),
        () => api.modelBook(),
        () => api.listModels({}),
        () => api.testModel({}),
        () => api.applyModels({}),
      )
    const result = await Promise.allSettled(attempts.map((test) => test()))
    return result.every((r) => r.status === 'rejected' && /先登录|先验证/.test(String(r.reason)))
  }, stage)
  assert(denied, 'The desktop host must deny pre-workspace operations')
}
