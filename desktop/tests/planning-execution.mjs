// Opt-in, paid. The existing single-provider profile stays in Electron. New boards use a disposable state root.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { modelWindow } from './model-window.mjs'
import { requireDeepSeek } from './deepseek-checks.mjs'

const profile = process.env.JAGENT_DS_PROFILE
if (!profile || !existsSync(join(profile, 'models.json')) || process.env.JAGENT_ALLOW_DEEPSEEK_TEST !== '1')
  throw Error('Opt in with a dedicated DeepSeek profile')
process.env.JAGENT_TEST_SILENT = '1'
const space = temporaryDirectory('team-delivery')
let ui
try {
  ui = await modelWindow(profile, 'team-delivery', true)
  const { app, page, get } = ui
  const alias = await requireDeepSeek(ui)
  assert(!(await get('runtime')).localTasks)
  // Only this hidden test process has a different workspace directory. No provider file is copied.
  await app.evaluate(({ app, BrowserWindow }, dir) => {
    if (app.isPackaged || BrowserWindow.getAllWindows().some((w) => w.isVisible()))
      throw Error('Expected hidden development runtime')
    app.setPath('userData', dir)
  }, space.path)
  await page.evaluate(async () => {
    const local = await window.jagent.connect('demo')
    if (!local?.canRestore) throw Error('Startup profile cannot be restored')
    await window.jagent.connect('startup')
  })
  assert.equal(await requireDeepSeek(ui), alias)
  const catalog = await get('boards')
  assert.equal(catalog.boards.length, 0)
  assert.deepEqual(catalog.planners, [alias])
  assert(catalog.library.roles.every((r) => r.models.length === 1 && r.models[0] === alias))
  const runtime = await get('runtime')
  assert(existsSync(join(space.path, 'workspaces', runtime.namespace)))
  const goal =
    '虚构书店的客服交接演练，严格分两步。第一位专员记录测试书名，第二位专员引用前置交付中的完整书名，提交给负责人复核。无需查询任何资料。'
  const plan = await get('plan', { goal, model: alias })
  assert.equal(plan.steps.length, 2)
  assert.deepEqual(plan.steps[1].spec.deps, [plan.steps[0].id])
  const book = '蓝鲸-' + randomUUID().slice(0, 7).toUpperCase()
  const steps = plan.steps.map((step, index) => {
    assert.equal(step.spec.model, alias)
    const prompt =
      index === 0
        ? '此次仅处理合成数据，无需咨询用户。请用中文只输出“核对完成，测试书名为《' + book + '》”。'
        : '只读取前置任务提供的测试书名。在交接摘要中原样列出完整书名（包括短横线后的编号），无需询问额外资料。'
    return {
      ...step,
      spec: { ...step.spec, tools: [], skills: [], maxCalls: 0, deadline: 1, prompt },
      skillVersions: {},
    }
  })
  assert(!JSON.stringify(steps[1]).includes(book))
  const id = 'trial-' + randomUUID()
  await get('create', { id, title: '虚构书店交接', template: 'blank' })
  assert.equal(await requireDeepSeek(ui), alias)
  await get('command', {
    id,
    commandId: randomUUID(),
    expectedVersion: plan.expectedVersion,
    type: 'assignTeam',
    input: { steps, start: true },
  })
  let board
  const until = Date.now() + 90000
  while (Date.now() < until) {
    board = (await get('board', { id })).board
    if (
      board.tasks[1].status === 'review' ||
      board.tasks.some((t) => ['paused', 'failed', 'waiting', 'stopped'].includes(t.status))
    )
      break
    await delay(450)
  }
  assert.deepEqual(
    board.tasks.map((t) => t.status),
    ['done', 'review'],
  )
  for (const task of board.tasks) {
    const delivery = board.files.find((f) => f.id === task.output)
    assert(delivery?.text.includes(book), 'Synthetic handoff marker must appear in both deliveries')
  }
  const runs = await get('runs')
  assert.equal(runs.length, 3)
  assert(
    runs.every(
      (r) =>
        r.model === alias && r.usage.toolCalls === 0 && r.usage.modelCalls === 1 && r.status === 'SUCCEEDED',
    ),
  )
  const usage = Object.fromEntries(
    ['modelCalls', 'toolCalls', 'inputTokens', 'outputTokens'].map((k) => [
      k,
      runs.reduce((n, r) => n + r.usage[k], 0),
    ]),
  )
  console.log(
    'PASS · DeepSeek Flash, isolated planner, two actual executions, dependency delivery and final human review',
    JSON.stringify(usage),
  )
} finally {
  try {
    await ui?.close()
  } finally {
    space.close()
  }
}
