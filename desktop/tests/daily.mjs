// Exercise a real desktop, Java service, filesystem, SKILL.md and two independent stdio peers.
// A loopback model fixture supplies deterministic calls. This suite never needs a model account.
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { officeFixture, selectOffice } from './office-fixture.mjs'
import { desktop } from '../scripts/paths.mjs'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { modelWindow } from './model-window.mjs'
import { coordinate, reassignWriter } from './coordination.mjs'

const temp = temporaryDirectory('office')
const profile = join(temp.path, 'profile')
const office = officeFixture(temp.path)
const changed = join(office.files, '交接记录.md')
const report = join(office.files, '待办清单.md')
const draft =
  '# 行动清单 · 海风\n- [ ] 2027-01-04 小夏 整理演示清单\n- [ ] 2027-01-06 阿澈 复核发票附件\n待确认内测日期'
const requests = []
const errors = []
let rejectFirstSummary = true
const server = createServer({ keepAliveTimeout: 60000 }, async (req, res) => {
  let raw = ''
  for await (const bytes of req) raw += bytes.toString()
  const body = JSON.parse(raw)
  requests.push(body)
  const last = body.messages.at(-1)
  const user = body.messages.filter((m) => m.role === 'user').at(-1).content
  const count = body.messages
    .slice(body.messages.findLastIndex((m) => m.role === 'user'))
    .filter((m) => m.role === 'tool').length
  const call = (name, args) => ({
    role: 'assistant',
    content: null,
    tool_calls: [
      { id: 'd' + requests.length, type: 'function', function: { name, arguments: JSON.stringify(args) } },
    ],
  })
  const answer = (content) => ({ role: 'assistant', content })
  let message = answer('未知任务')
  try {
    const available = body.tools?.map((t) => t.function.name).sort() || []
    if (user.startsWith('向 T-02 核对')) {
      assert.deepEqual(available, ['ask_peer', 'team_send'])
      if (count === 0) message = call('ask_peer', { to: 'T-02', question: '演示清单归谁负责，何时交付？' })
      else if (count === 1) {
        assert.match(last.content, /小夏/)
        message = call('team_send', { to: 'atlas', text: last.content })
      } else message = answer('小夏 · 2027-01-04')
    } else if (user.startsWith('查阅会议纪要并直接回复')) {
      assert.deepEqual(available, ['open_skill', 'read_file', 'team_inbox', 'team_reply'])
      assert(!JSON.stringify(body).includes('expense-check'))
      if (count === 0) message = call('team_inbox', {})
      else if (count === 1) message = call('open_skill', { name: 'meeting-actions' })
      else if (count === 2) {
        assert.match(last.content, /行动清单 · 海风/)
        message = call('read_file', { path: '会议纪要.md' })
      } else if (count === 3) {
        const inbox = JSON.parse(body.messages.find((m) => m.role === 'tool').content)
        const question = inbox.find((m) => m.kind === 'question' && m.from.id === 'T-01')
        assert(inbox.some((m) => m.kind === 'broadcast'))
        assert.match(last.content, /小夏/)
        message = call('team_reply', { to: 'T-01', quote: question.id, text: '小夏 · 2027-01-04' })
      } else message = answer('小夏 2027-01-04 整理演示清单，阿澈 2027-01-06 复核发票附件。')
    } else if (user.startsWith('根据两个前置交付')) {
      if (rejectFirstSummary) {
        rejectFirstSummary = false
        res.writeHead(400, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { message: 'TEST-REJECT-MARKER' } }))
        return
      }
      assert.deepEqual(available, ['ask_owner'])
      assert.match(user, /阿澈/)
      if (!count && !user.includes('内部复核稿'))
        message = call('ask_owner', { question: '请确认交付方式。' })
      else {
        assert.match(last.content, /内部邮件/)
        message = answer(
          (user.includes('内部复核稿') ? '内部复核稿 · ' : '') +
            '内部邮件草稿\n小夏 2027-01-04 整理演示清单。阿澈 2027-01-06 复核发票附件。',
        )
      }
    } else if (user.startsWith('汇总已核对的两项待办')) {
      assert.deepEqual(available, [])
      assert.match(user, /小夏/)
      assert.match(user, /阿澈/)
      assert(!user.includes('使用内部邮件，仅拟稿') && !user.includes('feedback'))
      message = answer(
        '内部复核稿 · 内部邮件草稿\n小夏 2027-01-04 整理演示清单。\n阿澈 2027-01-06 复核发票附件。\n内测日期待确认。',
      )
    } else if (user === '读取待办') {
      message = [
        call('list_files', { path: '.' }),
        call('search_files', { path: '.', query: '小夏' }),
        call('open_skill', { name: 'meeting-actions' }),
        call('read_file', { path: '会议纪要.md' }),
        call('write_file', { path: '待办清单.md', content: draft }),
        answer('清单已写入'),
      ][count]
      if (count)
        assert(
          last.content.includes(
            ['会议纪要.md', '小夏', '行动清单 · 海风', '2027-01-06', '待办清单.md'][count - 1],
          ),
        )
    } else if (user === '修改交接') {
      message =
        count === 0
          ? call('edit_file', { path: '交接记录.md', before: '演示方式为线下。', after: '演示方式为线上。' })
          : answer(last.content.includes('denied') ? '已拒绝修改' : '已修改交接')
    } else if (user === '合计费用') {
      message = count === 0 ? call('travel_total', { amounts: ['186.50', '42.00'] }) : answer(last.content)
    } else if (user === '查订单') {
      message = count === 0 ? call('store_order_get', { id: 'DEMO-62' }) : answer(last.content)
    }
    assert(message)
  } catch (e) {
    errors.push(e.message)
    message = answer('fixture failure')
  }
  res.writeHead(200, { 'Content-Type': 'application/json' })
  res.end(
    JSON.stringify({
      choices: [{ index: 0, message, finish_reason: message.tool_calls ? 'tool_calls' : 'stop' }],
    }),
  )
})
await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve))
let ui
const read = (file) => readFileSync(file, 'utf8')
async function selectedWorkspace(write) {
  const state = await selectOffice(ui, office, write)
  const tempConfigs = readdirSync(join(profile, 'inference', 'tasks'), { recursive: true }).filter((f) =>
    f.endsWith('local.json'),
  )
  assert.equal(tempConfigs.length, 0)
  return state
}
async function leave() {
  await ui.click('本地任务')
  await ui.click('返回个人工作区', ui.dialog)
  await ui.dialog.waitFor({ state: 'hidden' })
  await ui.field('会话输入').waitFor()
  assert(!(await ui.get('runtime')).localTasks)
}
async function run(task, tool, allow, expected, snap, full = false) {
  const { page, click, field, get, lastRun } = ui
  await click('新会话', page.locator('aside.rail'))
  if (full) {
    await click('访问权限 · 请求批准')
    await page.getByRole('menuitemradio').filter({ hasText: '完全访问' }).click()
    await page.getByRole('button', { name: '访问权限 · 完全访问', exact: true }).waitFor()
  }
  await field('会话输入').fill(task)
  await click('运行')
  await page
    .locator('.approval-card')
    .getByText({ write_file: '新建文件', edit_file: '修改文件' }[tool] ?? '请求调用 ' + tool, { exact: true })
    .waitFor()
  const queued = (await lastRun()).run
  assert.equal(queued.worker, 'assistant')
  assert.equal(await field('运行角色').count(), 0)
  assert.equal(queued.status, 'WAITING_APPROVAL')
  assert.equal(queued.approvals.length, 1)
  assert.equal(queued.approvals[0].tool, tool)
  const preview = JSON.parse(await page.locator('.approval-card .code-card').textContent())
  assert.deepEqual(preview, JSON.parse(queued.approvals[0].arguments))
  if (tool === 'write_file') {
    assert(!existsSync(report))
    assert.equal(preview.content, draft)
    assert.equal(await page.locator('.file-preview pre').textContent(), draft)
    await assert.rejects(
      page.evaluate(() => window.jagent.openLocal(null)),
      /请先结束/,
    )
  }
  if (tool === 'edit_file') {
    assert(read(changed).includes('演示方式为线下。'))
    assert.deepEqual(await page.locator('.file-preview pre').allTextContents(), [
      preview.before,
      preview.after,
    ])
  }
  if (snap) await ui.snap(snap)
  await click(allow ? '允许本次调用' : '拒绝')
  await page.locator('.agent-chat .result-copy').last().filter({ hasText: expected }).waitFor()
  const done = await lastRun()
  assert.equal(done.run.id, queued.id)
  assert.equal(done.run.status, 'SUCCEEDED')
  assert.equal(done.run.approvals.length, 0)
  const saved = await get('session', { id: done.run.session })
  assert.equal(saved.messages.at(-1).text, done.result.text)
  return done
}
try {
  process.env.TEST_MCP_PARENT = 'fixture-only'
  ui = await modelWindow(profile, 'daily')
  const { app, page, field, click, dialog, get, snap } = ui
  await ui.open()
  await click('添加模型', dialog)
  await field('显示名称').fill('本机集成测试')
  await field('服务地址').fill('http://127.0.0.1:' + server.address().port + '/v1')
  await field('模型 ID').fill('fixture-daily')
  await field('凭据方式').selectOption('key')
  await field('API 密钥').fill('temporary-local-only')
  await field('流式输出').uncheck({ force: true })
  await click('保存并应用', dialog)
  await field('会话输入').waitFor()
  const before = await get('runtime')
  const plain = (await get('boards')).library
  assert(plain.tools.some((t) => t.id === 'read_file'))
  assert(plain.tools.some((t) => t.id === 'write_file'))
  assert(!plain.tools.some((t) => t.id === 'create_employee'))
  const access = await selectedWorkspace(true)
  assert.notEqual(access.namespace, before.namespace)
  const { library } = await get('boards')
  const assistant = library.roles.find((r) => r.id === 'assistant')
  assert.deepEqual(assistant.skills, ['expense-check', 'meeting-actions'])
  assert.equal(library.tools.find((t) => t.id === 'travel_total').risk, 'EXTERNAL')
  assert(!assistant.defaultTools.includes('travel_total'))
  assert.deepEqual(library.roles.map((r) => r.id).sort(), ['assistant'])
  assert(library.roles.every((r) => r.tools.includes('write_file') && r.tools.includes('workspace_info')))
  assert(library.roles.every((r) => !r.tools.includes('create_employee') && !r.tools.includes('bash')))
  assert(assistant.tools.includes('travel_total'))
  await snap('home')
  await click('Agent 与技能', page.locator('aside.rail'))
  await page.locator('.library-tab button').filter({ hasText: '技能' }).click()
  await page.getByText('meeting-actions', { exact: true }).waitFor()
  await snap('skills')
  await page.locator('.library-tab button').filter({ hasText: '工具' }).click()
  await field('搜索能力').fill('travel_total')
  await page.locator('.library-card').getByText('travel_total', { exact: true }).first().waitFor()
  await snap('tools')
  console.log(
    'PASS · desktop loads user-selected files, scoped role, two skills and an independent Java MCP service',
  )
  const batch = await run('读取待办', 'write_file', true, '清单已写入', 'write')
  assert.equal(batch.result.usage.toolCalls, 5)
  assert.equal(read(report), draft)
  const old = read(changed)
  await run('修改交接', 'edit_file', false, '已拒绝修改')
  assert.equal(read(changed), old)
  await run('修改交接', 'edit_file', true, '已修改交接')
  assert.equal(read(changed), old.replace('演示方式为线下。', '演示方式为线上。'))
  await run('合计费用', 'travel_total', false, 'denied')
  const total = await run('合计费用', 'travel_total', true, '228.50', 'mcp')
  assert.deepEqual(JSON.parse(total.result.text), { currency: 'CNY', count: 2, total: '228.50' })
  assert.deepEqual(errors, [])
  console.log(
    'PASS · actual files, SKILL.md body, exact edits, denied and allowed tool approvals, MCP decimal result and session agree',
  )
  await leave()
  assert.equal((await get('runtime')).namespace, before.namespace)
  assert.equal((await get('sessions')).length, 0)
  const ro = await selectedWorkspace(false)
  assert.notEqual(ro.namespace, access.namespace)
  assert.deepEqual(
    (await get('boards')).library.roles.map((r) => r.id),
    ['assistant'],
  )
  assert(!(await get('workers')).some((w) => w.tools.includes('write_file') || w.tools.includes('edit_file')))
  assert.equal((await get('sessions')).length, 0)
  await leave()
  const again = await selectedWorkspace(true)
  assert.equal(again.namespace, access.namespace)
  assert(read(changed).includes('演示方式为线上。'))
  assert.equal((await get('sessions')).length, 5)
  const team = await coordinate(ui, true)
  assert.equal(team.events.length, 7)
  await reassignWriter(ui, team.id)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · constrained three-task dispatch, broadcast, live task Q&A, owner decision, gated delivery, return, revision, reassign without tools and current attachment',
  )
  await click('新会话', page.locator('aside.rail'))
  await leave()
  console.log(
    'PASS · scope and history are isolated by folder and permission set, reopening preserves user edits',
  )
  const external = join(temp.path, 'workspace')
  const skills = join(temp.path, 'custom-skills')
  const receipt = join(temp.path, 'receipt.json')
  const manifest = join(temp.path, 'selected.json')
  const fixture = join(desktop, 'tests', 'fixtures', 'local-mcp.mjs')
  mkdirSync(external)
  mkdirSync(join(skills, 'check'), { recursive: true })
  writeFileSync(
    join(skills, 'check', 'SKILL.md'),
    '---\nname: check\ndescription: order rules\n---\nOnly check the supplied order',
  )
  writeFileSync(
    manifest,
    JSON.stringify({ mcpServers: { store: { command: process.execPath, args: [fixture, receipt] } } }),
  )
  // Only the operating-system picker and trust prompt are scripted. Everything after them is real.
  await app.evaluate(
    ({ dialog }, paths) => {
      let times = 0
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()] })
      dialog.showMessageBox = async (_win, options) => {
        if (
          options.message.includes('完全访问') &&
          options.detail.includes('当前会话') &&
          options.detail.includes('MCP')
        )
          return { response: 1 }
        if (!options.detail.includes('local-mcp.mjs') || !options.detail.includes('workspace'))
          throw Error('missing launch context')
        return { response: times++ === 0 ? 0 : 1 }
      }
    },
    [external, skills, manifest],
  )
  await click('本地任务')
  for (const action of ['选择目录', '选择技能', '选择配置']) await click(action, dialog)
  await click('进入工作区', dialog)
  await dialog.getByText(/已取消启动 MCP/).waitFor()
  assert(!existsSync(receipt))
  await click('进入工作区', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await field('会话输入').waitFor()
  const status = () => JSON.parse(read(receipt))
  assert(status().running && status().envIsolated && status().ready)
  assert.equal((await get('boards')).library.skills[0].id, 'check')
  const scoped = (await get('runtime')).workspace
  const full = scoped.write && scoped.shells.length > 0
  if (process.platform === 'win32') assert(full)
  const order = await run('查订单', 'store_order_get', true, '待收货', undefined, full)
  if (full) console.log('PASS · full terminal access still requires independent MCP tool confirmation')
  assert.equal(JSON.parse(order.result.text).order, 'DEMO-62')
  await leave()
  for (let i = 0; i < 65 && status().running; i++) await delay(100)
  assert.equal(status().running, false)
  assert.deepEqual(errors, [])
  console.log(
    'PASS · independently selected stdio plugin, declined launch, no inherited credentials, explicit approval and process shutdown',
  )
  await ui.close()
  ui = undefined
  ui = await modelWindow(profile, 'daily')
  const restarted = await ui.get('runtime')
  assert.equal(restarted.namespace, before.namespace)
  assert(!restarted.localTasks)
  assert(restarted.workspace?.path && restarted.workspace.path === before.workspace.path)
  assert(!JSON.parse(read(receipt)).running)
  console.log(
    'PASS · restart restores the personal folder without reauthorizing an external project or relaunching a plugin',
  )
} catch (e) {
  if (ui) {
    const text = await ui.page
      .locator('body')
      .innerText()
      .catch(() => '')
    console.error('Synthetic test context', text.slice(-650), errors)
    await ui.snap('error').catch(() => {})
  }
  throw e
} finally {
  if (ui) await ui.close()
  server.closeAllConnections()
  server.close()
  temp.close()
}
