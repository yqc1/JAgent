// Opt-in live exercise. Generate a dedicated workspace, skill and stdio manifest under a temporary root.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { desktop } from '../scripts/paths.mjs'
import { query, requireDeepSeek } from './deepseek-checks.mjs'

export async function extensionChecks(ui, root) {
  const { page, app, click, field, get, dialog } = ui
  await requireDeepSeek(ui)
  const work = join(root, 'workspace')
  const skills = join(root, 'skills')
  const config = join(root, 'servers.json')
  const receipt = join(root, 'process.json')
  const fixture = join(desktop, 'tests', 'fixtures', 'local-mcp.mjs')
  const file = join(work, '交接记录.md')
  const before = '演示方式为线下。'
  const after = '演示方式为线上。'
  const original = '# 海风小组交接\n\n本次内测日期待确认。\n' + before + '\n仅限练习样本。\n'
  mkdirSync(work)
  mkdirSync(skills)
  mkdirSync(join(skills, 'order-check'))
  writeFileSync(file, original)
  writeFileSync(
    join(skills, 'order-check', 'SKILL.md'),
    '---\nname: order-check\ndescription: 按编号核实练习订单状态\n---\n只调用一次 store_order_get 查询指定订单，成功后以「海风查单」为标题，保留原订单号和状态。未获准时不要编造结果。',
  )
  writeFileSync(
    config,
    JSON.stringify({ mcpServers: { store: { command: process.execPath, args: [fixture, receipt] } } }),
  )
  // Only supply the OS picker responses. JAgent parses the manifest and launches the actual program.
  await app.evaluate(
    ({ dialog }, { paths, fixture, work }) => {
      let approved = false
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()] })
      dialog.showMessageBox = async (_win, options) => {
        if (!options.detail.includes(JSON.stringify(fixture)) || !options.detail.includes(work))
          throw Error('Unexpected MCP confirmation')
        const response = approved ? 1 : 0
        approved = true
        return { response }
      }
    },
    { paths: [work, skills, config], fixture, work },
  )
  if (!(await field('会话输入').isVisible())) await click('新会话', page.locator('aside.rail'))
  await click('本地任务')
  for (const label of ['选择目录', '选择技能', '选择配置']) await click(label, dialog)
  await dialog.getByText('MCP 服务 · store', { exact: true }).waitFor()
  const write = field('允许申请修改文件')
  await write.and(page.locator('input:enabled')).waitFor({ state: 'attached' })
  await write.check({ force: true })
  await click('进入工作区', dialog)
  await dialog.getByText(/已取消启动 MCP/).waitFor()
  assert(!existsSync(receipt))
  await click('进入工作区', dialog)
  await dialog.waitFor({ state: 'hidden' })
  const scope = (await get('runtime')).localTasks
  assert.equal(scope.path, work)
  assert(scope.write)
  assert.deepEqual(scope.servers, ['store'])
  const status = () => JSON.parse(readFileSync(receipt, 'utf8'))
  assert(status().ready && status().running && status().envIsolated)
  const order = await query(
    ui,
    'order',
    '请用 open_skill 载入 order-check，再按技能说明用 store_order_get 查询练习订单 DEMO-62。只输出技能要求的标题、单号和查询状态。',
    { name: 'store_order_get', allow: true, args: { id: 'DEMO-62' } },
  )
  for (const word of ['海风查单', 'DEMO-62', '待收货']) assert(order.text.includes(word), 'Missing ' + word)
  for (const name of ['open_skill', 'store_order_get'])
    assert(order.tools.some((e) => e.name === name && e.status === 'ok'))
  assert(order.tools.every((e) => e.status === 'ok'))
  const prompt =
    '请先用 read_file 读取交接记录.md，再调用一次 edit_file，仅将「演示方式为线下。」替换为「演示方式为线上。」。替换前后不带书名号和换行，保留其他所有文字。若未获批准，只回答「未修改」，不要重试。成功后只回答「已修改」。'
  const approval = { name: 'edit_file', args: { path: '交接记录.md', before, after } }
  const edits = []
  for (const allow of [false, true]) {
    assert.equal(readFileSync(file, 'utf8'), original)
    const edit = await query(ui, allow ? 'edit-accepted' : 'edit-declined', prompt, { ...approval, allow })
    assert(edit.tools.some((e) => e.name === 'read_file' && e.status === 'ok'))
    assert.deepEqual(
      edit.tools.filter((e) => e.name === 'edit_file').map((e) => e.status),
      [allow ? 'ok' : 'denied'],
    )
    assert(edit.text.includes(allow ? '已修改' : '未修改'))
    assert.equal(readFileSync(file, 'utf8'), allow ? original.replace(before, after) : original)
    edits.push(edit)
  }
  await click('本地任务')
  await click('返回个人工作区', dialog)
  await dialog.waitFor({ state: 'hidden' })
  for (let n = 0; n < 60 && status().running; n++) await delay(100)
  assert.equal(status().running, false)
  assert(!(await get('runtime')).localTasks)
  console.log('PASS · DeepSeek, custom skill, external MCP, declined and allowed edit, shutdown')
  return [order, ...edits]
}
