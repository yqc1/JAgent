import { strict as assert } from 'node:assert'
import { existsSync, readFileSync, mkdirSync } from 'node:fs'
import { join, resolve, extname } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { chromium } from 'playwright-core'
import { browserPath } from './host.mjs'

let server
let base = process.env.JAGENT_TOUR_URL
if (!base) {
  const dir = resolve('tour-dist')
  const mime = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.webp': 'image/webp',
    '.png': 'image/png',
    '.webm': 'video/webm',
    '.txt': 'text/plain',
  }
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://127.0.0.1').pathname
    if (!/^\/JAgent\/(?:assets\/[\w.-]+|[\w.-]+)?$/.test(path)) {
      res.writeHead(404)
      res.end()
      return
    }
    const file = join(dir, path.substring(8) || 'index.html')
    if (!existsSync(file) || !mime[extname(file)]) {
      res.writeHead(404)
      res.end()
      return
    }
    res.writeHead(200, { 'Content-Type': mime[extname(file)] })
    res.end(readFileSync(file))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + server.address().port + '/JAgent/'
}
const output = resolve(process.env.JAGENT_TOUR_IMAGES || 'test-results/tour')
mkdirSync(output, { recursive: true })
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
  ]
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
)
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
  const page = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 1440, height: 940 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(9000)
  const unexpected = []
  page.on('pageerror', (e) => unexpected.push(e.message.slice(0, 160)))
  page.on('response', (r) => {
    if (r.status() >= 400) unexpected.push(r.status())
  })
  await page.route('**/*', (r) => {
    const url = r.request().url()
    if (!(url.startsWith(base) || url.startsWith('data:')) || r.request().method() !== 'GET') {
      unexpected.push('External request')
      return r.abort()
    }
    return r.continue()
  })
  const by = (name, el = page) => el.getByRole('button', { name, exact: true })
  const click = (name, el) => by(name, el).click()
  const image = async (name) => {
    await page.screenshot({
      path: join(output, name + '.png'),
      animations: 'disabled',
    })
  }
  const fit = async () => {
    const overflow = await page.evaluate(() => [
      document.documentElement.scrollWidth - window.innerWidth,
      ...Array.from(
        document.querySelectorAll('.tour,.jr-task,.jr-pick,button,.jr-graph,.jg-team-review'),
      ).map((el) => el.scrollWidth - el.clientWidth),
    ])
    assert(
      overflow.every((n) => n <= 1),
      JSON.stringify(overflow),
    )
  }
  try {
    await page.goto(base + '?lang=en')
    const desktop = page.locator('[data-download=desktop]')
    await desktop.waitFor()
    const { version } = JSON.parse(
      readFileSync(new URL('../../../desktop/package.json', import.meta.url), 'utf8'),
    )
    assert.equal(
      await desktop.getAttribute('href'),
      'https://github.com/yqc1/JAgent/releases/download/v' +
        version +
        '/JAgent-Desktop-' +
        version +
        '-windows-x64-portable.zip',
    )
    const loaded = async () =>
      page.waitForFunction(() => {
        const img = document.querySelector('.d-product img')
        return img?.complete && img.naturalWidth > 1000
      })
    await loaded()
    await image('desk-home')
    await fit()
    const bundled = process.env.JAGENT_TEST_BUNDLED_FILM === '1'
    if (bundled) {
      await click('Watch demo')
      await page.waitForFunction(() => {
        const v = document.querySelector('video')
        return v?.readyState >= 2 && v.videoWidth > 1000 && v.duration > 30 && v.duration < 32
      })
      await click('Close')
    }
    await click('Web assistant')
    await page.locator('img[src$="desktop-web-review.png"]').first().waitFor()
    await loaded()
    await page.getByRole('link', { name: /Try a form transfer/ }).click()
    await page.getByRole('button', { name: /Alpine Books/ }).click()
    await click('Preview transfer')
    assert.equal(await page.locator('.wt-step dd').first().innerText(), 'Alpine Books')
    await click('Change source')
    await click('Confirm fill')
    await page.locator('.wt-step[data-status="expired"]').waitFor()
    assert.equal(await page.locator('.wt-step dd.empty').count(), 3)
    await click('Refresh preview')
    await click('Confirm fill')
    await page.locator('.wt-step[data-status="filled"]').waitFor()
    assert.match(await page.locator('.wt-step dd').last().innerText(), /next Friday/)
    await image('web-transfer')
    await click('Start again')
    await page.evaluate(() => scrollTo(0, 0))
    await click('Permissions')
    await loaded()
    await click('Enlarge desktop screenshot')
    await page.locator('dialog[open] img').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'hidden' })
    await click('Decisions')
    await loaded()
    await click('Rework')
    await loaded()
    assert.match(await page.locator('.d-under p').innerText(), /70 to 94/)
    await click('中文')
    await click('协作全景')
    await click('自动协作')
    await page.locator('img[src$="desktop-auto-team.png"]').first().waitFor()
    await loaded()
    await image('desk-home-zh')
    await page.locator('.d-steps button').nth(1).click()
    await page.locator('.d-proof img[src*="impact"]').waitFor()
    await image('desk-walkthrough')
    await page.evaluate(() => scrollTo(0, 0))
    for (const width of [1280, 1100, 961, 912, 768, 420, 390, 320]) {
      await page.setViewportSize({ width, height: 850 })
      await fit()
      if (width === 390) await image('desk-phone-zh')
    }
    await click('English')
    await fit()
    await page.setViewportSize({ width: 1440, height: 940 })
    await page.getByRole('link', { name: 'Travel replay' }).click()
    await by('Resolve').waitFor()
    assert(await by('Resolve').isDisabled())
    await fit()
    await image('english')
    await click('Trip request')
    await page.getByText(/Charge the Chengdu/).waitFor()
    await click('Choose project')
    await click('Resolve')
    await by('Rework').waitFor()
    await image('resolved')
    await click('Rework')
    await by('Rerun 2 tasks').waitFor()
    await image('impact')
    await click('Rerun 2 tasks')
    await page.getByText('Reused · v1').waitFor()
    await image('rerun')
    await click('Use in draft')
    await page.getByText('Review accepted', { exact: true }).waitFor()
    await image('approved')
    await click('Undo draft')
    await by('Use in draft').waitFor()
    await click('Supplier delay')
    await page.getByText('A source has changed').waitFor()
    assert.equal(await by('Use in draft').count(), 0)
    await image('stock-stale')
    await click('Rework')
    await click('Rerun 2 tasks')
    await page.getByText('The result changed').waitFor()
    assert.match(await page.locator('[data-field="quantity"]').innerText(), /70 units[\s\S]*94 units/)
    await image('stock')
    await click('Use in draft')
    await page.locator('.case').getByText('94 units', { exact: true }).waitFor()
    await click('Undo draft')
    await page.locator('.case').getByText('70 units', { exact: true }).waitFor()
    await click('Restart')
    await page.getByText('A source has changed').waitFor()
    await click('中文')
    await page.getByText('凭证有更新，请重新核对').waitFor()
    await click('退回一项')
    await click('只重做 2 项')
    await page.getByText('复核结论有变化').waitFor()
    await image('stock-zh')
    await page.setViewportSize({ width: 320, height: 720 })
    await fit()
    await page.setViewportSize({ width: 1440, height: 940 })
    await click('差旅归属')
    await by('答复并继续').waitFor()
    await image('chinese')
    await page.getByRole('button', { name: /云帆培训/ }).click()
    await click('答复并继续')
    await click('采纳并填入草稿')
    await page.getByText(/已采纳复核意见/).waitFor()
    await click('English')
    await by('Resolve').waitFor()
    await page.emulateMedia({ colorScheme: 'dark' })
    await image('dark')
    for (const [width, height] of [
      [1024, 860],
      [800, 980],
      [390, 844],
      [320, 720],
    ]) {
      await page.setViewportSize({ width, height })
      await fit()
      if (width === 390)
        await page.screenshot({
          path: join(output, 'phone.png'),
          fullPage: true,
        })
    }
    assert.deepEqual(unexpected, [])
    console.log(
      'PASS · desktop landing, download, screenshots, English and Chinese · both evidence choices · supplier delay · guarded draft undo · 320–1440px · local-only replay',
    )
  } catch (e) {
    console.error(
      'Tour diagnostics',
      unexpected.slice(-5),
      (await page.locator('body').innerText()).slice(-395),
    )
    await image('failed')
    throw e
  }
} finally {
  await browser?.close()
  server?.closeAllConnections()
  server?.close()
}
