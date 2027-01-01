// Gate integration with the real preload, Java provider and encrypted storage, plus local identity and HTTP fixtures.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { fixtureApp } from './fixture-app.mjs'
import { accessWindow, locked } from './access-window.mjs'

const tmp = temporaryDirectory('access')
let key = randomBytes(24).toString('hex')
let revoked = false
let catalogOffline = false
const calls = []
const server = createServer(async (req, res) => {
  let text = ''
  for await (const piece of req) text += piece
  const body = text ? JSON.parse(text) : {}
  const ok = !revoked && req.headers.authorization === 'Bearer ' + key
  calls.push({ method: req.method, path: req.url, ok, body })
  const reply = (response, status = 200) => {
    res.writeHead(status, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify(response))
  }
  if (!ok) return reply({ error: 'refused' }, 401)
  if (req.url === '/v1/models' && catalogOffline) return reply({ error: 'no model list' }, 404)
  if (req.url === '/v1/models') return reply({ data: [{ id: 'test-chat' }, { id: 'test-summary' }] })
  if (req.url !== '/v1/chat/completions' || body.model !== 'test-chat') return reply({}, 404)
  return reply({
    choices: [{ index: 0, message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 6, completion_tokens: 1 },
  })
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const endpoint = 'http://127.0.0.1:' + server.address().port + '/v1'
const posts = () => calls.filter((c) => c.method === 'POST')
const home = join(tmp.path, 'profiles', 'github-101')
const saved = join(home, 'models.json')
let ui
async function launch(id, extra = {}) {
  ui = await accessWindow(tmp.path, fixtureApp, { JAGENT_FIXTURE_ID: String(id), ...extra })
  await locked(ui.page, 'login')
  return ui
}
async function close() {
  const current = ui
  ui = null
  await current?.close()
}
async function fit(page) {
  const layout = await page.evaluate(() => {
    const side = document.querySelector('.access-side')
    return [
      document.documentElement.scrollWidth - innerWidth,
      side.scrollWidth - side.clientWidth,
      ...Array.from(document.querySelectorAll('.access-providers button,.access-submit,.github-primary')).map(
        (e) => e.scrollWidth - e.clientWidth,
      ),
    ]
  })
  assert(
    layout.every((n) => n <= 1),
    'Access content must fit horizontally',
  )
}
async function noSecrets(page) {
  const state = await page.evaluate(async () =>
    JSON.stringify([
      localStorage,
      sessionStorage,
      document.body.innerText,
      await window.jagent.modelBook(),
      await window.jagent.access(),
    ]),
  )
  assert(!state.includes(key))
  for (const name of ['models.json', 'inference/local.json'])
    assert(!readFileSync(join(home, name), 'utf8').includes(key))
}
try {
  // The production bundle ignores fixture environment values, saved startup paths and debug flags.
  ui = await accessWindow(tmp.path, undefined, {
    JAGENT_FIXTURE_ID: '404',
    JAGENT_CONFIG: 'absent.json',
    JAGENT_DESKTOP_PORT: '12345',
  })
  await locked(ui.page, 'login')
  await close()
  {
    const { page, click, field, snap, resize, button } = await launch(101)
    await resize(1500, 938)
    await snap('login')
    await fit(page)
    assert(!existsSync(saved))
    await click('使用 GitHub CLI 登录')
    await locked(page, 'provider')
    await field('API Key').waitFor()
    assert.equal(await field('API Key').getAttribute('type'), 'password')
    assert(await button('验证并进入工作台').isDisabled())
    await snap('providers')
    await resize(860, 600)
    await fit(page)
    await snap('compact')
    assert(await page.locator('.access-side').evaluate((s) => s.scrollHeight <= s.clientHeight + 1))
    const example = button('体验办公室')
    const popover = page.getByRole('dialog')
    const initialCalls = calls.length
    await example.press('Enter')
    await popover.locator('.office-stage[data-renderer]').waitFor()
    await locked(page, 'provider')
    assert.match(await popover.innerText(), /建议补货 70 件/)
    await click('模拟到货延期')
    assert.match(await popover.innerText(), /建议补货 94 件/)
    await snap('provider-example')
    await page.keyboard.press('Escape')
    await popover.waitFor({ state: 'hidden' })
    await page.waitForFunction(() => document.activeElement?.textContent === '体验办公室')
    assert.equal(await field('API Key').inputValue(), '')
    assert(await button('验证并进入工作台').isDisabled())
    await field('API Key').fill('discard-on-switch')
    await click('显示密钥')
    assert.equal(await field('API Key').getAttribute('type'), 'text')
    await example.click()
    await popover.locator('.office-stage[data-renderer]').waitFor()
    assert.match(await popover.innerText(), /建议补货 70 件/)
    assert(!(await popover.innerText()).includes('discard-on-switch'))
    assert.equal(await page.locator('#access-key').getAttribute('type'), 'password')
    await click('关闭')
    await popover.waitFor({ state: 'hidden' })
    await locked(page, 'provider')
    assert.equal(await field('API Key').inputValue(), 'discard-on-switch')
    assert.equal(await field('API Key').getAttribute('type'), 'password')
    assert.equal(calls.length, initialCalls)
    assert(!existsSync(saved))
    console.log(
      'PASS · isolated pre-model office trial, workspace remains locked, no validation, saved entry or exposed key',
    )
    await click('Anthropic')
    assert.equal(await field('API Key').inputValue(), '')
    await click('兼容服务')
    await field('服务地址').fill('http://outside.example/v1')
    assert(await field('API Key').isDisabled())
    assert.equal(await field('服务地址').getAttribute('aria-invalid'), 'true')
    await field('服务地址').fill(endpoint)
    await field('模型 ID').fill('test-chat')
    await field('流式输出').uncheck({ force: true })
    await fit(page)
    await resize(1300, 830)
    const refused = await page.evaluate(async (url) => {
      const api = window.jagent
      const entry = {
        id: 'm_fake',
        name: 'sample',
        provider: 'compatible',
        auth: 'key',
        model: 'test-chat',
        endpoint: url,
        stream: false,
        hasKey: true,
      }
      const base = { revision: 0, entries: [], defaultId: '', bindings: {}, autoStart: true }
      const profiles = [
        null,
        entry,
        { ...entry, auth: 'none' },
        { ...entry, auth: 'env' },
        { ...entry, provider: 'deepseek', apiKey: 'never-use' },
      ]
      for (const e of profiles) {
        try {
          await api.applyModels(e ? { ...base, entries: [e], defaultId: e.id } : base)
          return false
        } catch (error) {
          if (/服务正忙/.test(String(error))) return false
        }
      }
      return true
    }, endpoint)
    assert(refused)
    assert.equal(calls.length, 0)
    await field('API Key').fill('invalid-local-test')
    await click('验证并进入工作台')
    await page.getByRole('alert').filter({ hasText: /401/ }).waitFor()
    await locked(page, 'provider')
    assert(!existsSync(saved))
    assert.equal(posts().length, 1)
    assert(!posts()[0].ok)
    console.log(
      'PASS · unauthenticated IPC denied, invalid profiles and failed probes cannot start the desktop',
    )
    await field('API Key').fill(key)
    await click('读取模型列表')
    await page.locator('select#access-model').waitFor()
    const catalog = field('模型 ID')
    assert.equal(await catalog.inputValue(), 'test-chat')
    await catalog.click()
    assert(
      await catalog.evaluate(
        (el) => el.matches(':open') && getComputedStyle(el).appearance === 'base-select',
      ),
    )
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Escape')
    assert.equal(await catalog.inputValue(), 'test-chat')
    await catalog.focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    assert.equal(await catalog.inputValue(), 'test-summary')
    await catalog.selectOption('test-chat')
    console.log('PASS · styled model menu, keyboard navigation, confirmation and cancellation')
    await click('验证并进入工作台')
    await field('会话输入').waitFor()
    assert.equal(posts().length, 2)
    assert(posts()[1].ok)
    assert.equal(posts()[1].body.messages.at(-1).content, 'Reply only with OK.')
    assert(!posts()[1].body.tools)
    await noSecrets(page)
    await assert.rejects(
      page.evaluate(() => window.jagent.resetModels()),
      /模型与服务/,
    )
    await click('偏好设置')
    assert.equal(await button('返回离线示例').count(), 0)
    assert.equal(await button('协作演练').count(), 0)
    assert.equal(await page.evaluate(() => window.jagent.connect('demo')), null)
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    assert(await page.evaluate(async () => (await window.jagent.call('runtime')).personal))
    assert.equal(posts().length, 2)
    await field('会话输入').fill('draft for first user')
    await click('偏好设置')
    await click('退出登录')
    await click('确认退出')
    await locked(page, 'login')
    await click('使用 GitHub CLI 登录')
    await field('会话输入').waitFor()
    assert.equal(await field('会话输入').inputValue(), '')
    assert.equal(posts().length, 2)
    await noSecrets(page)
    console.log(
      'PASS · successful probe, encrypted storage, sign-out clears state, return uses catalog without paid probe',
    )
    await close()
  }
  const before = calls.length
  {
    const { page, click, field } = await launch(102)
    await click('使用 GitHub CLI 登录')
    await locked(page, 'provider')
    await field('API Key').waitFor()
    assert.equal((await page.evaluate(() => window.jagent.modelBook())).entries.length, 0)
    assert.equal(calls.length, before)
    assert(!existsSync(join(tmp.path, 'profiles', 'github-102', 'workspaces')))
    await close()
  }
  {
    // Even if the JSON is moved across profiles the sealed destination must still match.
    const other = join(tmp.path, 'profiles', 'github-102')
    mkdirSync(other, { recursive: true })
    copyFileSync(saved, join(other, 'models.json'))
    const { page, click, field } = await launch(102)
    await click('使用 GitHub CLI 登录')
    await page
      .getByRole('alert')
      .filter({ hasText: /重新输入密钥/ })
      .waitFor()
    assert.equal(calls.length, before)
    await click('重置此账号的模型设置')
    await click('取消')
    assert.equal((await page.evaluate(() => window.jagent.modelBook())).entries.length, 1)
    await click('重置此账号的模型设置')
    await click('确认清除')
    await field('API Key').waitFor()
    await locked(page, 'provider')
    assert.equal((await page.evaluate(() => window.jagent.modelBook())).entries.length, 0)
    assert.equal(calls.length, before)
    assert.equal(JSON.parse(readFileSync(saved, 'utf8')).book.entries.length, 1)
    await close()
    console.log(
      'PASS · copied profile cannot reuse the original key, scoped recovery keeps the original profile',
    )
  }
  {
    revoked = true
    const { page, click, field, button, resize, snap } = await launch(101)
    await click('使用 GitHub CLI 登录')
    await page.getByRole('alert').filter({ hasText: /401/ }).waitFor()
    await locked(page, 'provider')
    assert.equal(await field('API Key').inputValue(), '')
    assert.equal(posts().length, 2)
    key = randomBytes(24).toString('hex')
    revoked = false
    await field('下次登录后自动验证').uncheck({ force: true })
    await field('API Key').fill(key)
    await click('验证并进入工作台')
    await field('会话输入').waitFor()
    await noSecrets(page)
    const count = calls.length
    await click('偏好设置')
    await click('退出登录')
    await click('确认退出')
    await locked(page, 'login')
    await click('使用 GitHub CLI 登录')
    await field('API Key').waitFor()
    await locked(page, 'provider')
    assert.equal(calls.length, count)
    assert.equal(await field('API Key').inputValue(), '')
    assert(!(await field('下次登录后自动验证').isChecked()))
    await assert.rejects(
      page.evaluate(() => window.jagent.resume({ revision: -1, autoStart: true })),
      /设置发生变化/,
    )
    assert.equal(calls.length, count)
    catalogOffline = true
    const beforeCatalogCheck = posts().length
    await click('核对列表并进入工作台')
    await button('验证并进入工作台').waitFor()
    await page.getByText(/改用一次简短的模型请求/).waitFor()
    await locked(page, 'provider')
    assert.equal(posts().length, beforeCatalogCheck)
    catalogOffline = false
    await click('读取模型列表')
    await page.locator('select#access-model').waitFor()
    await click('核对列表并进入工作台')
    await field('会话输入').waitFor()
    assert.equal(posts().length, beforeCatalogCheck)
    assert.equal(calls.length, count + 3)
    console.log(
      'PASS · catalog outage does not fall back to a paid completion, recovered list allows re-entry',
    )
    assert.equal(calls.at(-1).method, 'GET')
    const manage = async () => {
      await page.locator('aside.rail').getByRole('button', { name: '模型与服务', exact: true }).click()
      await page.locator('#model-key').waitFor()
    }
    await manage()
    await page.locator('#model-key').fill(key)
    const beforeSave = posts().length
    await click('测试连接')
    await page.getByText(/连接成功/).waitFor()
    await click('保存并应用')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await field('会话输入').waitFor()
    assert.equal(
      posts().length,
      beforeSave + 1,
      'Saving after an identical successful test must not bill twice',
    )
    await manage()
    await page.locator('#model-key').fill(key)
    await click('测试连接')
    await page.getByText(/连接成功/).waitFor()
    await page.locator('#model-key').fill('invalid-changed')
    await click('保存并应用')
    await page.getByRole('alert').filter({ hasText: /401/ }).waitFor()
    assert.equal(posts().length, beforeSave + 3)
    await click('取消')
    await click('放弃更改')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    console.log('PASS · identical test and save bill once, changed key forces validation')
    const beforePlan = posts().length
    await resize(860, 600)
    await snap('workspace-small')
    assert.equal(await field('运行角色').count(), 0)
    assert.equal(await page.locator('.chat-identity').innerText(), '主 Agent')
    assert.equal(await page.locator('aside.rail .member').count(), 0)
    assert.equal(await page.locator('.prompt-tools').evaluate((el) => el.scrollWidth - el.clientWidth), 0)
    const starts = page.locator('.welcome-actions')
    const aligned = await starts.evaluate((el) =>
      [...el.querySelectorAll('button')].every((b) => b.scrollWidth <= b.clientWidth + 1),
    )
    assert(aligned)
    await resize(1340, 849)
    await snap('workspace')
    await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
    await snap('chat-light')
    const firstRoles = await page.evaluate(async () =>
      (await window.jagent.call('boards')).library.roles.map((r) => r.id),
    )
    assert.deepEqual(firstRoles, ['assistant'])
    await click('新建工作区任务')
    assert.equal(await button('手动分工').count(), 0)
    await page.keyboard.press('Escape')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await manage()
    await click('Agent 绑定')
    assert.equal(await field('启用客户咨询示例').count(), 0)
    assert(await button('保存并应用').isDisabled())
    await click('取消')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await field('会话输入').waitFor()
    console.log('PASS · only the main agent on first use, no bundled employees or sample workspaces')
    const normal = await field('会话输入').evaluate((el) => el.clientHeight)
    await field('会话输入').fill('多行草稿\n'.repeat(30))
    assert(
      await field('会话输入').evaluate(
        (el, h) => el.clientHeight > h && el.scrollHeight > el.clientHeight,
        normal,
      ),
    )
    await field('会话输入').fill('')
    assert.equal(await starts.getByText('试写会议待办').count(), 0)
    await starts.getByText('创建第一位员工', { exact: true }).waitFor()
    await click('我的员工')
    await click('创建员工')
    await field('员工名称').fill('我的核对专员')
    await field('日常职责').fill('核对合同条款')
    await click('确认创建员工')
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.equal(posts().length, beforePlan)
    await click('偏好设置')
    await click('退出登录')
    await click('确认退出')
    await locked(page, 'login')
    await click('使用 GitHub CLI 登录')
    await click('核对列表并进入工作台')
    await field('会话输入').waitFor()
    await click('我的员工')
    await page.getByText('我的核对专员', { exact: true }).waitFor()
    assert.equal(await page.locator('.text-employee').count(), 1)
    assert.equal((await page.evaluate(() => window.jagent.call('runs'))).length, 0)
    assert.equal(posts().length, beforePlan)
    console.log('PASS · user-created staff restored without side effects or model calls')
    const active = await page.evaluate(() => window.jagent.modelBook())
    const empty = { ...active, entries: [], bindings: {}, defaultId: '' }
    await page.evaluate((input) => window.jagent.applyModels(input), empty)
    await locked(page, 'provider')
    assert.equal((await page.evaluate(() => window.jagent.modelBook())).entries.length, 0)
    assert.deepEqual(JSON.parse(readFileSync(saved, 'utf8')).secrets, {})
    await click('切换账号')
    await locked(page, 'login')
    console.log(
      'PASS · isolated accounts, revoked key cannot resume, replacement and removal re-lock the workspace',
    )
  }
} finally {
  await close()
  server.closeAllConnections()
  server.close()
  tmp.close()
}
