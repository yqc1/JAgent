// Only the isolated fixture process intercepts native prompts. Tool dispatch uses the bundled Java server.
import { strict as assert } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { personalWindow } from './personal-window.mjs'
const failures = []
const employee = '文档管理员'
function reply(body, calls) {
  try {
    const last = body.messages.at(-1)
    const tools = body.tools?.map((t) => t.function.name) ?? []
    const call = (name, args) => ({
      role: 'assistant',
      content: null,
      tool_calls: [
        {
          id: 'access_' + calls.length,
          type: 'function',
          function: { name, arguments: JSON.stringify(args) },
        },
      ],
    })
    if (last.role === 'tool') {
      const result = JSON.parse(last.content)
      if (result.status === 'created') return '已加入员工名册'
      if (result.kind === 'jagent.team.v1') {
        assert.equal(result.tasks.length, 1)
        if (result.tasks[0].status === 'denied') {
          assert.equal(result.tasks[0].text, '')
          return '操作已拒绝，未收到交付'
        }
        assert.equal(result.tasks[0].status, 'done')
        return '收到员工交付 · ' + result.tasks[0].text
      }
      assert.equal(result.exitCode, 0)
      assert.match(result.output, /ready/)
      return '终端完成'
    }
    if (last.content.startsWith('Complete your part')) {
      assert(!tools.includes('create_employee'))
      assert(!tools.includes('delegate_tasks'))
      const exe = process.platform === 'win32' ? 'powershell' : 'bash'
      return call(exe, { command: exe === 'powershell' ? "Write-Output 'ready'" : "echo 'ready'" })
    }
    const task = last.content.startsWith('{') ? JSON.parse(last.content).request : last.content
    if (task === '只读验证') {
      for (const tool of ['bash', 'powershell', 'create_employee', 'write_file', 'edit_file'])
        assert(!tools.includes(tool))
      assert(tools.includes('read_file'))
      return '只能读取'
    }
    if (task === '审阅员工信息')
      return call('create_employee', {
        name: employee,
        duty: '核对项目工作目录是否可用',
        rules: '验证结果后再回复',
      })
    if (task === '检查环境') {
      assert(tools.includes('delegate_tasks'))
      return call('delegate_tasks', { tasks: [{ employee: 1, task: '仅输出 ready 核对终端可用性' }] })
    }
    if (task === '工作区写入') return call('write_file', { path: 'grant.txt', content: 'current directory' })
    throw Error('Unexpected request')
  } catch (e) {
    failures.push(e.message)
    return '检查失败'
  }
}
const handler = (body, calls) => {
  const last = body.messages.at(-1)
  if (last.role === 'tool' && body.messages.at(-2)?.tool_calls?.[0]?.function.name === 'write_file')
    return last.content.includes('denied') ? '没有写入' : '文件已保存'
  return reply(body, calls)
}
await personalWindow(async (ui) => {
  let { page, app, click, button, field, snap, resize } = ui
  const access = (name) => button('访问权限 · ' + name)
  const option = (name) => page.getByRole('menuitemradio').filter({ hasText: name })
  const send = async (text) => {
    await field('会话输入').fill(text)
    await click('运行')
  }
  const answered = (text) => page.locator('.agent-chat').filter({ hasText: text }).last().waitFor()
  const set = async (from, to, accept = true) => {
    await app.evaluate((_, answer) => {
      globalThis.grantReply = answer ? 1 : 0
    }, accept)
    await access(from).click()
    await option(to).click()
    await access(accept ? to : from).waitFor()
  }
  try {
    await app.evaluate(({ dialog }) => {
      globalThis.prompts = []
      dialog.showMessageBox = async (_win, details) => {
        globalThis.prompts.push(details)
        return { response: globalThis.grantReply, checkboxChecked: false }
      }
    })
    const runtime = await page.evaluate(() => window.jagent.call('runtime'))
    assert(runtime.workspace.shells.length)
    const file = join(runtime.workspace.path, 'grant.txt')
    await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
    await resize(1024, 735)
    await access('请求批准').click()
    await page.locator('.access-popover:popover-open').waitFor()
    assert.equal(await page.getByRole('menuitemradio').count(), 4)
    await page.waitForFunction(() =>
      document.activeElement.matches('[role=menuitemradio][aria-checked=true]'),
    )
    await page.waitForFunction(
      () =>
        document.querySelector('.access-popover').getBoundingClientRect().bottom <=
        document.querySelector('.access-trigger').getBoundingClientRect().top,
    )
    await page.keyboard.press('End')
    assert(await option('完全访问').evaluate((el) => el === document.activeElement))
    await snap('access-open')
    await page.keyboard.press('Escape')
    await page.locator('.access-popover').waitFor({ state: 'hidden' })
    await set('请求批准', '完全访问', false)
    await set('请求批准', '只读')
    await send('只读验证')
    await answered('只能读取')
    await set('只读', '工作区自动')
    await send('工作区写入')
    await answered('文件已保存')
    assert.equal(readFileSync(file, 'utf8'), 'current directory')
    await set('工作区自动', '完全访问')
    const prompts = await app.evaluate(() => globalThis.prompts)
    assert.equal(prompts.length, 3)
    assert.equal(prompts.at(-1).cancelId, 0)
    assert.equal(prompts.at(-1).defaultId, 0)
    assert.match(prompts.at(-1).detail, /受派员工/)
    assert.match(prompts.at(-1).detail, /MCP/)
    await snap('access-full')
    await send('审阅员工信息')
    await button('确认创建员工').waitFor()
    assert(await button('确认创建员工').isEnabled())
    await click('确认创建员工')
    await page.locator('.hiring-receipt').waitFor()
    await send('检查环境')
    // The first PowerShell process on a hosted Windows runner can take most of the 60 s tool budget.
    await page.locator('.agent-chat').filter({ hasText: '收到员工交付' }).last().waitFor({ timeout: 75000 })
    const session = await page.evaluate(async () => (await window.jagent.call('runs'))[0].session)
    assert.equal(
      await page.evaluate(([n, id]) => window.jagent.sessionAccess(n, id), [runtime.namespace, session]),
      'full',
    )
    await assert.rejects(
      page.evaluate(
        (id) =>
          window.jagent.call('start', {
            worker: 'assistant',
            session: id,
            task: 'stale',
            displayedAccess: 'ask',
          }),
        session,
      ),
      /权限已变化/,
    )
    await click('分支')
    await access('请求批准').waitFor()
    await click('新会话')
    await access('请求批准').waitFor()
    await send('检查环境')
    await button('拒绝').waitFor()
    await page
      .locator('.auto-progress[data-phase="quiet"] .crew-worker[data-approval="true"][data-route="still"]')
      .waitFor()
    await snap('access-employee-approval')
    await click('本轮办公室')
    await page.locator('.chat-office .office-pin').filter({ hasText: '等你批准' }).waitFor()
    await snap('access-office-approval')
    await click('查看审批')
    await page.waitForFunction(() => {
      const active = document.activeElement
      const reader = document.querySelector('.chat-reader').getBoundingClientRect()
      return active?.matches('.approval-card') && active.getBoundingClientRect().top >= reader.top - 1
    })
    assert.equal(await page.locator('.approval-card').count(), 1)
    await button('拒绝').waitFor()
    await snap('access-office-request')
    await click('本轮办公室')
    await set('请求批准', '完全访问')
    await page
      .locator('.turn-grant')
      .filter({ hasText: /本轮仍按「请求批准」/ })
      .waitFor()
    await button('拒绝').waitFor()
    await click('拒绝')
    await answered('操作已拒绝，未收到交付')
    await page.locator('.auto-progress summary').filter({ hasText: '操作被拒绝' }).click()
    await page
      .locator('.auto-progress[data-phase="quiet"] .crew-worker[data-state="denied"][data-route="still"]')
      .waitFor()
    await snap('access-denied')
    await click('本轮办公室')
    await page.locator('.chat-office .office-pin[data-state="denied"]').waitFor()
    await page.locator('.turn-grant').waitFor({ state: 'hidden' })
    for (const stop of ['停止本轮任务', '停止协作']) {
      await click('新会话')
      await access('请求批准').waitFor()
      await send('检查环境')
      await button('拒绝').waitFor()
      await field('会话输入').fill('保留后续安排')
      if (stop === '停止协作') {
        await click('本轮办公室')
        await page.locator('.chat-office .office-pin').filter({ hasText: '等你批准' }).waitFor()
      }
      await click(stop)
      await button('拒绝').waitFor({ state: 'hidden' })
      await button('运行').waitFor()
      assert.equal(await field('会话输入').inputValue(), '保留后续安排')
      assert.equal(await page.evaluate(async () => (await window.jagent.call('runs'))[0].status), 'CANCELLED')
    }
    console.log(
      'PASS · approval jump selects the original request, denial and both stop controls preserve user decisions',
    )
    assert.deepEqual(failures, [])
    assert(existsSync(file))
    ui = await ui.reopen()
    ;({ page, app, click, button, field, snap, resize } = ui)
    assert.equal(
      await page.evaluate(([n, id]) => window.jagent.sessionAccess(n, id), [runtime.namespace, session]),
      'ask',
    )
    await access('请求批准').waitFor()
    console.log(
      'PASS · scoped native permission confirmation, full employee tool use, separate creation, fork, new chat and restart reset',
    )
  } catch (e) {
    await snap('access-fail').catch(() => {})
    const status = await page
      .evaluate(async () => (await window.jagent.call('runs'))[0]?.status)
      .catch(() => 'disconnected')
    console.error('Validation errors', failures, 'latest run:', status, 'provider calls:', ui.calls.length)
    throw e
  }
}, handler)
