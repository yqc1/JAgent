// Called only by opted-in live tests. Uses fictional prompts, no local files or external tools.
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'
import { withTestProfile } from './deepseek-profile.mjs'

export async function checkAutomaticChat(ui) {
  const { page, field, click } = ui
  const button = (name) => page.getByRole('button', { name, exact: true })
  const get = (key, data) => page.evaluate(([key, data]) => window.jagent.call(key, data), [key, data])
  const book = await page.evaluate(() => window.jagent.modelBook())
  assert.equal(book.entries.length, 1)
  const model = book.entries[0]
  assert.equal(model.provider, 'deepseek')
  assert.equal(model.endpoint, 'https://api.deepseek.com/chat/completions')
  assert.equal(book.defaultId, model.id)
  assert(!model.apiKey)
  const runtime = await get('runtime')
  assert(runtime.personal && !runtime.localTasks)
  assert.deepEqual(
    (await get('health')).backend.models.map((m) => m.provider),
    ['deepseek'],
  )
  assert.equal(await button('自动协作').getAttribute('aria-pressed'), 'true')
  async function send(name, prompt) {
    await click('新会话')
    const before = new Set((await get('runs')).map((r) => r.id))
    await field('会话输入').fill(prompt)
    await click('运行')
    const end = Date.now() + 145000
    while (Date.now() < end) {
      const run = (await get('runs')).find((r) => !before.has(r.id))
      if (run && run.status !== 'RUNNING') {
        assert.equal(run.worker, 'assistant')
        assert.equal(run.model, model.id)
        assert.equal(run.status, 'SUCCEEDED')
        const { result } = await get('run', { id: run.id })
        const history = await get('session', { id: run.session })
        assert.equal(history.messages.at(-1).text, result.text)
        const outcomes = history.messages
          .filter((m) => m.role === 'TOOL')
          .map((m) => {
            if (m.text.includes('jagent.team.v1')) return 'delivered'
            if (m.text.includes('Already delegated')) return 'blocked duplicate'
            if (m.text.includes('Missing after')) return 'empty prerequisites omitted'
            if (m.text.includes('earlier task')) return 'invalid dependency'
            if (m.text.includes('Unknown argument')) return 'unsupported field'
            if (m.text.includes('Missing ')) return 'missing field'
            if (m.text.includes('No such tool')) return 'unknown tool'
            return 'other'
          })
        const plan = history.messages
          .flatMap((m) => m.calls ?? [])
          .filter((c) => c.name === 'delegate_tasks')
          .map((c) => JSON.parse(c.arguments).tasks)
        if (outcomes.length)
          console.log(
            'DeepSeek · planning',
            JSON.stringify({
              outcomes,
              plans: plan.map((rows) => rows.map((r) => [r.employee, r.after ?? []])),
            }),
          )
        if (name === 'complex') {
          assert.equal(plan.length, 1)
          assert.equal(plan[0].length, 3)
          assert.deepEqual(
            plan[0].slice(0, 2).map((row) => row.after ?? []),
            [[], []],
          )
          assert.deepEqual([...(plan[0][2].after ?? [])].sort(), [1, 2])
        }
        const children = result.outputs.filter((o) => /^assistant\/auto\/t[1-4]$/.test(o.path))
        await page.locator('.agent-chat .result-copy').last().waitFor()
        if (children.length) {
          const progress = page.locator('.auto-progress').last()
          await progress.waitFor()
          if (await progress.locator('details:not([open])').count()) await progress.locator('summary').click()
          await progress
            .locator('.crew-node[data-state="done"]')
            .nth(children.length - 1)
            .waitFor()
        }
        const shown = await page.locator('.auto-progress .crew-node[data-state="done"]').count()
        console.log(
          'DeepSeek ·',
          name,
          JSON.stringify({
            calls: run.usage.modelCalls,
            tools: run.usage.toolCalls,
            children: children.length,
            shown,
            input: run.usage.inputTokens,
            output: run.usage.outputTokens,
          }),
        )
        assert.equal(shown, children.length)
        assert(result.text.trim())
        return { count: children.length, calls: run.usage.modelCalls }
      }
      await pause(500)
    }
    throw Error('Live test deadline reached')
  }
  const greeting = await send('simple', '把“下周一开会”改写成一句礼貌的通知，限 20 个字。')
  assert.equal(greeting.calls, 1)
  assert.equal(greeting.count, 0)
  // This opt-in test uses a dedicated profile. Never modify existing staff.
  const created = []
  const staff = [
    ['一致性测试员', '核对重复扣减与乱序风险'],
    ['迁移测试员', '核对灰度切换与回退方案'],
    ['复核测试员', '收到前两位的结论后做交叉核对并列出验收点'],
  ]
  await click('我的员工')
  assert.equal(
    await page.locator('.web-member').count(),
    0,
    'Live checks require an empty, dedicated employee directory',
  )
  try {
    for (const [name, duty] of staff) {
      await click('创建员工')
      await field('员工名称').fill(name)
      await field('日常职责').fill(duty)
      await click('确认创建员工')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      created.push(name)
    }
    const review = await send(
      'complex',
      '虚构项目计划把库存同步从数据库轮询迁移到消息队列。需要不停机切换，消息可能重复和乱序，不能重复扣减库存。请先独立分析一致性设计与灰度切换方案，再交叉核对前两份结论，合并成验收清单。每部分控制在 100 字以内。',
    )
    assert.equal(review.count, 3)
    assert.equal(review.calls, 5)
  } finally {
    await click('我的员工')
    for (const name of created) {
      const item = page.locator('.text-employee').filter({ hasText: name })
      await item.locator('summary').click()
      await click('移除员工')
      await click('确认移除')
      await item.waitFor({ state: 'detached' })
    }
  }
  console.log('PASS · real DeepSeek direct response and named employee analysis from chat')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await withTestProfile('auto-team-live', checkAutomaticChat)
}
