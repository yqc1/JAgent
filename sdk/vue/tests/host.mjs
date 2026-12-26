import { chromium } from 'playwright-core'
import { existsSync, mkdirSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { startDemo } from '../scripts/demo.mjs'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export function browserPath() {
  const executablePath = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  ].find((f) => f && existsSync(f))
  if (!executablePath) throw Error('Set CHROME_PATH to a Chromium browser')
  return executablePath
}
export async function runHost(scenario) {
  const executablePath = browserPath()
  const dir = process.env.JAGENT_DEMO_DIR ? resolve(process.env.JAGENT_DEMO_DIR) : undefined
  const demo = await startDemo({ dir })
  const out = resolve(process.env.JAGENT_RESULTS ?? 'test-results')
  mkdirSync(out, { recursive: true })
  let browser, page
  const errors = [],
    requests = [],
    external = [],
    events = [],
    network = []
  const browserEnv = Object.fromEntries(
    [
      'TEMP',
      'TMP',
      'USERPROFILE',
      'SystemRoot',
      'WINDIR',
      'LOCALAPPDATA',
      'APPDATA',
      'HOME',
      'PATH',
      'Path',
      'LANG',
      'ProgramFiles',
    ]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  )
  try {
    browser = await chromium.launch({
      executablePath,
      headless: true,
      env: browserEnv,
      args: [
        '--disable-gpu',
        '--disable-background-networking',
        '--disable-extensions',
        '--disable-sync',
        '--no-first-run',
        '--disable-default-apps',
        '--renderer-process-limit=2',
      ],
    })
    const context = await browser.newContext({
      locale: 'zh-CN',
      viewport: { width: 1376, height: 934 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    await context.route('**/*', async (route) => {
      const url = new URL(route.request().url())
      if (url.origin !== demo.origin && !['blob:', 'data:'].includes(url.protocol)) {
        external.push(url.hostname)
        return route.abort()
      }
      await route.continue()
    })
    context.on('request', (r) => {
      const url = new URL(r.url())
      if (url.pathname.startsWith('/api/'))
        requests.push({
          method: r.method(),
          path: url.pathname,
          headers: r.headers(),
          data: r.postDataJSON(),
        })
    })
    context.on('response', (r) => {
      network.push([new URL(r.url()).pathname, r.status()])
      if (r.url().endsWith('/events')) events.push(r.status())
    })
    context.on('requestfailed', (r) => network.push([new URL(r.url()).pathname, r.failure()?.errorText]))
    page = await context.newPage()
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (msg) => {
      if (
        msg.type() === 'warning' ||
        (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource:'))
      )
        errors.push(msg.text().slice(0, 350))
    })
    page.setDefaultTimeout(18000)
    page.on('crash', () => errors.push('Renderer crashed'))
    const snap = async (name, fullPage = true) => {
      await page.evaluate(() => document.fonts.ready)
      await page.screenshot({ path: join(out, name + '.png'), fullPage, animations: 'disabled' })
    }
    const button = (name, scope = page) => scope.getByRole('button', { name, exact: true })
    const field = (label, scope = page) => scope.getByLabel(label, { exact: true })
    const click = async (name, scope = page) => button(name, scope).click()
    async function settled(predicate, desc) {
      for (let i = 0; i < 100; i++) {
        if (await predicate()) return
        await delay(90)
      }
      throw Error('Timed out waiting for ' + desc)
    }
    const fit = async () => {
      const result = await page.evaluate(() => [
        document.documentElement.clientWidth,
        document.documentElement.scrollWidth,
        ...Array.from(document.querySelectorAll('.jg-kit'))
          .filter((e) => e.clientWidth)
          .map((e) => e.scrollWidth - e.clientWidth),
      ])
      assert.ok(
        result[1] <= result[0] + 1 && result.slice(2).every((d) => d <= 1),
        'Overflow ' + JSON.stringify(result),
      )
    }
    await page.goto(demo.origin)
    await scenario({ page, demo, context, snap, click, button, field, requests, events, fit, settled })
    assert.deepEqual(external, [], 'No third-party requests')
    assert.deepEqual(errors, [], 'No page errors')
    assert.ok(requests.every((r) => !r.headers.authorization && !r.headers['x-api-key']))
    console.log('PASS · no window errors, cross-origin requests or service credentials in browser requests')
  } catch (e) {
    console.error('Page errors', errors.slice(0, 5), 'Recent requests', network.slice(-8))
    if (page && !page.isClosed()) {
      console.error(
        (
          await page
            .locator('body')
            .innerText()
            .catch(() => '')
        ).slice(-720),
      )
      await page.screenshot({ path: join(out, 'failure.png'), fullPage: true }).catch(() => {})
    }
    throw e
  } finally {
    await browser?.close()
    await demo.close()
  }
}
