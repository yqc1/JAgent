import { fixtureApp } from './fixture-app.mjs'
// Explicit opt-in. Run against a local Chat Completions service and an independent Java process.
import assert from 'node:assert/strict'
import { readAnswer } from './answer.mjs'
import { assertWindow } from './window.mjs'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { _electron as electron } from 'playwright-core'
import { project, desktop, jar, resolveElectron } from '../scripts/paths.mjs'
import { temporaryDirectory } from '../scripts/temp.mjs'

const endpoint = new URL(process.env.JAGENT_TEST_ENDPOINT || 'http://127.0.0.1:8080/v1/chat/completions')
if (
  endpoint.protocol !== 'http:' ||
  endpoint.hostname !== '127.0.0.1' ||
  endpoint.username ||
  endpoint.password ||
  endpoint.search ||
  endpoint.hash
)
  throw Error('This test accepts a loopback HTTP endpoint without credentials only.')
const installed = process.env.JAGENT_TEST_EXE
const executablePath = installed ? resolve(installed) : resolveElectron()
const resources = join(dirname(executablePath), 'resources')
const backend = installed ? join(resources, 'jagent.jar') : jar
const java = installed ? join(resources, 'runtime/bin/java.exe') : 'java'
if (!existsSync(backend)) throw Error('Build jagent-server or select the complete portable package.')
const temp = temporaryDirectory('live')
const config = JSON.parse(readFileSync(join(project, 'examples/business.json'), 'utf8'))
config.models.local.endpoint = endpoint.href
config.models.local.model = process.env.JAGENT_TEST_MODEL || 'local'
config.sessionDirectory = 'sessions'
config.agents.assistant = {
  model: 'local',
  instructions: 'Reply briefly in one sentence. Do not ask for personal information.',
}
config.agents.facts.instructions =
  'Extract the missing item from this customer report in a few English words.'
config.agents.policy.instructions =
  'Name one detail the customer should provide. Answer in a few English words.'
config.agents.reply.instructions =
  'Write one short English sentence in reply to the customer. Ask for the order reference. No extra commentary.'
