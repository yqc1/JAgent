// Drive an independent Spring Boot project built against the packaged Java and Vue libraries.
import assert from 'node:assert/strict'
import { readFileSync, mkdirSync } from 'node:fs'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { resolve, join } from 'node:path'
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
const root =
  process.env.JAGENT_SPRING_PROJECT || readFileSync(resolve('../../dist/spring-consumer.txt'), 'utf8').trim()
const jar = resolve(root, 'target/delivery-review-1.0.0.jar')
const child = spawn('java', ['-jar', jar, '--server.port=0'], {
  windowsHide: true,
  env,
  cwd: root,
  stdio: ['ignore', 'pipe', 'pipe'],
})
const done = once(child, 'exit')
let browser, origin
const tail = []
child.stderr.resume()
try {
  const timeout = setTimeout(() => child.kill(), 45000)
  const lines = createInterface({ input: child.stdout })
  try {
    for await (const line of lines) {
      tail.push(line.slice(0, 220))
      if (tail.length > 10) tail.shift()
      const port = line.match(/Tomcat started on port (\d+)/)
      if (port) {
        origin = 'http://127.0.0.1:' + port[1]
        break
      }
    }
  } finally {
    clearTimeout(timeout)
  }
  assert(origin, tail.join(' '))
  child.stdout.resume()
  browser = await chromium.launch({
    executablePath: browserPath(),
    headless: true,
    env,
    args: [
      '--disable-gpu',
      '--disable-background-networking',
      '--disable-extensions',
      '--renderer-process-limit=2',
    ],
  })
  const page = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 1340, height: 860 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(16000)
  const errors = []
  const events = []
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 150)))
  page.on('response', (r) => {
    const path = new URL(r.url()).pathname
    if (path.endsWith('/events')) events.push(r.status())
    if (r.status() >= 400) errors.push([path, r.status()])
  })
  await page.route('**/*', (r) =>
    r
      .request()
      .url()
      .startsWith(origin + '/')
      ? r.continue()
      : r.abort(),
  )
  const panel = page.locator('.jg-team-review')
  const by = (name) => panel.getByRole('button', { name, exact: true })
  const press = (name) => by(name).click()
  const where = page.getByRole('combobox', { name: 'Receiving dock' })
  const out = resolve(process.env.JAGENT_RESULTS ?? 'test-results')
  mkdirSync(out, { recursive: true })
  const snap = (name) => page.screenshot({ path: join(out, name + '.png'), animations: 'disabled' })
  try {
    await page.goto(origin)
    await press('Start team')
    await by('Resolve').waitFor()
    await snap('spring-choice')
    const list = await page.evaluate(async () => (await (await fetch('/api/jagent/boards')).json()).boards)
    assert.equal(list.length, 1)
    assert.equal(list[0].binding.recordId, 'SO-207')
    // The second session has no access to the board or its events.
    const separate = await browser.newContext()
    const peer = separate.request
    assert.equal((await (await peer.get(origin + '/api/jagent/boards')).json()).boards.length, 0)
    for (const suffix of ['', '/events', '/tasks/T-01/impact']) {
      const denied = await peer.get(origin + '/api/jagent/boards/' + list[0].id + suffix, { timeout: 5000 })
      assert.equal(denied.status(), 404)
    }
    await separate.close()
    await page.reload()
    await press('Notice')
    await press('Use this value')
    await press('Resolve')
    await press('Rework')
    await press('Rerun 2 tasks')
    await panel.getByText('Same conclusion').waitFor()
    await snap('spring-reuse')
    await press('Use in draft')
    await by('Undo draft').waitFor()
    assert.equal(await where.inputValue(), 'Dock C')
    await press('Undo draft')
    assert.equal(await where.inputValue(), '')
    await press('Use in draft')
    await where.selectOption('Dock A')
    await press('Undo draft')
    await panel
      .getByRole('alert')
      .filter({ hasText: /draft changed/ })
      .waitFor()
    assert.equal(await where.inputValue(), 'Dock A')
    assert(events.includes(200), 'No live event stream')
    assert.deepEqual(errors, [])
    console.log(
      'PASS · isolated Spring Boot + Vue app, SSE, separate sessions, rerun, fill, undo, conflicting manual edit',
    )
  } catch (error) {
    console.error('Spring UI errors', errors.slice(-4), (await page.locator('body').innerText()).slice(-480))
    await snap('spring-error')
    throw error
  }
} finally {
  await browser?.close()
  if (child.exitCode === null && child.signalCode === null) child.kill()
  await done
}
