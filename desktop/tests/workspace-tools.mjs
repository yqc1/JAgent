// Hidden desktop with a disposable Git repository, a scripted loopback provider and the real Java tool loop.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { personalWindow } from './personal-window.mjs'

const folder = temporaryDirectory('repo')
// The native picker can return an 8.3 path. The UI, runtime and approval must all show its full path.
const repo = realpathSync.native(folder.path)
const example = '看下我的 Git 提交，每天帮我整理日报，这个帮我创建一个员工吧'
const profile = {
  name: 'Git 日报助理',
  duty: '整理仓库当天的提交记录。',
  rules: '先用 git_log 核对提交编号和日期，不猜测未提交的工作。',
}
const summary = '汇总今天的 Git 日报，检查项目说明并保存到日报.md'
const script = "printf '%s\\n' '终端确认' > terminal.txt\ncat terminal.txt"
const config = {
  cwd: repo,
  windowsHide: true,
  stdio: 'pipe',
  encoding: 'utf8',
  env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' },
}
const git = (...args) =>
  execFileSync(
    'git',
    [
      '-c',
      'core.hooksPath=/dev/null',
      '-c',
      'commit.gpgSign=false',
      '-c',
      'user.name=Demo',
      '-c',
      'user.email=demo@example.invalid',
      ...args,
    ],
    config,
  )
const get = (page, method, args) =>
  page.evaluate(([name, input]) => window.jagent.call(name, input), [method, args])
