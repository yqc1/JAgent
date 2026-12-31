import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join, resolve, delimiter, dirname, basename } from 'node:path'
import {
  mkdirSync,
  copyFileSync,
  readFileSync,
  realpathSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import vue from '@vitejs/plugin-vue'
import { npm, pack, pkg, root, repo } from '../scripts/starter.mjs'
import { browserPath } from './host.mjs'

// A clean consumer uses the tarball and a loopback Java host with real independent lockfiles.
// Only the browser and server use the short-lived session. No desktop or model account is read.
const base = realpathSync(tmpdir())
const dir = mkdtempSync(join(base, 'jagent-host-'))
const jar = resolve(
  process.env.JAGENT_KNOWLEDGE_JAR || join(repo, 'jagent-server/target/jagent-server-0.12.0-all.jar'),
)
const out = process.env.JAGENT_KNOWLEDGE_RESULT_DIR
if (out) mkdirSync(out, { recursive: true })
let server, browser, closed
const json = (file) => JSON.parse(readFileSync(file, 'utf8'))
const records = ['desktop', 'sdk/vue'].map((part) => json(join(repo, part, 'package-lock.json')))
const count = (data) => Object.keys(data.packages).filter(Boolean).length
try {
  const archive = process.env.JAGENT_CONSUMER_TGZ ? resolve(process.env.JAGENT_CONSUMER_TGZ) : pack(dir)
  if (dirname(archive) !== dir) copyFileSync(archive, join(dir, basename(archive)))
  writeFileSync(
    join(dir, 'package.json'),
    JSON.stringify({
      private: true,
      type: 'module',
      dependencies: { vue: pkg.devDependencies.vue, '@jagent/vue': 'file:./' + basename(archive) },
    }),
  )
  npm(dir, 'install', '--prefer-offline', '--ignore-scripts', '--no-fund', '--no-audit')
  copyFileSync(join(dir, 'node_modules/@jagent/vue/example/KnowledgeReviewPanel.vue'), join(dir, 'Panel.vue'))
  writeFileSync(
    join(dir, 'app.js'),
    `
 import {createApp,h,shallowRef} from 'vue'
 import Panel from './Panel.vue'
 const active=shallowRef()
 window.selectTask=task=>{active.value=task}
 createApp({setup:()=>()=>active.value?h(Panel,{...active.value,scopeKey:active.value.draft,onPublished:p=>window.published=p}):null}).mount('main')
 `,
  )
  await build({
    root: dir,
    configFile: false,
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [vue()],
    logLevel: 'error',
    build: {
      lib: { entry: join(dir, 'app.js'), fileName: () => 'panel.js', cssFileName: 'panel', formats: ['es'] },
    },
  })
  writeFileSync(
    join(dir, 'dist/index.html'),
    '<meta charset="utf-8"><link rel="stylesheet" href="/panel.css"><main></main><script type="module" src="/panel.js"></script>',
  )
  execFileSync(
    'javac',
    ['--release', '21', '-encoding', 'UTF-8', '-cp', jar, '-d', dir, join(root, 'tests/KnowledgeHost.java')],
    { windowsHide: true, stdio: ['ignore', 'ignore', 'inherit'] },
  )
  server = spawn('java', ['-cp', [dir, jar].join(delimiter), 'KnowledgeHost', repo, dir], {
    cwd: dir,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  closed = once(server, 'exit')
  const stream = createInterface({ input: server.stdout })
  const first = await Promise.race([
    once(stream, 'line'),
    closed.then(() => {
      throw Error('Review host did not start')
    }),
  ])
  const { origin, session, tasks } = JSON.parse(first[0])
  assert.equal(tasks.length, 2)
  browser = await chromium.launch({
    executablePath: browserPath(),
    headless: true,
    args: ['--disable-background-networking', '--no-first-run'],
  })
  const context = await browser.newContext({ viewport: { width: 910, height: 940 }, colorScheme: 'light' })
  await context.addCookies([
    { name: 'review', value: session, url: origin, httpOnly: true, sameSite: 'Strict' },
  ])
  const page = await context.newPage()
  page.setDefaultTimeout(12000)
  const calls = [],
    errors = []
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 100)))
  page.on('response', (r) => {
    if (r.url().startsWith(origin + '/api/reviews/')) calls.push([r.url().split('/').at(-1), r.status()])
  })
  const response = await page.goto(origin)
  assert.equal(response.status(), 200)
  assert.deepEqual(errors, [])
  await page.waitForFunction(() => typeof window.selectTask === 'function')
  const select = (i) => page.evaluate((task) => window.selectTask(task), tasks[i])
  const inspect = async (i, name) => {
    const lock = records[i]
    await page.getByRole('heading', { name: lock.name + ' · 依赖清单核对' }).waitFor()
    const path = 'node_modules/' + name
    await page.locator('.jg-kn-trigger').click()
    const text = await page.locator('.jg-kn-source').innerText()
    assert.equal(await page.locator('.jg-kn-source mark').innerText(), path)
    const { version, license } = lock.packages[path]
    assert.deepEqual(JSON.parse(text), { path, version, license })
    assert(await page.getByText('受影响的记录 · ' + count(lock), { exact: true }).isVisible())
  }
  await select(0)
  await inspect(0, 'react')
  assert.equal(await page.getByRole('button', { name: '确认发布 v1' }).count(), 0)
  const key = page.getByRole('searchbox', { name: '按记录主键筛选' })
  const rows = page.locator('.jg-kn-impact')
  assert.equal(await rows.count(), 8)
  const firstPage = await rows.allTextContents()
  await page.getByRole('button', { name: '下一页' }).click()
  assert.notDeepEqual(await rows.allTextContents(), firstPage)
  await key.fill('node_modules/react')
  await page.getByText('path=node_modules/react', { exact: true }).first().waitFor()
  // Confirm that the real host itself refuses publication from this read-only assignment.
  const denied = await page.evaluate(async (task) => {
    const op = async (action, extra = {}) =>
      fetch('/api/reviews/' + task.draft + '/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': task.csrfToken },
        body: JSON.stringify({ library: task.library, draft: task.draft, keep: [], ...extra }),
      })
    const row = await (await op('review')).json()
    return (await op('publish', { revision: row.revision })).status
  }, tasks[0])
  assert.equal(denied, 403)
  calls.length = 0
  await select(1)
  await inspect(1, 'vue')
  assert.deepEqual(
    calls,
    [
      ['review', 200],
      ['read', 200],
    ],
    'One coherent permission-bound request per operation',
  )
  console.log(
    'Switched from ' +
      count(records[0]) +
      ' to ' +
      count(records[1]) +
      ' dependency records, read-only publication denied.',
  )
  assert.equal(await key.inputValue(), '')
  assert.equal(await rows.count(), 8)
  await page.getByRole('button', { name: /^待核实 / }).click()
  await page.getByText('没有匹配的记录').waitFor()
  await page.getByRole('button', { name: /^全部 / }).click()
  await key.fill('node_modules/vue')
  if (out) await page.screenshot({ path: join(out, '30-business-review.png'), fullPage: true })
  const chosen = rows
    .filter({ hasText: 'path=node_modules/vue' })
    .filter({ has: page.getByText('path=node_modules/vue', { exact: true }) })
  await chosen.getByRole('checkbox').check()
  await page.getByText('仅保留这些条件').first().waitFor()
  await page.setViewportSize({ width: 385, height: 775 })
  await key.fill('node_modules/typescript')
  await page.getByText('path=node_modules/typescript', { exact: true }).waitFor()
  assert.equal(await page.locator('.jg-kn-kept').innerText(), 'path=node_modules/vue')
  assert.equal(await rows.getByRole('checkbox').isChecked(), false)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  if (out) await page.screenshot({ path: join(out, '31-business-mobile.png'), fullPage: true })
  await page.getByRole('button', { name: '确认发布 v1' }).click()
  await page.locator('.jg-kn-success').waitFor()
  const result = await page.evaluate(() => window.published)
  assert.equal(result.version, 1)
  assert.equal(result.content.checks.length, 1)
  assert.deepEqual(result.content.checks[0].fields, {
    version: records[1].packages['node_modules/vue'].version,
  })
  assert.equal(calls.filter(([op]) => op === 'publish').length, 1)
  assert.deepEqual(errors, [])
  if (out)
    writeFileSync(
      join(out, 'business.json'),
      JSON.stringify(
        {
          records: records.map(count),
          readOnlyDenied: denied === 403,
          requests: calls,
          version: result.version,
          kept: result.content.checks[0].fields,
          passed: true,
        },
        null,
        2,
      ),
    )
  console.log(
    'PASS · installed Vue SDK → HTTP → KnowledgeReviewAccess → SQLite · saved only the selected version',
  )
} finally {
  await browser?.close()
  if (server && closed) {
    server.stdin.end()
    await closed
  }
  const tmp = realpathSync(dir)
  if (dirname(tmp) !== base || !basename(tmp).startsWith('jagent-host-'))
    throw Error('Unexpected scratch directory')
  rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
}
