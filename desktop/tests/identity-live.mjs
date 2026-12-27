// Explicit opt-in check for a machine with an authenticated GitHub CLI. No credentials enter the renderer.
import assert from 'node:assert/strict'
import { launch, errors } from './board-window.mjs'
await launch(async (p) => {
  const button = (name) => p.getByRole('button', { name, exact: true })
  const initial = await p.evaluate(() => window.jagent.identity('current'))
  assert.ok(initial.cli && !initial.account)
  await button('偏好设置').click()
  await button('连接 GitHub CLI 账号').click()
  await button('断开连接').waitFor({ timeout: 35000 })
  const current = await p.evaluate(() => window.jagent.identity('current'))
  assert.deepEqual(Object.keys(current.account).sort(), ['id', 'login', 'via'])
  assert.equal(current.account.via, 'cli')
  assert.ok(
    await p
      .locator('.account-box')
      .getByText('@' + current.account.login, { exact: true })
      .isVisible(),
  )
  await button('断开连接').click()
  await button('连接 GitHub CLI 账号').waitFor()
  assert.deepEqual(await p.evaluate(() => window.jagent.identity('current')), initial)
  console.log(
    'PASS · signed-in GitHub CLI, current account visible only in this session and clean disconnect',
  )
})
assert.deepEqual(errors, [])
