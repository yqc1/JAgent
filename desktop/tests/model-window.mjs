import { fixtureApp } from './fixture-app.mjs'
import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { mkdirSync, writeFileSync, existsSync } from 'node:fs'
import { _electron as electron } from 'playwright-core'
import { assertWindow } from './window.mjs'
import { desktop, resolveElectron } from '../scripts/paths.mjs'

export async function modelWindow(path, folder, live = false) {
  const installed = process.env.JAGENT_TEST_EXE
  const silent = process.env.JAGENT_TEST_SILENT === '1'
  if (silent && installed)
    throw Error('Silent checks require the source desktop build. Unset JAGENT_TEST_EXE.')
  const visible = !silent && (live || !!installed || process.env.JAGENT_TEST_VISIBLE === '1')
  const env = { ...process.env, JAGENT_DATA_DIR: path, JAGENT_TEST: visible ? '0' : '1' }
  for (const key of [
    'JAGENT_CONFIG',
    'JAGENT_DESKTOP_PORT',
    'JAGENT_TOKEN',
    'ELECTRON_RUN_AS_NODE',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'JAGENT_API_KEY',
    'JAGENT_LLAMA_SERVER',
    'JAGENT_GGUF_MODEL',
  ])
    delete env[key]
  if (!live) delete env.DEEPSEEK_API_KEY
  // The production host has no fallback workspace. Supply an explicit test configuration
  // with no real model or keys until the settings test applies its own temporary profile.
  if (!installed && !existsSync(join(path, 'models.json'))) {
    mkdirSync(path, { recursive: true })
    env.JAGENT_CONFIG = join(path, 'bootstrap.json')
    writeFileSync(
      env.JAGENT_CONFIG,
      JSON.stringify({
        agents: { assistant: { model: 'local', instructions: 'Isolated desktop test host.' } },
        models: {
          local: {
            provider: 'compatible',
            model: 'test',
            endpoint: 'http://127.0.0.1:1/v1/chat/completions',
            stream: false,
          },
        },
        policy: 'confirmChanges',
        sessionDirectory: 'sessions',
      }),
    )
  }
  const app = await electron.launch({
    executablePath: installed ? resolve(installed) : resolveElectron(),
    args: installed ? [] : silent ? ['--disable-gpu', fixtureApp] : [fixtureApp],
    env,
    timeout: 30000,
    slowMo: visible ? 130 : 0,
  })
  try {
    const page = await app.firstWindow()
    page.setDefaultTimeout(17500)
    const errors = []
    page.on('pageerror', () => errors.push('renderer exception'))
    await page.locator('.shell').waitFor()
    await assertWindow(app, installed, visible)
    const dialog = page.getByRole('dialog')
    const mast = page.locator('.mast')
    const click = (name, root = page) => root.getByRole('button', { name, exact: true }).click()
    const field = (name) => page.getByLabel(name, { exact: true })
    const open = async () => {
      await click('模型与服务', page.locator('aside.rail'))
      await dialog.getByRole('button', { name: '添加模型', exact: true }).waitFor()
      await page.waitForFunction(() => !document.querySelector('.models-dialog .model-list .btn')?.disabled)
    }
    const snap = async (name) => {
      if (!visible || !process.env.JAGENT_TEST_SCREENSHOTS) return
      const target = join(desktop, 'test-results', folder)
      mkdirSync(target, { recursive: true })
      await page.mouse.move(35, 65)
      await page.waitForTimeout(430)
      await page.screenshot({ path: join(target, name + '.png'), scale: 'css', timeout: 10000 })
    }
    const get = (method, payload) =>
      page.evaluate(([key, data]) => window.jagent.call(key, data), [method, payload])
    const lastRun = async () => {
      const [latest] = await get('runs')
      assert(latest)
      return get('run', { id: latest.id })
    }
    const close = async () => {
      // Test profiles contain only synthetic data. Do not leave an unfinished confirmation prompt open.
      await page
        .evaluate(async () => {
          for (const run of await window.jagent.call('runs')) {
            if (['RUNNING', 'WAITING_APPROVAL'].includes(run.status))
              await window.jagent.call('cancel', { id: run.id })
          }
        })
        .catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
      const discard = page.getByRole('button', { name: '放弃更改', exact: true })
      if (await discard.isVisible().catch(() => false)) await discard.click().catch(() => {})
      if (
        await page
          .locator('[role="dialog"]')
          .isVisible()
          .catch(() => false)
      )
        await page.keyboard.press('Escape')
      await page.waitForTimeout(350)
      await app.close()
      assert.deepEqual(errors, [])
    }
    return { app, page, dialog, mast, click, field, open, snap, get, lastRun, close }
  } catch (e) {
    await app.close()
    throw e
  }
}
