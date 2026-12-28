// Only used by the opt-in DeepSeek checks. Stop before sending a prompt if either layer points elsewhere.
import assert from 'node:assert/strict'
import { readAnswer } from './answer.mjs'
import { setTimeout as delay } from 'node:timers/promises'
import { runTools } from './coordination.mjs'

export async function requireDeepSeek(ui) {
  const book = await ui.page.evaluate(() => window.jagent.modelBook())
  assert.equal(book.entries.length, 1, 'Use the dedicated DeepSeek test profile')
  const entry = book.entries[0]
  assert(entry.id === book.defaultId && entry.provider === 'deepseek' && entry.model === 'deepseek-flash')
  assert(entry.endpoint === 'https://api.deepseek.com/chat/completions')
  assert(!entry.apiKey && (entry.auth === 'env' || (entry.auth === 'key' && entry.hasKey)))
  const current = await ui.get('runtime')
  assert(current.personal && !current.localModel)
  const models = (await ui.get('health')).backend.models
  assert.equal(models.length, 1)
  assert(models[0].alias === entry.id && models[0].provider === 'deepseek' && models[0].model === entry.model)
  return entry.id
}

// The test only answers the expected approval, once, after checking both the API and the rendered arguments.
export async function query(ui, label, prompt, approval) {
  const { page, get, click, field, snap } = ui
  const alias = await requireDeepSeek(ui)
  const previous = new Set((await get('runs')).map((r) => r.id))
  await click('新会话', page.locator('aside.rail'))
  await field('会话输入').fill(prompt)
  await click('运行')
  const until = Date.now() + 65000
  let answered
  while (Date.now() < until) {
    const current = (await get('runs')).find((r) => !previous.has(r.id))
    if (current?.approvals.length) {
      assert(approval, 'Unexpected approval')
      assert.equal(current.approvals.length, 1)
      const a = current.approvals[0]
      assert.equal(a.tool, approval.name)
      if (!answered) {
        assert.deepEqual(JSON.parse(a.arguments), approval.args)
        const preview = page.locator('.approval-card')
        await preview
          .getByText({ write_file: '新建文件', edit_file: '修改文件' }[a.tool] ?? '请求调用 ' + a.tool, {
            exact: true,
          })
          .waitFor()
        assert.deepEqual(JSON.parse(await preview.locator('.code-card').textContent()), approval.args)
        if (approval.name === 'edit_file')
          assert.deepEqual(await preview.locator('.file-preview pre').allTextContents(), [
            approval.args.before,
            approval.args.after,
          ])
        await snap(label + '-approval')
        await click(approval.allow ? '允许本次调用' : '拒绝')
        answered = a.id
      } else assert.equal(a.id, answered, 'Repeated approval after decision')
    }
    if (current && !['RUNNING', 'WAITING_APPROVAL'].includes(current.status)) {
      const { run, result } = await get('run', { id: current.id })
      assert.equal(run.status, 'SUCCEEDED')
      assert.equal(run.model, alias)
      assert.equal(!!answered, !!approval)
      const tools = await runTools(page, run.id)
      const view = page.locator('.agent-chat .result-copy').last()
      await view.waitFor()
      assert.equal(await readAnswer(page), result.text.trim())
      assert.equal((await get('session', { id: run.session })).messages.at(-1).text, result.text)
      await page.locator('.toaster').first().waitFor({ state: 'hidden', timeout: 5500 })
      await snap(label)
      console.log(
        'DeepSeek ·',
        label,
        result.usage,
        tools.map((e) => e.name + ' ' + e.status),
      )
      return { label, text: result.text, usage: result.usage, tools }
    }
    await delay(200)
  }
  throw Error('Timed out waiting for ' + label)
}

export async function readOnlyChecks(ui) {
  const scope = (await ui.get('runtime')).localTasks
  assert(scope.practice && !scope.write)
  const first = await query(
    ui,
    'meeting-owner',
    'Meeting note: Clara will review the invoice on Friday. Who will review the invoice? Answer with the name only.',
  )
  assert.equal(first.text.trim(), 'Clara')
  const second = await query(
    ui,
    'reminder',
    'Please draft a short one-line reminder for a team meeting at 10 AM on Tuesday. Do not send it.',
  )
  assert.match(second.text, /Tuesday/i)
  assert.match(second.text, /10(?::00)?\s*a\.?m/i)
  assert.equal(second.text.trim().split(/\r?\n/).length, 1)
  const third = await query(
    ui,
    'receipt',
    '请用 read_file 读取差旅报销.csv，回答 TR-03 的项目和票据状态。仅回答项目与状态。',
  )
  assert(third.tools.some((e) => e.name === 'read_file' && e.status === 'ok'))
  assert(third.text.includes('餐费') && third.text.includes('待补'))
  const records = [first, second, third]
  assert(records.every((r) => r.tools.every((t) => t.status === 'ok')))
  return records
}
