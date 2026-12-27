// Optional paid check. No user documents, business record, team writes, tool grants or task execution.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { modelWindow } from './model-window.mjs'
import { requireDeepSeek } from './deepseek-checks.mjs'

const profile = process.env.JAGENT_DS_PROFILE
if (!profile || !existsSync(join(profile, 'models.json')) || process.env.JAGENT_ALLOW_DEEPSEEK_TEST !== '1')
  throw Error('Opt in with a dedicated DeepSeek profile')
process.env.JAGENT_TEST_SILENT = '1'
const ui = await modelWindow(profile, 'planning-live', true)
try {
  const { app, page, dialog, click, field, get } = ui
  assert(
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().every((w) => !w.isVisible())),
  )
  const alias = await requireDeepSeek(ui)
  const catalog = await get('boards')
  assert.ok(catalog.library.roles.every((r) => r.models.length === 1 && r.models[0] === alias))
  assert.deepEqual(catalog.planners, [alias])
  const snapshot = async () => (await get('boards')).boards.map((b) => [b.id, b.version, b.tasks])
  const before = await snapshot()
  const runs = new Set((await get('runs')).map((r) => r.id))
  await click('新建工作区任务')
  await click('手动分工', dialog)
  assert.equal(await field('规划方式').inputValue(), '')
  await field('协作目标').fill(
    '为虚构的蓝鲸书店制订客服交接方案。严格分两步，先核对咨询记录要点，再汇总为交接清单。每步写一句话。',
  )
  await field('规划方式').selectOption(alias)
  assert.equal(await requireDeepSeek(ui), alias)
  await click('生成分工', dialog)
  const draft = dialog.getByRole('button', { name: '创建并执行', exact: true })
  await draft.or(dialog.getByRole('alert')).first().waitFor({ timeout: 55000 })
  const additions = (await get('runs')).filter((r) => !runs.has(r.id))
  assert.equal(additions.length, 1)
  const run = additions[0]
  assert(run.worker === 'planner' && run.model === alias)
  assert.equal(run.usage.modelCalls, 1)
  assert.equal(run.usage.toolCalls, 0)
  assert.equal(run.approvals.length, 0)
  assert.equal(run.status, 'SUCCEEDED')
  assert(await draft.isVisible(), 'Planner did not produce a usable preview')
  const rows = dialog.locator('.team-plan-row')
  const count = await rows.count()
  assert.equal(count, 2)
  assert.match(await rows.last().innerText(), /等待 T-/)
  assert.match(await rows.last().innerText(), /人工复核/)
  assert.deepEqual(await snapshot(), before)
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  console.log(
    'PASS · DeepSeek Flash, validated planning preview, no dispatched tasks, unchanged boards',
    JSON.stringify({ steps: count, ...run.usage }),
  )
} finally {
  await ui.close()
}
