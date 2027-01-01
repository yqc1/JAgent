// Real, isolated desktop and SQLite library. The model only receives synthetic reports over loopback.
import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'

const title = '上线状态怎么写'
const purpose = '青屿客户周报'
const agreement = '合并不代表已上线。只有生产发布回执才能确认上线。'
const privateNote = '仅限内部核算的报价编号 W82D'
const first = '请帮我记下客户周报的要求，稍后我自己核对。'
const weekOne = '第一周，PR #25 已合并，只有合并记录，周报怎么写？'
const weekTwo = '第二周，PR #26 也合并了，还没有发布回执。请核对写法。'
const reuse = '再次引用'
const pending = Promise.withResolvers()
const release = Promise.withResolvers()
const answers = [
  '可以在这条消息旁选择存入知识库，编辑正文并核对。',
  '第 25 项已合并，待核实上线。[1]',
  '第 26 项同样只能写成已合并，待核实上线。[1]',
  '好的，接着聊。',
]

function knowledge(ui, operation, input = {}) {
  return ui.page.evaluate(
    async ({ operation, input }) => {
      const { namespace } = await window.jagent.call('runtime')
      return window.jagent.call('knowledge', { namespace, operation, input })
    },
    { operation, input },
  )
}
async function prepare(ui) {
  await ui.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
  )
  await ui.resize(1240, 800)
  await ui.page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
}
const chat = (ui) => ui.field('会话输入')
const result = (ui, text) => ui.page.locator('.agent-chat .result-copy').filter({ hasText: text })
async function publish(ui) {
  const { click, page, field, button } = ui
  await chat(ui).fill(first)
  await click('运行')
  await result(ui, '编辑正文').waitFor()
  await page.locator('.kb-user-row .user-bubble').hover()
  await click('将消息存入知识库')
  await field('知识库名称').fill('项目周报')
  await click('创建知识库')
  await field('来源地址或标题').fill('交付口径')
  await field('收录内容').fill(agreement)
  await page.getByRole('checkbox', { name: '收录后起草工作约定' }).check()
  await click('预览收录')
  await page.locator('.kb-files button').first().waitFor()
  await click('确认收录')
  await field('词条标题').fill(title)
  await field('工作用途').fill(purpose)
  assert.equal(await field('Wiki 正文').inputValue(), agreement)
  await field('人工备注').fill(privateNote)
  await click('保存并核对')
  await click('确认发布 v1')
  await button('版本历史').waitFor()
  const library = (await knowledge(ui, 'list')).libraries[0].id
  const published = await knowledge(ui, 'overview', { library })
  assert.equal(published.pages.length, 1)
  assert.equal(published.pages[0].version, 1)
  assert.equal(published.grants.length, 0)
  await click('仅本轮引用')
  await page.getByRole('checkbox', { name: /允许主 Agent 提议 Wiki 草稿/ }).check()
  await click('带回会话')
  await page.locator('.kb-attached').waitFor()
  await chat(ui).fill(weekOne)
  await click('运行')
  await button('查看原文 1').waitFor()
  return published
}
await personalWindow(
  async (initial) => {
    let ui = initial
    const { calls } = initial
    try {
      await prepare(ui)
      const snapshot = await publish(ui)
      const library = snapshot.library.id
      assert.equal(calls.length, 2)
      assert(JSON.stringify(calls[1]).includes(agreement))
      assert(calls[1].tools.some((t) => t.function.name === 'knowledge_propose'))
      assert(!JSON.stringify(calls[1]).includes(privateNote))
      await chat(ui).fill(weekTwo)
      await ui.snap('weekly-answer')
      const refs = ui.page.locator('.kb-references')
      assert.match(await refs.innerText(), /Wiki v1/)
      console.log(
        'Week one published with human confirmation. Reference actions:',
        await refs.getByRole('button').allTextContents(),
      )
      assert.equal(
        await ui.button(reuse).count(),
        1,
        'the approved Wiki should be reachable directly from the answer',
      )
      ui = await initial.reopen()
      await prepare(ui)
      const { page, button, field, click, snap } = ui
      const original = snapshot.pages[0]
      const modal = page.getByRole('dialog')
      const attached = page.locator('.kb-attached')
      const action = button(reuse).first()
      const read = (operation, input = {}) => knowledge(ui, operation, { library, ...input })
      const overview = () => read('overview')
      const change = async (operation, input) =>
        read(operation, { ...input, revision: (await overview()).library.revision })
      await page.locator('aside .thread').filter({ hasText: '请帮我记下客户周报' }).first().click()
      await action.waitFor()
      await chat(ui).fill(weekTwo)
      await field('会话模型').selectOption({ index: 1 })
      await action.click()
      await modal.getByText(title, { exact: true }).waitFor()
      const approved = await modal.innerText()
      for (const text of [agreement, title, purpose, 'v1', 'deepseek-v4-pro', '主 Agent'])
        assert(approved.includes(text), text)
      for (const text of [privateNote, weekOne, weekTwo]) assert(!approved.includes(text), text)
      await snap('weekly-preview')
      await page.keyboard.press('Escape')
      await modal.waitFor({ state: 'hidden' })
      assert.equal(await attached.count(), 0)
      assert.equal(await chat(ui).inputValue(), weekTwo)
      assert.equal(calls.length, 2)
      await ui.resize(860, 600)
      await page.locator('.ja').evaluate((el) => (el.dataset.mode = 'dark'))
      await action.focus()
      await page.keyboard.press('Enter')
      await modal.getByText(title, { exact: true }).waitFor()
      await snap('weekly-dark')
      await click('带回会话')
      await attached.waitFor()
      assert((await attached.innerText()).includes('v1'))
      assert.equal(await chat(ui).inputValue(), weekTwo)
      await page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '会话输入')
      await snap('weekly-draft')
      assert(
        await action.evaluate((el) => {
          const row = el.closest('.kb-references').getBoundingClientRect()
          const reader = el.closest('.chat-reader').getBoundingClientRect()
          return row.top >= reader.top - 1 && row.bottom <= reader.bottom + 1
        }),
        'the cited reply should remain visible above the expanded draft',
      )
      await action.click()
      await page.getByText('请先移除当前引用，草稿会保留。').waitFor()
      assert.equal(await modal.count(), 0)
      assert.equal(await attached.count(), 1)
      await click('移除本轮引用')
      assert.equal(await chat(ui).inputValue(), weekTwo)
      assert.equal(calls.length, 2)
      console.log(
        'PASS · old answer after restart, chosen model, review, Escape, keyboard confirmation, no replacement, and removal all preserve the draft. No model request.',
      )
      await action.click()
      await click('带回会话')
      await attached.waitFor()
      assert.equal((await overview()).library.revision, snapshot.library.revision)
      await click('运行')
      await result(ui, '第 26 项').waitFor()
      await button(reuse).nth(1).waitFor()
      assert.equal(await attached.count(), 0)
      assert.equal(calls.length, 3)
      assert.equal(calls[2].model, 'deepseek-v4-pro')
      const received = JSON.stringify(calls[2])
      for (const text of [agreement, purpose, weekTwo]) assert(received.includes(text), text)
      assert.deepEqual(calls[2].tools.map((t) => t.function.name).sort(), [
        'knowledge_read',
        'knowledge_search',
      ])
      for (const text of [privateNote, weekOne, first, '第 25 项']) assert(!received.includes(text), text)
      await chat(ui).fill('这次只聊普通话题。')
      await click('运行')
      await result(ui, '接着聊').waitFor()
      assert.equal(calls.length, 4)
      for (const text of [agreement, purpose, weekOne, weekTwo, '第 25 项', '第 26 项'])
        assert(!JSON.stringify(calls[3]).includes(text), text)
      console.log(
        'PASS · the actual provider receives only the approved context with the new question. It receives no prior answer, private note, draft permission or one-turn knowledge on the next ordinary request.',
      )
      const stopped = '第三周的问题，核对一下发布口径。'
      await chat(ui).fill(stopped)
      await action.click()
      await click('带回会话')
      await attached.waitFor()
      await click('运行')
      const timer = setTimeout(() => pending.reject(Error('weekly request did not start')), 15000)
      try {
        await pending.promise
        await click('停止本轮任务')
        await click('重新编辑问题')
        await page.getByText('仅恢复了问题。需要上轮资料时，请重新选择引用。').waitFor()
        await snap('weekly-recovered')
        assert.equal(await chat(ui).inputValue(), stopped)
        assert.equal(await attached.count(), 0)
        assert.equal(calls.length, 5)
        await action.click()
        await modal.getByText(title, { exact: true }).waitFor()
        await snap('weekly-stopped')
        assert(
          await modal.getByText(title, { exact: true }).isVisible(),
          'stopped work must allow a fresh scope check',
        )
        await click('带回会话')
        await attached.waitFor()
        assert.equal(await page.getByText(/仅恢复了问题/).count(), 0)
        assert.equal(await chat(ui).inputValue(), stopped)
        assert.equal(calls.length, 5)
      } finally {
        clearTimeout(timer)
        release.resolve('已停止的回答')
      }
      await click('运行')
      await result(ui, '第三周仍需核对').waitFor()
      await button(reuse).nth(2).waitFor()
      assert.equal(calls.length, 6)
      assert(JSON.stringify(calls[5]).includes(agreement))
      console.log(
        'PASS · stopped turns restore the question and require a fresh review. Explicit resubmission receives the correct Wiki scope once.',
      )
      const next = '第四周的提问，先保留。'
      await chat(ui).fill(next)
      await action.click()
      await modal.getByText(title, { exact: true }).waitFor()
      const edit = await change('draft', {
        page: original.page,
        content: { ...original.content, links: [], caseRevision: '', title: '上线口径修订' },
      })
      await click('带回会话')
      await modal.getByText(/知识库刚刚发生变化/).waitFor()
      assert.equal(await attached.count(), 0)
      await click('带回会话')
      await attached.waitFor()
      const replacement = await change('draft', {
        replace: edit.id,
        content: { ...original.content, links: [], caseRevision: '', title: '上线口径第二版' },
      })
      await click('运行')
      await page.getByText(/知识库已变化/).waitFor()
      assert.equal(await chat(ui).inputValue(), next)
      assert.equal(calls.length, 6)
      await snap('weekly-blocked-send')
      await click('移除本轮引用')
      await action.click()
      await modal.getByText(title, { exact: true }).waitFor()
      const newer = await change('publish', { draft: replacement.id })
      assert.equal(newer.version, 2)
      await click('带回会话')
      await modal.waitFor({ state: 'hidden' })
      await page.getByText('依据已更新 · 保留原答复').first().waitFor()
      await snap('weekly-changed')
      assert.equal(await attached.count(), 0)
      assert.equal(await chat(ui).inputValue(), next)
      assert.equal(calls.length, 6)
      await change('source', { action: 'revoke', source: snapshot.sources[0].id, confirm: true })
      await action.click()
      await page.getByText('部分依据已失效或不可用').first().waitFor()
      await snap('weekly-revoked')
      if (await button(reuse).count()) {
        await action.click()
        await page.getByText('部分依据已失效或不可用').nth(1).waitFor()
      }
      assert.equal(await button(reuse).count(), 0)
      assert.equal(await attached.count(), 0)
      assert.equal(await chat(ui).inputValue(), next)
      assert.equal(calls.length, 6)
      assert.deepEqual((await overview()).grants, [])
      console.log(
        'PASS · a changed library revision requires review. A superseded or revoked version cannot be attached. No employee grant, model request or change to the draft.',
      )
    } catch (e) {
      await ui.snap('weekly-failed').catch(() => {})
      throw e
    }
  },
  (_request, calls) => {
    if (calls.length === 5) {
      pending.resolve()
      return release.promise
    }
    if (calls.length === 6) return '第三周仍需核对。[1]'
    return answers[calls.length - 1]
  },
)
