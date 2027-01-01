// Two isolated loopback routes verify which endpoint, model, key and tool set actually received each request.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { modelWindow } from './model-window.mjs'

const temp = temporaryDirectory('model-settings')
const key = randomBytes(24).toString('hex')
const calls = []
const service = createServer(async (req, res) => {
  const first = req.url.startsWith('/a/')
  const path = first ? 'a' : 'b'
  const authorized = first ? req.headers.authorization === 'Bearer ' + key : !req.headers.authorization
  let raw = ''
  for await (const bytes of req) raw += bytes.toString()
  const body = raw ? JSON.parse(raw) : {}
  const send = (value, code = 200) => {
    res.writeHead(code, { 'content-type': 'application/json' })
    res.end(JSON.stringify(value))
  }
  calls.push({ path, method: req.method, body, authorized })
  if (!authorized) return send({ error: 'Access denied' }, 401)
  if (req.url === '/' + path + '/v1/models') return send({ data: [{ id: 'model-' + path }] })
  if (req.url !== '/' + path + '/v1/chat/completions') return send({}, 404)
  send({
    choices: [
      { index: 0, message: { role: 'assistant', content: '收到 ' + body.model }, finish_reason: 'stop' },
    ],
    usage: { prompt_tokens: 10, completion_tokens: 3 },
  })
})
await new Promise((resolve) => service.listen(0, '127.0.0.1', resolve))
const root = 'http://127.0.0.1:' + service.address().port
let ui
const posts = () => calls.filter((call) => call.method === 'POST')
const noLeak = async (page) => {
  assert(!JSON.stringify(await page.evaluate(() => window.jagent.modelBook())).includes(key))
  for (const name of ['models.json', 'inference/local.json'])
    assert(!readFileSync(join(temp.path, name), 'utf8').includes(key))
  const browser = await page.evaluate(() =>
    JSON.stringify([localStorage, sessionStorage, document.body.innerText]),
  )
  assert(!browser.includes(key))
}
try {
  ui = await modelWindow(temp.path, 'catalog')
  {
    const { page, click, open, dialog, field, snap, get, lastRun, mast } = ui
    await open()
    await snap('empty')
    await click('添加模型', dialog)
    await field('显示名称').fill('客服助理')
    await field('服务地址').fill(root + '/a/v1')
    await field('凭据方式').selectOption('key')
    assert.equal(await field('API 密钥').getAttribute('type'), 'password')
    await field('API 密钥').fill(key)
    await click('读取列表', dialog)
    await field('可用模型').selectOption('model-a')
    await click('测试连接', dialog)
    await dialog.getByText(/连接成功/).waitFor()
    assert.equal(posts().length, 1)
    assert.equal(posts()[0].body.model, 'model-a')
    assert.equal(posts()[0].body.messages.at(-1).content, 'Reply only with OK.')
    assert(!posts()[0].body.tools)
    await click('添加模型', dialog)
    await field('显示名称').fill('复核专家')
    await field('服务地址').fill(root + '/b/v1/chat/completions')
    await field('模型 ID').fill('model-b')
    await field('流式输出').uncheck({ force: true })
    await dialog.locator('summary').click()
    await field('温度').fill('0.35')
    await field('最大输出 tokens').fill('220')
    await click('Agent 绑定', dialog)
    await snap('roles')
    await click('保存并应用', dialog)
    await field('会话输入').waitFor()
    const book = await page.evaluate(() => window.jagent.modelBook())
    assert(book.entries[0].hasKey)
    assert.deepEqual(book.bindings, {})
    await noLeak(page)
    const roles = (await get('boards')).library.roles
    assert.deepEqual(
      roles.map((r) => r.id),
      ['assistant'],
    )
    assert.deepEqual(roles[0].models, [book.entries[0].id, book.entries[1].id])
    assert.equal(await field('运行角色').count(), 0)
    assert.equal(await page.locator('.chat-identity').innerText(), '主 Agent')
    assert.equal(await field('会话模型').inputValue(), book.entries[0].id)
    const select = field('会话模型')
    assert.equal(await select.locator('.select-caption').innerText(), '客服助理')
    await select.click()
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('Enter')
    assert.equal(await select.inputValue(), book.entries[1].id)
    assert.equal(await select.locator('.select-caption').innerText(), '复核专家')
    await field('会话输入').fill('检查当前模型')
    await click('运行')
    await page.locator('.agent-chat .result-copy').filter({ hasText: '收到 model-b' }).waitFor()
    const chat = await lastRun()
    assert.equal(chat.run.worker, 'assistant')
    assert.equal(chat.run.model, book.entries[1].id)
    assert.match(posts().at(-1).body.messages[0].content, /主 Agent/)
    assert(!posts().at(-1).body.messages[0].content.includes('客服规则'))
    assert.equal(posts().at(-1).path, 'b')
    assert.equal(posts().at(-1).body.stream, false)
    assert.equal(posts().at(-1).body.temperature, 0.35)
    assert.equal(posts().at(-1).body.max_tokens, 220)
    await click('工作记录')
    await dialog.getByText(/本次模型 · 复核专家/).waitFor()
    await page.keyboard.press('Escape')
    await snap('chat')
    console.log('PASS · model catalog, Java probe, scoped credentials and selected chat route')
    await click('协作看板', mast)
    await click('指派 Agent', mast)
    await field('任务名称').fill('客服交叉复核')
    await field('本次目标').fill('核对资料')
    assert.equal(await field('模型').inputValue(), book.entries[0].id)
    await field('模型').selectOption(book.entries[1].id)
    await click('工具与技能')
    await field('team_send').uncheck({ force: true })
    assert(await field('read_file').isChecked())
    assert(await field('write_file').isChecked())
    assert(!(await field('确认敏感能力').isChecked()))
    await field('确认敏感能力').check({ force: true })
    await click('依赖与通信')
    await click('核对指派')
    await click('确认指派')
    await click('接收并执行')
    await click('复核交付')
    await dialog.getByText('收到 model-b', { exact: true }).waitFor()
    assert.equal((await lastRun()).run.model, book.entries[1].id)
    assert.equal(posts().at(-1).path, 'b')
    const granted = posts()
      .at(-1)
      .body.tools.map((t) => t.function.name)
    assert(
      granted.includes('read_file') && granted.includes('write_file') && !granted.includes('create_employee'),
    )
    assert(
      !posts()
        .at(-1)
        .body.tools.some((t) => t.function.name === 'team_send'),
    )
    await click('通过复核', dialog)
    assert(calls.every((call) => call.authorized))
    console.log('PASS · multiple providers on a personal workspace, assignment override and tool restriction')
  }
  await ui.close()
  ui = undefined
  ui = await modelWindow(temp.path, 'catalog')
  {
    const { page, click, open, dialog, field, snap, get } = ui
    const runtime = await get('runtime')
    assert(runtime.personal)
    assert.equal((await get('board', { id: 'welcome' })).board.tasks[0].status, 'done')
    await open()
    assert.equal(await field('API 密钥').inputValue(), '')
    await click('测试连接')
    await dialog.getByText(/连接成功/).waitFor()
    await snap('settings')
    assert(posts().at(-1).authorized)
    const count = calls.length
    await field('服务地址').fill(root + '/b/v1')
    await click('测试连接', dialog)
    await dialog
      .getByText(/请重新输入密钥/)
      .first()
      .waitFor()
    assert.equal(calls.length, count)
    await click('保存并应用')
    await dialog
      .locator('.model-feedback')
      .getByText(/请重新输入密钥/)
      .waitFor()
    assert.equal(calls.length, count)
    assert.equal((await get('runtime')).namespace, runtime.namespace)
    await click('取消', dialog)
    await click('放弃更改', dialog)
    await open()
    await click('编辑 复核专家')
    await click('设为默认')
    await click('编辑 客服助理')
    await click('移除模型')
    await click('确认移除')
    await click('保存并应用')
    await dialog.waitFor({ state: 'hidden' })
    const revised = await page.evaluate(() => window.jagent.modelBook())
    assert.equal(revised.entries.length, 1)
    assert.equal(revised.defaultId, revised.entries[0].id)
    assert.equal((await get('health')).backend.models[0].model, 'model-b')
    await noLeak(page)
    assert.deepEqual(JSON.parse(readFileSync(join(temp.path, 'models.json'), 'utf8')).secrets, {})
    console.log(
      'PASS · encrypted settings survive restart, destination changes cannot reuse secrets, removal clears stored key',
    )
  }
} catch (e) {
  if (ui) {
    const message = await ui.dialog
      .locator('.model-feedback,.model-check')
      .allTextContents()
      .catch(() => [])
    console.error(
      'Settings status',
      message.map((x) => x.replaceAll(key, '[redacted]')),
    )
    await ui.snap('error').catch(() => {})
  }
  throw e
} finally {
  if (ui) await ui.close()
  service.closeAllConnections()
  service.close()
  temp.close()
}
