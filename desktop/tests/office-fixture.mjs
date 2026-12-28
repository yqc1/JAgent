// Only the test harness can prepare and select this isolated office workspace.
import assert from 'node:assert/strict'
import { readAnswer } from './answer.mjs'
import {
  existsSync,
  readFileSync,
  readdirSync,
  realpathSync,
  lstatSync,
  mkdirSync,
  copyFileSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { project, desktop, jar } from '../scripts/paths.mjs'
import { runTools } from './coordination.mjs'
function verifySources(root) {
  for (const folder of ['files', 'skills']) {
    const sample = join(project, 'examples', 'daily', folder)
    const live = join(root, folder)
    assert.equal(realpathSync(live), resolve(live))
    const list = (path) => readdirSync(path, { recursive: true }).sort()
    const expected = list(sample)
    assert.deepEqual(list(live), expected.sort(), 'Office test only supports the supplied sample data')
    for (const name of list(sample)) {
      const file = join(live, name)
      assert(!lstatSync(file).isSymbolicLink())
      if (lstatSync(file).isFile())
        assert(readFileSync(file).equals(readFileSync(join(sample, name))), 'Office test files have changed')
    }
  }
}

export function officeFixture(root) {
  const workspace = join(root, 'office')
  for (const name of [
    'files/会议纪要.md',
    'files/交接记录.md',
    'files/差旅报销.csv',
    'skills/expense-check/SKILL.md',
    'skills/meeting-actions/SKILL.md',
  ]) {
    const dest = join(workspace, name)
    mkdirSync(dirname(dest), { recursive: true })
    copyFileSync(join(desktop, '..', 'examples', 'daily', name), dest)
  }
  const files = realpathSync.native(join(workspace, 'files'))
  const travel = join(workspace, 'selected.json')
  const tool = process.platform === 'win32' ? 'java.exe' : 'java'
  const java = process.env.JAGENT_JAVA_HOME || process.env.JAVA_HOME
  writeFileSync(
    travel,
    JSON.stringify({
      mcp: {
        travel: [java ? join(java, 'bin', tool) : tool, '-cp', jar, 'dev.jagent.server.examples.ExpenseMcp'],
      },
    }),
  )

  verifySources(workspace)
  return { workspace, files, travel }
}
export async function selectOffice(ui, { workspace, files, travel }, write) {
  const { click, field, dialog, snap, get } = ui
  await click('本地任务')
  await ui.app.evaluate(
    ({ dialog }, paths) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [paths.shift()] })
      dialog.showMessageBox = async (_win, options) => {
        if (!options.detail.includes('ExpenseMcp') && !options.detail.includes('当前会话'))
          throw Error('Missing selected MCP details')
        return { response: 1 }
      }
    },
    [files, join(workspace, 'skills'), travel],
  )
  for (const action of ['选择目录', '选择技能', '选择配置']) await click(action, dialog)
  await dialog.getByText('MCP 服务 · travel', { exact: true }).waitFor()
  await field('允许申请运行终端命令').uncheck({ force: true })
  await field('允许申请修改文件').setChecked(write, { force: true })
  if (write) await snap('setup')
  await click('进入工作区', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await field('会话输入').waitFor()
  const state = await get('runtime')
  assert.equal(state.localTasks.write, write)
  assert.equal(state.localTasks.path, files)
  assert.deepEqual(state.localTasks.servers, ['travel'])

  assert(!state.workspace.shells.length)
  return state
}

async function runWithApproval(ui, task, tool, name, validate) {
  const { page, get, field, click, snap } = ui
  await click('新会话', page.locator('aside.rail'))
  await field('会话输入').fill(task)
  const old = new Set((await get('runs')).map((r) => r.id))
  await click('运行')
  const end = Date.now() + 80000
  let approved, run
  while (Date.now() < end) {
    const current = (await get('runs')).find((r) => !old.has(r.id))
    if (current?.approvals.length) {
      assert.equal(current.approvals.length, 1)
      const approval = current.approvals[0]
      assert.equal(approval.tool, tool)
      if (!approved) {
        const args = JSON.parse(approval.arguments)
        validate(args)
        await page.locator('.approval-card b').filter({ hasText: tool }).first().waitFor()
        assert.deepEqual(JSON.parse(await page.locator('.approval-card .code-card').textContent()), args)
        await snap(name + '-approval')
        await click('允许本次调用')
        approved = approval.id
      } else assert.equal(approved, approval.id, 'Unexpected repeated approval')
    }
    if (current && !['RUNNING', 'WAITING_APPROVAL'].includes(current.status)) {
      run = await get('run', { id: current.id })
      break
    }
    await delay(220)
  }
  assert.equal(run?.run.status, 'SUCCEEDED')
  const tools = await runTools(page, run.run.id)
  console.log('Usage', name, run.result.usage, tools.map((t) => t.name + ' ' + t.status).join(', '))
  assert(approved)
  assert(tools.every((e) => e.status === 'ok'))
  for (const expected of ['open_skill', 'read_file', tool])
    assert(
      tools.some((t) => t.name === expected),
      'missing ' + expected,
    )
  const session = await get('session', { id: run.run.session })
  assert.equal(session.messages.at(-1).text, run.result.text)
  await page.locator('.agent-chat .result-copy').last().waitFor()
  assert.equal(await readAnswer(page), run.result.text.trim())
  await snap(name)
  return { run, tools }
}

export async function meeting(ui, access) {
  const file = join(access.localTasks.path, '行动清单.md')
  assert(!existsSync(file))
  let body
  const task =
    '帮我整理例会待办。先用 list_files 查看根目录，用 search_files 查找“待处理”，再加载 meeting-actions 技能并读取会议纪要.md 原文。按技能要求用 write_file 创建行动清单.md，保留原日期。文件不超过 200 字。写入后只简短报告结果，不联系任何人。'
  const result = await runWithApproval(ui, task, 'write_file', 'meeting', (args) => {
    assert.equal(args.path, '行动清单.md')
    assert(!existsSync(file))
    body = args.content
    assert(body.startsWith('# 行动清单 · 海风') && body.length <= 300)
    for (const marker of ['小夏', '阿澈', '2027-01-04', '2027-01-06', '待确认'])
      assert(body.includes(marker), 'Missing marker ' + marker)
    assert.equal(body.match(/\[ \]/g)?.length, 2)
  })
  assert.equal(readFileSync(file, 'utf8'), body)
  assert(result.tools.some((e) => e.name === 'list_files'))
  assert(result.tools.some((e) => e.name === 'search_files'))
  console.log('PASS · approved action list equals the saved file, two dates, two owners and pending item')
  return result
}

export async function expense(ui) {
  const task =
    '请核对差旅报销表。先用 open_skill 加载 expense-check，再用 read_file 读取差旅报销.csv，按规则调用 travel_total 汇总一次，金额逐笔用两位小数字符串。列出已核合计、待补的单号和金额，120 字以内。只读核对，不写文件。'
  const result = await runWithApproval(ui, task, 'travel_total', 'expense', (args) => {
    assert.deepEqual([...args.amounts].sort(), ['186.50', '42.00'])
  })
  const text = result.run.result.text
  for (const token of ['票据核对单', '228.50', 'TR-03', '36.80'])
    assert(text.includes(token), 'Missing ' + token)
  console.log(
    'PASS · independent Java stdio service, two complete receipts equal 228.50, pending TR-03 excluded (36.80)',
  )
  return result
}
