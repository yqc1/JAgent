// Check the release JAR in two independent JVMs. No credentials or model account.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { mkdtemp, rm, realpath } from 'node:fs/promises'
import { resolve, join, basename, dirname } from 'node:path'
import { tmpdir } from 'node:os'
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
const dir = await mkdtemp(join(tmpdir(), 'jagent-checkpoint-'))
const soak = process.argv.includes('--five-minutes')
let boardId, questionId
async function boot(work) {
  const child = spawn('java', ['-jar', file, '--state-dir', dir, '--managed'], {
    env,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  const done = once(child, 'exit')
  child.stdin.on('error', () => {})
  child.stderr.resume()
  const timer = setTimeout(() => child.kill(), 20000)
  try {
    let origin
    for await (const line of createInterface({ input: child.stdout })) {
      if (line.startsWith('JAgent Playground')) {
        origin = new URL(line.split(' ').at(-1)).origin
        break
      }
    }
    clearTimeout(timer)
    assert.match(origin || '', /^http:\/\/127\.0\.0\.1:[0-9]+$/)
    await work(origin)
  } finally {
    clearTimeout(timer)
    child.stdin.end()
    const end = setTimeout(() => child.kill(), 9000)
    const [code] = await done
    clearTimeout(end)
    assert.equal(code, 0)
  }
}
let browser
try {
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
  for (const pass of [0, 1, 2]) {
    await boot(async (origin) => {
      const get = async (path) => {
        const r = await fetch(origin + '/api/jagent/' + path)
        assert.equal(r.status, 200)
        return r.json()
      }
      if (pass === 2) {
        const travel = await get('panels/travel')
        assert.equal(travel.items.find((c) => c.id === 'BX-1043').status, '已送审')
        assert.equal((await get('boards/' + boardId)).board.tasks.at(-1).status, 'done')
        assert.equal((await get('runs')).length, 0)
        console.log('PASS · accepted report and synthetic receipt restored, no calls replayed')
        return
      }
      const page = await browser.newPage({
        locale: 'zh-CN',
        viewport: { width: 1366, height: 768 },
        reducedMotion: 'reduce',
        serviceWorkers: 'block',
      })
      page.setDefaultTimeout(13000)
      await page.route('**/*', (r) =>
        r
          .request()
          .url()
          .startsWith(origin + '/') && !r.request().headers()['authorization']
          ? r.continue()
          : r.abort(),
      )
      const panel = page.locator('.jg-team-review')
      const by = (name, el = panel) => el.getByRole('button', { name, exact: true })
      try {
        await page.goto(origin)
        await page.locator('[data-id="BX-1043"]').click()
        await page.locator('.jg-widget-launcher').click()
        await by('组队复核', page.locator('.jg-widget-window')).click()
        if (pass === 0) await by('开始协作').click()
        await by('答复并继续').waitFor()
        const data = (await get('boards')).boards
        assert.equal(data.length, 1)
        const b = (await get('boards/' + data[0].id)).board
        assert.equal(b.tasks.at(-1).run, null)
        if (pass === 0) {
          boardId = b.id
          questionId = b.tasks.at(-1).pendingQuestion.id
          assert.equal((await get('runs')).length, 2)
          if (soak) {
            console.log('Soaking the original question for 310 seconds')
            await page.waitForTimeout(310000)
            const preserved = (await get('boards/' + boardId)).board
            assert.equal(preserved.tasks.at(-1).pendingQuestion.id, questionId)
            assert.equal(preserved.version, b.version)
            assert(await by('答复并继续').isVisible())
            console.log('PASS · 310 seconds, unchanged question and board version')
          }
          return
        }
        assert.equal(b.id, boardId)
        assert.equal(b.tasks.at(-1).pendingQuestion.id, questionId)
        assert.equal((await get('runs')).length, 0)
        await by('出差申请').click()
        await by('选用此项目').click()
        await by('答复并继续').click()
        await by('采纳并填入草稿').click()
        await by('撤销填入').click()
        const form = page.locator('.portal-content .jg-panel')
        assert.equal(await form.getByLabel(/归属项目/).inputValue(), '')
        await by('采纳并填入草稿').click()
        assert.match(await form.getByLabel(/归属项目/).inputValue(), /P-204/)
        assert.equal((await get('runs')).length, 1)
        await by('收起助手', page.locator('.jg-widget-window')).click()
        await by('提交复核', form).click()
        await by('允许本次', form).click()
        await page.locator('[data-id="BX-1043"]').getByText('已送审').waitFor()
        console.log(
          'PASS · new JVM, new origin, original question answered once, original readers retained, undo, separate approval',
        )
      } finally {
        await page.close()
      }
    })
  }
} finally {
  await browser?.close()
  const target = await realpath(dir)
  assert.equal(dirname(target), await realpath(tmpdir()))
  assert.match(basename(target), /^jagent-checkpoint-[a-z0-9]{6}$/i)
  await rm(target, { recursive: true, force: true })
}