async function roster(page) {
  const { namespace } = await get(page, 'runtime')
  return get(page, 'employeeDirectory', { namespace })
}
let hash
const failures = []
function respond(body, calls) {
  try {
    const latest = body.messages.at(-1)
    const index = body.messages.findLastIndex((m) => m.role === 'user')
    const original = body.messages[index].content
    const packet = original.startsWith('{') ? JSON.parse(original) : {}
    const task = packet.request ?? original
    const results = body.messages
      .slice(index + 1)
      .filter((m) => m.role === 'tool')
      .map((m) => m.content)
    const names = body.tools?.map((t) => t.function.name) ?? []
    const call = (name, args) => ({
      role: 'assistant',
      content: null,
      tool_calls: [
        { id: 'desk' + calls.length, type: 'function', function: { name, arguments: JSON.stringify(args) } },
      ],
    })
    if (
      latest.role === 'tool' &&
      latest.content.startsWith('{') &&
      JSON.parse(latest.content).kind === 'jagent.team.v1'
    ) {
      const report = JSON.parse(latest.content).tasks[0]
      assert.equal(report.title, profile.name)
      if (report.status === 'denied') {
        assert.equal(report.text, '')
        return '终端已拒绝'
      }
      assert.equal(report.status, 'done')
      return '主 Agent 已复核 · ' + report.text
    }
    const employee = task.startsWith('Complete your part')
    const readOnly = task.includes('只读检查')
    for (const key of ['workspace_info', 'list_files', 'read_file', 'search_files', 'git_log'])
      assert(names.includes(key), key)
    for (const key of ['write_file', 'edit_file', 'bash']) assert.equal(names.includes(key), !readOnly, key)
    if (process.platform === 'win32') assert.equal(names.includes('powershell'), !readOnly)
    for (const key of ['create_employee', 'list_employees']) assert.equal(names.includes(key), !employee)
    if (packet.context) {
      assert(names.includes('delegate_tasks'))
      assert.equal(packet.context.employees[0].name, profile.name)
      if (task !== '查看名册') return call('delegate_tasks', { tasks: [{ employee: 1, task }] })
    } else assert(!names.includes('delegate_tasks'))
    if (employee) {
      assert(task.includes(profile.duty))
      if (readOnly) return '只读权限已核对'
      if (task.includes('终端验证')) {
        if (!results.length) return call('bash', { command: script })
        const value = JSON.parse(latest.content)
        assert.equal(value.exitCode, 0)
        assert.equal(value.output.trim(), '终端确认')
        return '终端执行成功'
      }
      assert(task.includes(summary))
      if (!results.length) return call('git_log', { period: 'today' })
      const record = JSON.parse(results[0]).commits[0]
      assert(hash.startsWith(record.id))
      assert.equal(record.subject, '修复合同金额显示')
      assert(!results[0].includes('demo@example.invalid'))
      if (results.length === 1) return call('list_files', { path: '.' })
      assert.match(results[1], /说明.md/)
      assert.doesNotMatch(results[1], /\.env|\.git/)
      if (results.length === 2) return call('search_files', { path: '.', query: '验收' })
      assert.match(results[2], /完成验收/)
      if (results.length === 3) return call('read_file', { path: '说明.md' })
      assert.equal(results[3], '已完成验收')
      if (results.length === 4)
        return call('write_file', { path: '日报.md', content: record.id + ' 修复合同金额显示\n已完成验收' })
      assert.equal(JSON.parse(results[4]).path, '日报.md')
      if (results.length === 5)
        return call('edit_file', { path: '日报.md', before: '已完成验收', after: '验收通过' })
      assert.equal(JSON.parse(results[5]).path, '日报.md')
      return '日报已保存 · ' + record.id
    }
    if (task === example) {
      if (!results.length) return call('create_employee', profile)
      if (latest.content.includes('denied')) return '已取消员工创建'
      const result = JSON.parse(latest.content)
      assert.equal(result.status, 'created')
      assert.equal(result.scheduled, false)
      return '日报助理已加入，未设置定时任务'
    }
    if (task === '查看工作目录') {
      if (!results.length) return call('workspace_info', {})
      const info = JSON.parse(latest.content)
      assert(!info.repository && info.directory.endsWith('工作文件'))
      assert(info.shells.includes('bash') && info.gitAvailable)
      return '已读取默认目录'
    }
    if (task === '文字回答不能注册') return '已创建虚构助理'
    if (task === '查看名册') {
      if (!results.length) return call('list_employees', {})
      assert.deepEqual(JSON.parse(latest.content), [{ name: profile.name, active: true }])
      return '查到一位真实员工'
    }
    throw Error('Unexpected fixture request')
  } catch (e) {
    failures.push(e.message)
    console.error('Local fixture assertion', e.stack?.slice(0, 750))
    return '脚本断言未通过'
  }
}
async function run(ui) {
  let { page, click, button, field, snap, calls } = ui
  const send = async (text) => {
    await field('会话输入').fill(text)
    await click('运行')
  }
  const answer = async (text) =>
    page.locator('.agent-chat .result-copy').filter({ hasText: text }).last().waitFor()
  const first = await get(page, 'runtime')
  assert(first.workspace && first.personal)
  assert.equal(first.rosterNamespace, first.namespace)
  assert.equal(first.workspace.write, true)
  await click('Agent 与技能')
  await page.locator('.library-tab button').filter({ hasText: '工具' }).click()
  for (const tool of ['create_employee', 'read_file', 'git_log', 'bash']) {
    await field('搜索能力').fill(tool)
    await page.locator('.library-card').getByText(tool, { exact: true }).first().waitFor()
  }
  await click('新会话')
  assert.equal((await roster(page)).revision, 0)
  await assert.rejects(get(page, 'employeeDirectory', { namespace: 'other' }), /当前个人工作区/)
  await assert.rejects(
    get(page, 'saveEmployees', { namespace: 'other', snapshot: { revision: 0, entries: [] } }),
    /当前个人工作区/,
  )
  await ui.resize(860, 670)
  assert(await page.locator('.prompt-tools').evaluate((el) => el.clientWidth + 1 >= el.scrollWidth))
  await ui.resize(1000, 740)
  await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
  await snap('tools-start')
  await send('查看工作目录')
  await answer('已读取默认目录')
  await send('文字回答不能注册')
  await answer('已创建虚构助理')
  assert.equal(await page.locator('.hiring-receipt').count(), 0)
  assert.equal((await roster(page)).revision, 0)
  await send(example)
  await button('暂不创建').waitFor()
  assert.equal((await roster(page)).entries.length, 0)
  await click('暂不创建')
  await answer('已取消员工创建')
  assert.equal((await roster(page)).revision, 0)
  await click('新会话')
  await send(example)
  await button('确认创建员工').waitFor()
  const card = page.locator('.approval-card')
  for (const value of [profile.name, profile.duty, profile.rules, '不会开启定时任务'])
    assert((await card.innerText()).includes(value))
  if (process.env.JAGENT_TEST_SCREENSHOTS) await page.locator('.toaster').first().waitFor({ state: 'hidden' })
  await snap('tools-create')
  await click('确认创建员工')
  await answer('日报助理已加入')
  assert.equal((await roster(page)).entries[0].name, profile.name)
  await page.locator('.hiring-receipt').filter({ hasText: profile.name }).waitFor()
  console.log('PASS · real create_employee approval, refusal, no text side effects or silent schedule')
  await click('查看名册')
  await page.locator('.text-employee h3').filter({ hasText: profile.name }).waitFor()
  ui = await ui.reopen()
  ;({ page, click, button, field, snap } = ui)
  await send('查看名册')
  await answer('查到一位真实员工')
  await click('新会话')
  for (const task of ['新建日报.md，再编辑第一行', '查看员工手册.md，列出关键条款']) {
    await field('会话输入').fill('请 @' + profile.name + ' ' + task)
    await page.getByText('本次仅可指派 ' + profile.name, { exact: false }).waitFor()
    assert.equal(await page.locator('.hire-hint').count(), 0)
  }
  await field('会话输入').fill(summary)
  assert.equal(await page.locator('.staff-routing').count(), 0)
  const before = calls.length
  await ui.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, folder.path)
  await click('切换工作目录')
  await click('选择目录')
  await page.locator('.local-rows').getByText(repo, { exact: true }).waitFor()
  assert(await field('允许申请运行终端命令').isChecked())
  await field('带上当前草稿').check({ force: true })
  await snap('tools-folder')
  await click('进入工作区')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await field('会话输入').waitFor()
  assert.equal(await field('会话输入').inputValue(), summary)
  assert.equal(calls.length, before)
  const selected = await get(page, 'runtime')
  assert.notEqual(selected.namespace, first.namespace)
  assert.equal(selected.rosterNamespace, first.rosterNamespace)
  assert(selected.workspace.repository && selected.workspace.git)
  assert.equal(selected.workspace.path, repo)
  await assert.rejects(
    get(page, 'saveEmployees', { namespace: first.namespace, snapshot: { revision: 1, entries: [] } }),
    /当前个人工作区/,
  )
  assert.equal(await page.locator('.staff-routing').count(), 0)
  await click('运行')
  const output = join(repo, '日报.md')
  await button('允许本次调用').waitFor()
  assert(!existsSync(output))
  assert((await page.locator('.approval-card').innerText()).includes(profile.name))
  const preview = page.locator('.file-preview')
  assert.match(await preview.innerText(), /修复合同金额显示/)
  await snap('tools-write')
  await click('允许本次调用')
  await preview.getByText('验收通过', { exact: true }).waitFor()
  assert(readFileSync(output, 'utf8').endsWith('已完成验收'))
  await click('允许本次调用')
  await answer('主 Agent 已复核 · 日报已保存')
  assert(readFileSync(output, 'utf8').endsWith('验收通过'))
  console.log(
    'PASS · restart, scoped roster, explicit unsent draft transfer, automatic employee, Git, list, search, read, approved create and exact edit',
  )
  for (const allow of [false, true]) {
    await send('Git 日报，终端验证')
    await button('允许执行一次').waitFor()
    const terminal = join(repo, 'terminal.txt')
    assert(!existsSync(terminal))
    assert.equal(await page.locator('.terminal-script').textContent(), script)
    assert((await page.locator('.approval-card').innerText()).includes(repo))
    if (allow) await snap('tools-bash')
    await click(allow ? '允许执行一次' : '拒绝')
    await answer(allow ? '终端执行成功' : '终端已拒绝')
    assert.equal(existsSync(terminal), allow)
    if (allow) assert.equal(readFileSync(terminal, 'utf8').trim(), '终端确认')
  }
  await click('切换工作目录')
  await click('切换目录')
  await click('选择目录')
  await page.locator('.local-rows').getByText(repo, { exact: true }).waitFor()
  await field('允许申请修改文件').uncheck({ force: true })
  assert(!(await field('允许申请运行终端命令').isChecked()))
  assert(await field('允许申请运行终端命令').isDisabled())
  await click('进入工作区')
  await page.getByRole('dialog').waitFor({ state: 'hidden' })
  await field('会话输入').waitFor()
  assert.notEqual((await get(page, 'runtime')).namespace, selected.namespace)
  await send('Git 日报，只读检查')
  await answer('只读权限已核对')
  assert.deepEqual(failures, [])
  console.log(
    'PASS · denied and approved Bash as employee, separate read-only scope, no roster tools on employees',
  )
}

try {
  git('init', '--quiet')
  writeFileSync(join(repo, '说明.md'), '已完成验收')
  writeFileSync(join(repo, '.env'), 'not part of this task')
  git('add', '--', '说明.md')
  git('commit', '-qm', '修复合同金额显示')
  hash = git('rev-parse', 'HEAD').trim()
  await personalWindow(async (ui) => {
    try {
      await run(ui)
    } catch (e) {
      console.error(failures.slice(-1))
      throw e
    }
  }, respond)
} finally {
  folder.close()
}
