import { fixtureApp } from './fixture-app.mjs'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { createServer } from 'node:http'
import { _electron as electron } from 'playwright-core'
import { desktop, resolveElectron } from '../scripts/paths.mjs'

// A local model fixture inspects the actual provider payload. No credentials or public services are involved.
const temp = temporaryDirectory('integration')
const root = temp.path
const config = join(root, 'business.json')
const requests = []
const server = createServer(async (req, res) => {
  let raw = ''
  for await (const bytes of req) raw += bytes.toString()
  const payload = JSON.parse(raw)
  requests.push(payload)
  const last = payload.messages.at(-1)
  const dispatch = payload.messages[0].content.includes('核对测试订单')
  const call = (name, args) => ({
    role: 'assistant',
    content: null,
    tool_calls: [
      {
        id: 'c' + requests.length,
        type: 'function',
        function: { name, arguments: JSON.stringify(args) },
      },
    ],
  })
  let reply = { role: 'assistant', content: dispatch ? '已复核 · ' + last.content : '自定义工单已分析' }
  if (dispatch && last.role === 'user') reply = call('open_skill', { name: 'audit' })
  if (dispatch && last.role === 'tool' && last.content.includes('Only audit data'))
    reply = call('ask_owner', { question: '请确认审批范围' })
  const body = {
    choices: [{ index: 0, message: reply, finish_reason: reply.tool_calls ? 'tool_calls' : 'stop' }],
  }
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
})
await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
mkdirSync(join(root, 'records'))
for (const name of ['audit', 'stock']) {
  mkdirSync(join(root, 'skills', name), { recursive: true })
  writeFileSync(
    join(root, 'skills', name, 'SKILL.md'),
    '---\ndescription: ' + name + ' capabilities\n---\nOnly ' + name + ' data',
  )
}
writeFileSync(
  config,
  JSON.stringify({
    workspace: 'records',
    skills: 'skills',
    sessionDirectory: 'sessions',
    policy: 'readOnly',
    models: {
      local: {
        provider: 'compatible',
        endpoint: `http://127.0.0.1:${server.address().port}/v1/chat/completions`,
        model: 'fixture',
        stream: false,
      },
    },
    agents: {
      finance: {
        model: 'local',
        instructions: 'Respect the business policy.',
        tools: ['list_files', 'read_file', 'write_file'],
        skills: true,
      },
    },
    panels: {
      claim: {
        title: '费用复核',
        description: '本机验证',
        fields: [
          { id: 'caseId', label: '单号', kind: 'TEXT' },
          { id: 'amount', label: '金额', kind: 'INTEGER' },
          { id: 'channel', label: '渠道', kind: 'CHOICE', choices: ['门店', '商城'] },
          { id: 'reason', label: '说明', kind: 'MULTILINE', required: false },
        ],
        actions: [{ id: 'analyze', label: '复核费用', worker: 'finance' }],
      },
    },
  }),
)
let app
try {
  const env = {
    ...process.env,
    JAGENT_CONFIG: config,
    JAGENT_DATA_DIR: join(root, 'runtime'),
    JAGENT_TEST: '1',
  }
  delete env.JAGENT_TOKEN
  delete env.JAGENT_DESKTOP_PORT
  delete env.ELECTRON_RUN_AS_NODE
  app = await electron.launch({ executablePath: resolveElectron(), args: [fixtureApp], env })
  const p = await app.firstWindow()
  p.setDefaultTimeout(12000)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const click = (name, scope = p) => scope.getByRole('button', { name, exact: true }).click()
  const field = (name) => p.getByLabel(name, { exact: true })
  await p.waitForSelector('.shell')
  const mast = p.locator('.mast')
  await click('指派 Agent', mast)
  await field('任务名称').fill('单据核验')
  await field('本次目标').fill('调查编号 X-24')
  await click('工具与技能')
  assert(await field('write_file').isDisabled())
  await field('list_files').uncheck({ force: true })
  await field('stock').uncheck({ force: true })
  await click('提示词')
  await field('本次提示词').fill('核对测试订单 {{goal}}')
  await click('依赖与通信')
  await click('核对指派')
  await click('确认指派')
  await click('接收并执行')
  await click('回复问题')
  await field('消息内容').fill('仅查看本订单')
  await click('发送消息')
  await click('收起通信中心')
  await click('复核交付')
  assert((await p.locator('.dialog .code-card').innerText()).includes('已复核 · 仅查看本订单'))
  await click('通过复核')
  assert.equal(requests.length, 3)
  for (const payload of requests) {
    assert.match(payload.messages[0].content, /Respect the business policy\./)
    assert.match(payload.messages[0].content, /audit capabilities/)
    assert.doesNotMatch(JSON.stringify(payload), /stock|list_files|write_file/)
    assert.match(payload.messages[0].content, /核对测试订单 调查编号 X-24/)
    const specs = payload.tools.map((t) => t.function)
    assert(!specs.some((t) => t.name === 'list_files' || t.name === 'write_file'))
    assert(specs.some((t) => t.name === 'read_file'))
    assert.deepEqual(specs.find((t) => t.name === 'open_skill').parameters.properties.name.enum, ['audit'])
  }
  console.log('PASS · configured agent, filtered tools and skill, resolved prompt and model-driven question')
  await click('业务面板', mast)
  await field('单号').fill('X-24')
  await field('金额').fill('74')
  await field('渠道').selectOption('门店')
  await p.locator('#panel-reason').fill('检查金额')
  await click('复核费用')
  await p.locator('.result-copy:visible').filter({ hasText: '自定义工单已分析' }).waitFor()
  const received = JSON.parse(requests.at(-1).messages.at(-1).content)
  assert.deepEqual(received, { caseId: 'X-24', amount: '74', channel: '门店', reason: '检查金额' })
  assert.deepEqual(errors, [])
  console.log('PASS · application-defined operation panel with four field kinds and configured agent action')
} finally {
  if (app) await app.close()
  server.closeAllConnections()
  server.close()
  temp.close()
}
