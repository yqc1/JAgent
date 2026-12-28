// Two safe roles, a case conflict and one unsafe legacy role. No migration may send a model request.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { personalWindow } from './personal-window.mjs'

await personalWindow(async (initial) => {
  const { namespace } = await initial.page.evaluate(() => window.jagent.call('runtime'))
  const weekly = {
    id: randomUUID(),
    name: '周报助理',
    duty: '项目进度 👨‍💻',
    triggers: ['Git 日报', 'git 日报', '周报'],
    rules: '标出编号',
    active: true,
  }
  const cost = {
    ...weekly,
    id: randomUUID(),
    name: '费用助理',
    triggers: ['git 日报', '费用'],
    active: false,
  }
  const invalid = {
    ...weekly,
    id: randomUUID(),
    name: '无效记录',
    rules: 'https://example.invalid/?sig=FAKE',
  }
  const storage = 'text-employees:' + namespace
  const raw = JSON.stringify([weekly, cost, invalid])
  await initial.page.evaluate(([key, value]) => localStorage.setItem(key, value), [storage, raw])
  const get = (page) =>
    page.evaluate((ns) => window.jagent.call('employeeDirectory', { namespace: ns }), namespace)
  const { page, click, button, reopen } = await initial.reopen()
  await click('我的员工')
  await button('仅导入通过检查的 2 位员工').waitFor()
  assert.equal((await get(page)).revision, 0)
  assert(!(await page.locator('body').innerText()).includes('sig=FAKE'))
  await click('仅导入通过检查的 2 位员工')
  await page.locator('.text-employee').filter({ hasText: weekly.name }).waitFor()
  assert.equal(await page.locator('.text-employee').count(), 2)
  const snapshot = await get(page)
  assert.deepEqual(snapshot, {
    revision: 1,
    entries: [
      ...[weekly, cost].map(({ triggers, ...person }) => ({ ...person, automatic: triggers.length > 0 })),
    ],
  })
  assert.equal(await page.evaluate((key) => localStorage.getItem(key), storage), raw)
  const stale = await page.evaluate(
    async (input) => {
      try {
        await window.jagent.call('saveEmployees', input)
        return false
      } catch {
        return true
      }
    },
    { namespace, snapshot: { revision: 0, entries: [] } },
  )
  assert(stale)
  for (const person of [weekly, cost]) {
    const card = page.locator('.text-employee').filter({ hasText: person.name })
    await card.locator('summary').click()
    await click('移除员工')
    await click('确认移除')
    await card.waitFor({ state: 'detached' })
  }
  const after = await reopen()
  await after.click('我的员工')
  assert.equal(await after.page.locator('.text-employee').count(), 0)
  assert.deepEqual(await get(after.page), { revision: 3, entries: [] })
  assert.equal(after.calls.length, 0)
  console.log(
    'PASS · reviewed legacy migration isolates unsafe data, preserves original and disabled roles, rejects stale updates and never resurrects deleted employees',
  )
})