const filename = join(temp.path, 'customer-care.json')
writeFileSync(filename, JSON.stringify(config))
const token = randomBytes(32).toString('base64url')
const child = spawn(
  java,
  [
    '-jar',
    backend,
    'serve',
    '--managed',
    '--port',
    '0',
    '--config',
    filename,
    '--state',
    join(temp.path, 'state'),
  ],
  { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] },
)
const exited = new Promise((resolve) => child.once('close', resolve))
child.stdin.on('error', () => {})
child.stdin.write(token + '\n')
let app
let page
const screenshots = process.env.JAGENT_TEST_SCREENSHOTS
const snap = async (name) => {
  if (!screenshots) return
  const dir = join(desktop, 'test-results', 'live')
  mkdirSync(dir, { recursive: true })
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(dir, name + '.png'), scale: 'css', timeout: 9000 })
}
try {
  const port = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Error('Java startup timeout')), 30000)
    const lines = createInterface({ input: child.stdout })
    lines.on('line', (line) => {
      const m = /^JAgent API http:\/\/127\.0\.0\.1:(\d+)\/v1$/.exec(line)
      if (m) {
        clearTimeout(timer)
        resolve(m[1])
      }
    })
    child.once('error', reject)
    child.once('close', () => {
      clearTimeout(timer)
      reject(Error('Java service stopped'))
    })
  })
  const get = async (route) => {
    const response = await fetch('http://127.0.0.1:' + port + '/v1/' + route, {
      headers: { Authorization: 'Bearer ' + token },
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    assert.equal(response.status, 200)
    return response.json()
  }
  assert.equal((await get('health')).status, 'ok')
  const env = {
    ...process.env,
    JAGENT_TOKEN: token,
    JAGENT_DESKTOP_PORT: port,
    JAGENT_DATA_DIR: join(temp.path, 'client'),
  }
  for (const key of ['JAGENT_CONFIG', 'JAGENT_TEST', 'ELECTRON_RUN_AS_NODE']) delete env[key]
  app = await electron.launch({
    executablePath,
    args: installed ? [] : [fixtureApp],
    env,
    timeout: 30000,
    slowMo: 160,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(18000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.shell').waitFor()
  await assertWindow(app, installed)
  const click = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click()
  const field = (name) => page.getByLabel(name, { exact: true })
  const mast = page.locator('.mast')
  const lastRun = async () => {
    const [run] = await get('runs')
    const view = await get('runs/' + run.id)
    assert.equal(view.run.status, 'SUCCEEDED', view.result?.error)
    assert(view.result.text.trim().length > 0)
    return view
  }
  const health = await get('health')
  assert.equal(health.backend.mode, 'configured')
  assert(!JSON.stringify(health).includes(endpoint.href))
  await click('偏好设置')
  const dialog = page.getByRole('dialog')
  await dialog.getByText('Java 已连接', { exact: true }).waitFor()
  assert((await dialog.innerText()).includes(config.models.local.model))
  assert((await dialog.innerText()).includes('127.0.0.1:' + port))
  await snap('connection')
  await click('完成', dialog)
  await click('会话', mast)
  await field('运行角色').selectOption('assistant')
  await field('会话输入').fill('What is the capital of France? Answer in one short sentence.')
  await click('运行')
  const answer = page.locator('.agent-chat .result-copy').last()
  await answer.waitFor({ timeout: 75000 })
  const chat = await lastRun()
  assert.equal(chat.result.usage.modelCalls, 1)
  assert.equal(await readAnswer(page), chat.result.text.trim())
  const session = await get('sessions/' + chat.run.session)
  assert.equal(session.messages.at(-1).text, chat.result.text)
  console.log(
    'PASS · visible chat, model output matches Java HTTP and stored session',
    chat.run.id,
    chat.result.usage,
    chat.result.text.slice(0, 150),
  )
  await snap('chat')
  await click('业务面板', mast)
  await field('客户称呼').fill('Jo')
  await field('来源渠道').selectOption('线上商城')
  await field('客户反馈').fill('My new keyboard is missing a USB cable. What should I do?')
  await click('生成草稿')
  await page.locator('.run-pane').getByText('已完成', { exact: true }).waitFor({ timeout: 105000 })
  const result = page.locator('.run-pane .result-copy:visible').first()
  await result.waitFor({ timeout: 105000 })
  const care = await lastRun()
  assert.equal(care.result.usage.modelCalls, 3)
  assert.equal((await result.textContent()).trim(), care.result.text.trim())
  assert(care.result.outputs.some((v) => v.path.endsWith('/facts')))
  assert(care.result.outputs.some((v) => v.path.endsWith('/policy')))
  assert(care.result.outputs.some((v) => v.path.endsWith('/draft')))
  console.log(
    'PASS · independent business backend, tool and three real model calls',
    care.run.id,
    care.result.usage,
    care.result.outputs.map((o) => o.path),
    care.result.text.slice(0, 150),
  )
  const flow = page.locator('.biz-card').filter({ hasText: '协作流程' })
  await flow.getByText('已完成', { exact: true }).nth(2).waitFor()
  assert(!(await flow.innerText()).includes('等待'))
  await result.scrollIntoViewIfNeeded()
  await snap('panel')
  await click('查看运行详情')
  await page.locator('[role="dialog"] .run-pane').waitFor()
  await snap('details')
  await page.keyboard.press('Escape')
  await click('协作', mast)
  await click('指派 Agent', mast)
  await field('任务名称').fill('服务台 · 英文回复')
  await field('本次目标').fill('Write a short greeting for a new customer.')
  await click('工具与技能')
  for (const tool of ['team_inbox', 'team_send', 'team_reply', 'ask_peer', 'ask_owner'])
    await field(tool).uncheck({ force: true })
  await click('提示词')
  const assignmentPrompt = 'Reply in one short friendly sentence.'
  await field('本次提示词').fill(assignmentPrompt)
  await click('依赖与通信')
  await click('核对指派')
  await click('确认指派')
  await click('接收并执行')
  await page.getByRole('button', { name: '复核交付', exact: true }).click({ timeout: 75000 })
  const delivery = await lastRun()
  const { board } = await get('boards/welcome')
  const task = board.tasks.find((t) => t.run === delivery.run.id)
  assert.equal(task.spec.agent, 'assistant')
  assert.equal(task.spec.prompt, assignmentPrompt)
  assert.deepEqual(task.spec.tools, [])
  assert.equal(task.status, 'review')
  assert.equal(delivery.result.usage.modelCalls, 1)
  assert.equal(delivery.result.usage.toolCalls, 0)
  const artifact = board.files.find((f) => f.id === task.output)
  assert.equal(artifact.text.trim(), delivery.result.text.trim())
  assert.equal((await dialog.locator('.code-card').textContent()).trim(), artifact.text.trim())
  await page.getByText(/已交给 assistant，接收后开始执行/).waitFor({ state: 'hidden' })
  await snap('delivery')
  await click('通过复核', dialog)
  await dialog.waitFor({ state: 'hidden' })
  const reviewed = (await get('boards/welcome')).board
  assert.equal(reviewed.tasks.find((t) => t.id === task.id).status, 'done')
  assert(reviewed.messages.some((m) => m.kind === 'pass' && m.file === artifact.id))
  console.log(
    'PASS · agent assignment, scoped tools and prompt, delivery and owner review agree',
    delivery.run.id,
    delivery.result.usage,
  )
  await click('偏好设置')
  await click('返回离线示例', dialog)
  await page.locator('[data-node="T-03"]').waitFor()
  await click('偏好设置')
  await click('返回启动配置', dialog)
  await page.locator('[data-node="T-01"]').waitFor()
  await page
    .getByRole('button', { name: /服务台 · 英文回复/ })
    .first()
    .waitFor()
  assert.equal((await page.evaluate(() => window.jagent.call('runtime'))).mode, 'external')
  assert.equal((await page.evaluate(() => window.jagent.call('health'))).port, Number(port))
  assert.deepEqual(errors, [])
  await app.close()
  app = undefined
  assert.equal((await get('runs')).length, 3)
  console.log('PASS · the standalone backend remains alive after the client closes')
} catch (e) {
  if (page && !page.isClosed()) {
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-640),
    )
    await snap('error').catch(() => {})
  }
  throw e
} finally {
  if (app) {
    await page
      ?.evaluate(() => window.jagent.call('runs'))
      .then(async (runs) => {
        for (const run of runs)
          if (['RUNNING', 'WAITING_APPROVAL'].includes(run.status))
            await page.evaluate((id) => window.jagent.call('cancel', { id }), run.id)
        await page.waitForTimeout(1700)
      })
      .catch(() => {})
    await app.close().catch(() => {})
  }
  child.stdin.end()
  const timer = setTimeout(() => child.kill(), 6000)
  await exited
  clearTimeout(timer)
  temp.close()
}
