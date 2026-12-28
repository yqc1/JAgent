// Opt-in. Always use an isolated hidden profile and a throwaway repo. Never authorize commands or file writes.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as pause } from 'node:timers/promises'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { modelWindow } from './model-window.mjs'
import { requireDeepSeek } from './deepseek-checks.mjs'

if (process.env.JAGENT_ALLOW_DEEPSEEK_TEST !== '1' || !process.env.DEEPSEEK_API_KEY)
  throw Error('Opt in to the DeepSeek tool test with a test key')
process.env.JAGENT_TEST_SILENT = '1'
const state = temporaryDirectory('tools-live')
const repo = temporaryDirectory('fictional')
let ui
const entry = {
  id: 'm_ds',
  provider: 'deepseek',
  endpoint: 'https://api.deepseek.com/chat/completions',
  auth: 'env',
  name: 'DeepSeek',
  model: 'deepseek-flash',
  stream: true,
  thinking: false,
  maxTokens: 1024,
}
const runtime = async () => ui.get('runtime')
async function send(text, allowHiring = false, label = 'assigned Git task') {
  await requireDeepSeek(ui)
  const prior = new Set((await ui.get('runs')).map((r) => r.id))
  await ui.field('会话输入').fill(text)
  await ui.click('运行')
  const limit = Date.now() + 120000
  let approved = false
  while (Date.now() < limit) {
    const run = (await ui.get('runs')).find((r) => !prior.has(r.id))
    if (run?.approvals.length) {
      const a = run.approvals[0]
      assert(
        allowHiring && !approved && run.approvals.length === 1 && a.tool === 'create_employee',
        'Unexpected tool approval',
      )
      const args = JSON.parse(a.arguments)
      assert(
        /git|提交/i.test(args.name + args.duty) && !Object.hasOwn(args, 'triggers'),
        'Missing Git employee',
      )
      const card = ui.page.locator('.hire-review')
      await card.waitFor()
      const preview = await card.innerText()
      assert(
        preview.includes(args.name) &&
          preview.includes(args.duty.trim()) &&
          preview.includes('不会开启定时任务'),
      )
      await ui.click('确认创建员工', card)
      approved = true
      await card.waitFor({ state: 'hidden' })
    } else if (run && run.status !== 'RUNNING') {
      if (run.status !== 'SUCCEEDED') {
        const failure = (await ui.get('run', { id: run.id })).result.error ?? ''
        const code = failure.match(
          /HTTP [0-9]{3}|timeout|timed out|connection|ConnectException|SSLHandshakeException/i,
        )?.[0]
        throw Error('DeepSeek test failed ' + run.status + ' ' + (code ?? 'no HTTP status'))
      }
      const { result } = await ui.get('run', { id: run.id })
      const history = await ui.get('session', { id: run.session })
      const names = history.messages.flatMap((m) => (m.calls ?? []).map((c) => c.name))
      console.log(
        'DeepSeek ·',
        allowHiring ? 'hire' : label,
        'calls',
        run.usage.modelCalls,
        'tools',
        run.usage.toolCalls,
        'approved',
        approved,
        'known operations',
        names
          .filter((n) =>
            ['workspace_info', 'create_employee', 'list_employees', 'delegate_tasks', 'git_log'].includes(n),
          )
          .join(','),
      )
      assert.equal(approved, allowHiring, 'The expected hiring proposal was missing')
      await ui.page.locator('.agent-chat .result-copy').last().waitFor()
      return { run, result, names }
    }
    await pause(350)
  }
  throw Error('DeepSeek test deadline reached')
}

try {
  const { DEEPSEEK_API_KEY: unused, ...env } = process.env
  const git = (...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'core.hooksPath=/dev/null',
        '-c',
        'commit.gpgSign=false',
        '-c',
        'user.name=Project Demo',
        '-c',
        'user.email=demo@example.invalid',
        ...args,
      ],
      {
        cwd: repo.path,
        windowsHide: true,
        stdio: 'pipe',
        encoding: 'utf8',
        env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' },
      },
    )
  git('init', '--quiet')
  git('commit', '--allow-empty', '-qm', '修复发票金额显示异常')
  const short = git('rev-parse', '--short', 'HEAD').trim()
  writeFileSync(
    join(state.path, 'models.json'),
    JSON.stringify({
      book: { entries: [entry], bindings: {}, defaultId: entry.id, revision: 1, autoStart: true },
      secrets: {},
    }),
  )
  ui = await modelWindow(state.path, 'workspace-live', true)
  await ui.field('会话输入').waitFor()
  const start = await runtime()
  assert(start.workspace && !start.workspace.repository)
  const creation = await send('看下我的 Git 提交，每天帮我整理日报，这个帮我创建一个员工吧', true)
  assert(creation.names.includes('create_employee'))
  const saved = await ui.get('employeeDirectory', { namespace: start.namespace })
  assert(saved.entries.length === 1 && saved.entries[0].active)
  await ui.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] })
  }, repo.path)
  await ui.click('切换工作目录')
  await ui.click('选择目录', ui.dialog)
  await ui.dialog.locator('.local-rows').getByText(realpathSync.native(repo.path), { exact: true }).waitFor()
  await ui.field('允许申请修改文件').uncheck({ force: true })
  await ui.click('进入工作区', ui.dialog)
  await ui.dialog.waitFor({ state: 'hidden' })
  await ui.field('会话输入').waitFor()
  const selected = await runtime()
  assert(selected.workspace.repository && selected.workspace.git && !selected.workspace.write)
  assert.equal(
    (await ui.get('employeeDirectory', { namespace: selected.namespace })).entries[0].id,
    saved.entries[0].id,
  )
  assert.equal(
    await ui.page.getByRole('button', { name: '自动协作', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  assert.equal(saved.entries[0].automatic, true)
  assert(!Object.hasOwn(saved.entries[0], 'triggers'))
  const direct = await send(
    '请用一句话解释“Git 日报”这个词的意思。只解释概念，无需查询或分派。',
    false,
    'same wording, unrelated intent',
  )
  assert(!direct.names.includes('delegate_tasks'), 'A definition question should not start a report')
  await ui.click('新会话')
  const delivery = await send(
    '帮我整理今天这个仓库里都改了什么，给同事看。请从当前项目历史中列出每一项的实际短哈希和内容，只读，不运行终端，不定时，不写文件。',
  )
  assert(delivery.names.includes('delegate_tasks'), 'The saved employee did not receive the task')
  assert(delivery.run.usage.toolCalls >= 2)
  assert(delivery.result.text.includes(short), 'Daily report omitted the actual hash')
  assert(delivery.result.text.includes('发票'), 'Daily report omitted the commit subject')
  console.log(
    'PASS · real DeepSeek proposed an employee, persisted after approval, ignored a lexical match and delegated a paraphrased request with a verified commit',
  )
} finally {
  try {
    await ui?.close()
  } finally {
    repo.close()
    state.close()
  }
}
