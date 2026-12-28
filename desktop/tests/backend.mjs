// Real managed host with an isolated test model. A user starts with only the main Agent.
import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'
await personalWindow(async ({ page, click, button, field, resize, snap, calls }) => {
  const get = (key, data) => page.evaluate(([key, data]) => window.jagent.call(key, data), [key, data])
  const health = await get('health')
  assert.notEqual(health.backend.mode, 'demo')
  assert.equal((await get('runtime')).personal, true)
  const { boards, library } = await get('boards')
  assert.equal(boards.length, 1)
  assert.deepEqual(
    library.roles.map((r) => r.id),
    ['assistant'],
  )
  const snapshot = async (id) => (await get('board', { id })).board
  const first = await snapshot(boards[0].id)
  assert.equal(first.tasks.length, 0)
  assert.equal(first.files.length, 0)
  assert.equal((await get('sessions')).length, 0)
  assert.deepEqual(
    await page.evaluate(() => [typeof window.process, typeof window.require, typeof window.jagent.token]),
    ['undefined', 'undefined', 'undefined'],
  )
  const dialog = page.getByRole('dialog')
  await click('偏好设置')
  await dialog.getByText('Java 已连接', { exact: true }).waitFor()
  assert((await dialog.innerText()).includes('127.0.0.1:' + health.port))
  await click('重新检测')
  await dialog.getByText('Java 已连接', { exact: true }).waitFor()
  await snap('connection')
  await click('完成', dialog)
  await click('新建工作区任务', page.locator('aside.rail'))
  await field('任务名称').fill('合作提案')
  assert.equal(await button('补货示例').count(), 0)
  await click('创建协作任务', dialog)
  await page.locator('.mast').getByText('合作提案', { exact: true }).waitFor()
  const added = (await get('boards')).boards.find((b) => b.title === '合作提案')
  assert(added && added.id !== first.id)
  const created = await snapshot(added.id)
  assert.equal(created.tasks.length, 0)
  assert.equal(created.files.length, 0)
  assert.equal((await snapshot(first.id)).version, first.version)
  await resize(1024, 735)
  assert.doesNotMatch(await page.locator('body').innerText(), /演练|练习|示例|模拟提交|客户咨询|补货计划/)
  assert.equal(calls.length, 0)
  console.log(
    'PASS · live Java connection, new profile contains one main Agent and no example boards, tasks, model calls or staff',
  )
})
