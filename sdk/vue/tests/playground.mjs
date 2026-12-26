// Smoke-test the actual assembled file. No Node development server or external model.
import { strict as assert } from 'node:assert'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { chromium } from 'playwright-core'
import { browserPath } from './host.mjs'

const env = Object.fromEntries(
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
    'JAVA_HOME',
  ]
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
)
const file = resolve(process.env.JAGENT_PLAYGROUND_JAR || '../../dist/jagent-playground.jar')
const child = spawn('java', ['-jar', file, '--managed'], {
  windowsHide: true,
  env,
  stdio: ['pipe', 'pipe', 'pipe'],
})
const done = once(child, 'exit')
child.stderr.resume()
let browser, origin
try {
  const timer = setTimeout(() => child.kill(), 20000)
  for await (const line of createInterface({ input: child.stdout })) {
    if (line.startsWith('JAgent Playground')) {
      origin = new URL(line.split(' ').at(-1)).origin
      break
    }
  }
  clearTimeout(timer)
  assert(origin, 'Run the jar with JDK 21 or newer')
  browser = await chromium.launch({
    executablePath: browserPath(),
    headless: true,
    env,
    args: [
      '--disable-gpu',
      '--disable-extensions',
      '--disable-background-networking',
      '--renderer-process-limit=2',
    ],
  })
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1380, height: 920 },
    reducedMotion: 'reduce',
  })
  const errors = []
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.url().split(origin).at(-1), r.status()])
  })
  page.on('pageerror', (e) => errors.push(e.name))
  await page.route('**/*', (r) => {
    const req = r.request()
    if (req.headers()['authorization'] || !req.url().startsWith(origin + '/')) {
      errors.push('Unexpected credential or destination')
      return r.abort()
    }
    return r.continue()
  })
  page.setDefaultTimeout(12000)
  const panel = page.locator('.jg-team-review')
  const click = (name, el = panel) => el.getByRole('button', { name, exact: true }).click()
  await page.goto(origin)
  try {
    await page.locator('[data-id="BX-1043"]').click()
    await page.locator('.jg-widget-launcher').click()
    await click('组队复核', page.locator('.jg-widget-window'))
    await click('开始协作')
    await click('出差申请')
    await click('选用此项目')
    await click('答复并继续')
    await click('退回一项')
    await click('只重做 2 项')
    await panel
      .getByText(/已更新 · v2/)
      .first()
      .waitFor()
    await click('采纳并填入草稿')
    await panel.getByText(/项目已填入草稿/).waitFor()
    await click('收起助手', page.locator('.jg-widget-window'))
    const form = page.locator('.portal-content .jg-panel')
    assert.match(
      await form
        .getByLabel(/归属项目/)
        .first()
        .inputValue(),
      /P-204/,
    )
    await click('提交复核', form)
    await click('允许本次', form)
    await page.locator('[data-id="BX-1043"]').getByText('已送审').waitFor()
  } catch (e) {
    console.error('Network problems', errors.slice(-6))
    throw e
  }
  assert.deepEqual(errors, [])
  console.log(
    'PASS · single JAR served Vue, protected API, SSE, team handoff, owner decision, partial rerun, local draft and single-use approval',
  )
} finally {
  await browser?.close()
  child.stdin.end()
  const stop = setTimeout(() => child.kill(), 10000)
  const [status] = await done
  clearTimeout(stop)
  assert.equal(status, 0)
}
await assert.rejects(fetch(origin))
console.log('PASS · playground port released')
