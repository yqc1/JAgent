import { withBoardService } from './board-service.mjs'
import { fixtureApp } from './fixture-app.mjs'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { _electron as electron } from 'playwright-core'
import { desktop, resolveElectron } from '../scripts/paths.mjs'

const temp = temporaryDirectory('e2e')
const data = temp.path
process.once('exit', () => temp.close())
const executablePath = resolveElectron()
const screenshots = join(desktop, 'test-results')
export async function withBoards(test) {
  await withBoardService((host) => test({ ...host, launch: (run, options) => launch(host, run, options) }))
}
export const errors = []
async function launch(host, test, { graphics = false } = {}) {
  const env = {
    ...process.env,
    JAGENT_TEST: '1',
    JAGENT_DATA_DIR: data,
    JAGENT_DESKTOP_PORT: host.port,
    JAGENT_TOKEN: host.token,
  }
  for (const key of [
    'JAGENT_CONFIG',
    'ELECTRON_RUN_AS_NODE',
    'DEEPSEEK_API_KEY',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'JAGENT_API_KEY',
  ])
    delete env[key]
  const app = await electron.launch({
    executablePath,
    args: graphics ? [fixtureApp] : ['--disable-gpu', fixtureApp],
    env,
    timeout: 30000,
  })
  const page = await app.firstWindow({ timeout: 20000 })
  page.setDefaultTimeout(11000)
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 300))
  })
  const size = async (width, height) => {
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
      [width, height],
    )
    await page.waitForFunction((w) => Math.abs(innerWidth - w) < 6, width)
  }
  const snap = async (name, always = false) => {
    if (!always && !process.env.JAGENT_TEST_SCREENSHOTS) return
    mkdirSync(screenshots, { recursive: true })
    // Hidden windows don't receive regular animation frames. Finish only short entry transitions.
    await page.evaluate(async () => {
      await document.fonts.ready
      for (const animation of document.getAnimations()) {
        if ((animation.effect?.getComputedTiming().endTime ?? Infinity) <= 500) animation.finish()
      }
    })
    const b64 = await app.evaluate(async ({ BrowserWindow }) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents
      const options = { stayHidden: true, stayAwake: true }
      await wc.capturePage(undefined, options)
      wc.invalidate()
      await new Promise((resolve) => setTimeout(resolve, 420))
      return (await wc.capturePage(undefined, options)).resize({ width: 1500 }).toPNG().toString('base64')
    })
    writeFileSync(join(screenshots, name + '.png'), Buffer.from(b64, 'base64'))
  }
  try {
    await page.waitForSelector('.shell', { timeout: 20000 })
    await test(page, size, snap, app)
  } catch (error) {
    console.error('UI errors', errors)
    console.error('Visible content', (await page.locator('body').innerText()).slice(-1100))
    await snap('error', true).catch(() => {})
    throw error
  } finally {
    await page
      .evaluate(() => {
        window.onbeforeunload = null
      })
      .catch(() => {})
    await app.close()
  }
}
