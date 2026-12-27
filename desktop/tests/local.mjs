import { fixtureApp } from './fixture-app.mjs'
// Opt in with a trusted llama-server executable and a GGUF file on this machine.
import assert from 'node:assert/strict'
import { readAnswer } from './answer.mjs'
import { assertWindow } from './window.mjs'
import { existsSync, readFileSync, mkdirSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { _electron as electron } from 'playwright-core'
import { desktop, resolveElectron } from '../scripts/paths.mjs'
import { temporaryDirectory } from '../scripts/temp.mjs'

for (const key of ['JAGENT_LLAMA_SERVER', 'JAGENT_GGUF_MODEL']) {
  if (!process.env[key] || !existsSync(process.env[key]))
    throw Error('Set ' + key + ' to a trusted file for this opt-in test.')
}
const installed = process.env.JAGENT_TEST_EXE
const executablePath = installed ? resolve(installed) : resolveElectron()
const model = process.env.JAGENT_LOCAL_MODEL_ID || basename(process.env.JAGENT_GGUF_MODEL)
const temp = temporaryDirectory('managed')
const env = { ...process.env, JAGENT_DATA_DIR: temp.path }
for (const key of [
  'JAGENT_CONFIG',
  'JAGENT_DESKTOP_PORT',
  'JAGENT_TOKEN',
  'JAGENT_TEST',
  'ELECTRON_RUN_AS_NODE',
])
  delete env[key]
const errors = []
let app
let page
const configPath = join(temp.path, 'inference', 'local.json')
const config = () => JSON.parse(readFileSync(configPath, 'utf8'))
const snap = async (name) => {
  if (!process.env.JAGENT_TEST_SCREENSHOTS) return
  const dir = join(desktop, 'test-results', 'local')
  mkdirSync(dir, { recursive: true })
  await page.waitForTimeout(520)
  await page.screenshot({ path: join(dir, name + '.png'), scale: 'css', timeout: 10000 })
}
async function stopped(endpoint) {
  const url = new URL('/health', endpoint)
  for (let i = 0; i < 30; i++) {
    const response = await fetch(url, { signal: AbortSignal.timeout(900), redirect: 'error' }).catch(
      () => null,
    )
    if (!response) return
    await delay(150)
  }
  throw Error('The managed service did not exit.')
}
try {
  app = await electron.launch({
    executablePath,
    args: [...(installed ? [] : [fixtureApp]), '--local-model'],
    env,
    timeout: 30000,
    slowMo: 120,
  })
  page = await app.firstWindow()
  page.setDefaultTimeout(20000)
  page.on('pageerror', (e) => errors.push(e.message))
  await page.locator('.shell, .boot button').first().waitFor({ timeout: 105000 })
  assert(await page.locator('.shell').count(), await page.locator('body').innerText())
  await assertWindow(app, installed)
  const click = (name, scope = page) => scope.getByRole('button', { name, exact: true }).click()
  const field = (name) => page.getByLabel(name, { exact: true })
  const dialog = page.getByRole('dialog')
  const runtime = await page.evaluate(() => window.jagent.call('runtime'))
  const service = await page.evaluate(() => window.jagent.call('health'))
  assert(runtime.localModel)
  assert.equal(runtime.name, model)
  assert.equal(service.backend.mode, 'configured')
  assert.equal(service.inference, 'ready')
  assert.equal(service.backend.models[0].model, model)
  const local = config().models.local
  assert.equal(local.apiKeyEnv, 'JAGENT_LOCAL_MODEL_KEY')
  assert.equal(new URL(local.endpoint).hostname, '127.0.0.1')
  assert(!JSON.stringify([runtime, service]).includes(local.endpoint))
  assert(!JSON.stringify([runtime, service]).includes(env.JAGENT_GGUF_MODEL))
  const denied = await fetch(local.endpoint, {
    method: 'POST',
    body: '{}',
    headers: { 'content-type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(3500),
  })
  assert.equal(denied.status, 401)
  assert.equal(await page.locator('.chat-identity').getAttribute('data-worker'), 'assistant')
  assert.equal(await field('运行角色').count(), 0)
  await click('偏好设置')
  await dialog.getByText('Java 已连接', { exact: true }).waitFor()
  assert((await dialog.innerText()).includes('127.0.0.1:' + service.port))
  assert((await dialog.innerText()).includes(model))
  await dialog.getByText('llama.cpp 已就绪', { exact: true }).waitFor()
  await snap('connection')
  await click('完成', dialog)
  const question = 'What is the capital of France? Answer in one short sentence.'
  await field('会话输入').fill(question)
  await click('运行')
  const answer = page.locator('.agent-chat .result-copy').last()
  await answer.waitFor({ timeout: 90000 })
  const run = await page.evaluate(async () => {
    const [entry] = await window.jagent.call('runs')
    return window.jagent.call('run', { id: entry.id })
  })
  assert.equal(run.run.status, 'SUCCEEDED')
  assert.equal(run.result.usage.modelCalls, 1)
  assert(run.result.text.trim())
  assert.equal(await readAnswer(page), run.result.text.trim())
  await snap('chat')
  console.log(
    'PASS · managed desktop, authenticated local inference, Java result and visible response agree',
    run.result.usage,
    run.result.text.slice(0, 120),
  )
  await click('偏好设置')
  await click('返回离线示例', dialog)
  await page.locator('[data-node="T-03"]').waitFor()
  await stopped(local.endpoint)
  assert.equal((await page.evaluate(() => window.jagent.call('health'))).backend.mode, 'demo')
  await click('偏好设置')
  await click('返回启动配置', dialog)
  await field('会话输入').waitFor({ timeout: 105000 })
  assert((await page.evaluate(() => window.jagent.call('runtime'))).localModel)
  const session = await page.evaluate((id) => window.jagent.call('session', { id }), run.run.session)
  assert.equal(session.messages.at(-1).text, run.result.text)
  assert.equal(session.messages.at(-2).text, question)
  const restored = config().models.local
  assert.equal(restored.model, model)
  assert.deepEqual(errors, [])
  await app.close()
  app = undefined
  await stopped(restored.endpoint)
  console.log(
    'PASS · model released on switch and close, startup restored, original session survives the restart',
  )
} catch (error) {
  if (page && !page.isClosed()) {
    console.error(
      (
        await page
          .locator('body')
          .innerText()
          .catch(() => '')
      ).slice(-580),
    )
    await snap('error').catch(() => {})
  }
  throw error
} finally {
  if (app) await app.close().catch(() => {})
  temp.close()
}
