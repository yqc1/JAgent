// Optional paid check of the explicit planning API for business integrations.
import assert from 'node:assert/strict'
import { withTestProfile } from './deepseek-profile.mjs'
import { requireDeepSeek } from './deepseek-checks.mjs'
await withTestProfile('planning-live', async (ui) => {
  const { get } = ui
  const alias = await requireDeepSeek(ui)
  const catalog = await get('boards')
  assert.deepEqual(catalog.planners, [alias])
  const goal =
    '为蓝鲸书店制订客服交接方案。严格分两步，由同一角色先核对咨询记录要点，再汇总为交接清单。每步写一句话。'
  const plan = await get('plan', { goal, model: alias })
  assert.equal(plan.steps.length, 2)
  assert.deepEqual(plan.steps[1].spec.deps, [plan.steps[0].id])
  assert.deepEqual((await get('boards')).boards, catalog.boards)
  const runs = await get('runs')
  assert.equal(runs.length, 1)
  const [run] = runs
  assert(run.worker === 'planner' && run.model === alias)
  assert.equal(run.usage.modelCalls, 1)
  assert.equal(run.usage.toolCalls, 0)
  assert.equal(run.approvals.length, 0)
  assert.equal(run.status, 'SUCCEEDED')
  console.log('PASS · authenticated planning API returned a two-step dependency without starting execution')
})
