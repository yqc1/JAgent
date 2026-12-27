import assert from 'node:assert/strict'
import { runHost } from './host.mjs'

async function open(page) {
  await page.locator('[data-id="BX-1043"]').click()
  await page.locator('.jg-widget-launcher').click()
  await page.locator('.jg-widget-window').getByRole('button', { name: '组队复核', exact: true }).click()
  return page.locator('.jg-team-review')
}

async function visibleAction(button) {
  await button.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true)))),
  )
  const pixels = await button.evaluate((el) => {
    const r = el.getBoundingClientRect()
    let top = Math.max(0, r.top),
      bottom = Math.min(innerHeight, r.bottom)
    for (let p = el.parentElement; p; p = p.parentElement) {
      if (/auto|hidden|scroll|clip/.test(getComputedStyle(p).overflowY)) {
        const rc = p.getBoundingClientRect()
        top = Math.max(top, rc.top)
        bottom = Math.min(bottom, rc.bottom)
      }
    }
    return [r.height, Math.max(0, bottom - top), innerWidth, innerHeight, r.y, r.bottom]
  })
  assert(pixels[1] >= pixels[0] - 1, 'Clipped action ' + pixels.join('/'))
}

await runHost(async ({ page, context, demo, button, click, requests, fit }) => {
  const api = demo.origin + '/api/jagent'
  const directory = async () => (await (await fetch(api + '/boards')).json()).boards
  const other = await context.newPage()
  other.setDefaultTimeout(12000)
  await other.goto(demo.origin)
  let panel = await open(page)
  const second = await open(other)
  await Promise.all([button('开始协作', panel).waitFor(), button('开始协作', second).waitFor()])
  await click('开始协作', panel)
  await button('答复并继续', panel).waitFor()
  await click('开始协作', second)
  await button('答复并继续', second).waitFor()
  const boards = await directory()
  assert.equal(boards.length, 1)
  assert.equal(boards[0].binding.recordId, 'BX-1043')
  assert.equal(requests.filter((r) => r.data?.type === 'assignTeam').length, 1)
  for (const [width, height] of [
    [1366, 768],
    [1280, 720],
    [390, 844],
    [360, 740],
    [320, 620],
  ]) {
    await page.setViewportSize({ width, height })
    await fit()
    await visibleAction(button('答复并继续', panel))
  }
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.reload()
  panel = await open(page)
  await button('答复并继续', panel).waitFor()
  const boardId = boards[0].id
  const get = async () => (await (await fetch(api + '/boards/' + boardId)).json()).board
  const before = await get()
  const question = before.tasks.at(-1).pendingQuestion
  assert.equal(before.tasks.at(-1).run, null)
  assert.ok(question.expiresAt > Date.now())
  // A host can pause this step. Retry from the widget, without opening an unrelated editor.
  const r = await fetch(api + '/boards/' + boardId + '/commands', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: demo.origin },
    body: JSON.stringify({
      expectedVersion: before.version,
      commandId: 'pause-check',
      type: 'pause',
      input: { task: 'T-03' },
    }),
  })
  assert.equal(r.status, 200)
  await click('继续核对', panel)
  await button('答复并继续', panel).waitFor()
  const next = await get()
  assert.notEqual(next.tasks.at(-1).pendingQuestion.id, question.id)
  assert.equal(next.tasks[0].output, before.tasks[0].output)
  assert.equal(next.tasks[1].output, before.tasks[1].output)
  await panel.getByRole('button', { name: /青岚交付/ }).click()
  await click('答复并继续', panel)
  await button('退回一项', second).waitFor()
  await click('退回一项', panel)
  await click('只重做 2 项', panel)
  await second
    .getByText(/已更新 · v2/)
    .first()
    .waitFor()
  await page.reload()
  panel = await open(page)
  await button('采纳并填入草稿', panel).waitFor()
  await panel
    .getByText(/已更新 · v2/)
    .first()
    .waitFor()
  assert.equal((await directory()).length, 1)
  assert.equal(requests.filter((r) => r.data?.type === 'assignTeam').length, 1)
  await visibleAction(button('采纳并填入草稿', panel))
  await other.close()
  console.log(
    'PASS · one board across two tabs, refresh while waiting and after rework, live question, inline retry, visible actions',
  )
})
