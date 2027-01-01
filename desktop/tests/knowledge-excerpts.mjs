// Real desktop, Java knowledge store and local loopback model, with a fresh profile.
import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'

const wanted = '只有发布回执才能算已上线。'
const markdown = '背景资料不收录。\n\n只有**发布回执**才能算已上线。\n\n附录内容不收录。'
const correction = '客户周报须以验收记录为准。'
const question = '仅供本次核对。\n' + correction + '\n请梳理周报。'
const draft = '下一步核对客户验收单。'
const answerSave = '将回答保存为知识笔记'
const userSave = '将消息存入知识库'

function knowledge(page, operation, input = {}) {
  return page.evaluate(
    async ({ operation, input }) => {
      const { namespace } = await window.jagent.call('runtime')
      return window.jagent.call('knowledge', { namespace, operation, input })
    },
    { operation, input },
  )
}
async function select(node, portion) {
  return node.evaluate((el, portion) => {
    const sel = window.getSelection()
    sel.removeAllRanges()
    const range = document.createRange()
    if (portion) {
      const start = el.firstChild.data.indexOf(portion)
      if (start < 0) throw Error('missing selection')
      range.setStart(el.firstChild, start)
      range.setEnd(el.firstChild, start + portion.length)
    } else range.selectNodeContents(el)
    sel.addRange(range)
    return sel.toString()
  }, portion)
}

async function configure(ui) {
  await ui.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
  )
  await ui.resize(1240, 800)
  await ui.page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
}

await personalWindow(
  async (first) => {
    let ui = first
    try {
      await configure(ui)
      const { page, field, click, button, calls, snap } = ui
      const chat = field('会话输入')
      const body = page.locator('.agent-chat .result-copy')
      const paragraph = body.locator('p').nth(1)
      const user = page.locator('.kb-user-row .user-bubble')
      const editor = field('收录内容')
      const optIn = page.getByRole('checkbox', { name: '收录后起草工作约定' })
      const list = async () => (await knowledge(page, 'list')).libraries
      const clear = () => page.evaluate(() => window.getSelection().removeAllRanges())
      await chat.fill(question)
      await click('运行')
      await paragraph.waitFor()
      await chat.fill(draft)
      assert.equal(calls.length, 1)
      assert.equal((await list()).length, 0)
      await page.evaluate(() => {
        const range = document.createRange()
        range.setStart(document.querySelector('.kb-user-row .user-bubble').firstChild, 1)
        range.setEnd(document.querySelector('.agent-chat .result-copy p').firstChild, 2)
        const sel = window.getSelection()
        sel.removeAllRanges()
        sel.addRange(range)
      })
      await click(answerSave)
      await page.getByText('请只选中这条消息的正文，或取消选择后收录整条。').waitFor()
      assert.equal(await chat.inputValue(), draft)
      assert.equal(await page.locator('.kb-root').count(), 0)
      await clear()

      assert.equal(await select(paragraph), wanted)
      await click(answerSave)
      await page.getByText(/已保留选中的文字/).waitFor()
      assert.equal(await page.getByText(/请只选中这条消息的正文/).count(), 0)
      await click('返回会话')
      await paragraph.waitFor()
      assert.equal(await chat.inputValue(), draft)
      assert.equal((await list()).length, 0)
      await paragraph.scrollIntoViewIfNeeded()
      const bounds = await paragraph.evaluate((el) => {
        const range = document.createRange()
        range.selectNodeContents(el)
        const { left, right, top, height } = range.getBoundingClientRect()
        return { left: left + 1, right: right - 1, y: top + height / 2 }
      })
      await page.mouse.move(bounds.left, bounds.y)
      await page.mouse.down()
      await page.mouse.move(bounds.right, bounds.y, { steps: 10 })
      await page.mouse.up()
      assert.equal(await page.evaluate(() => window.getSelection().toString()), wanted)
      await snap('knowledge-selection')
      await click(answerSave)
      await field('知识库名称').fill('周报核对')
      await snap('knowledge-first')
      await click('创建知识库')
      await editor.waitFor()
      assert.equal(await editor.inputValue(), wanted)
      assert.equal(await optIn.count(), 0)
      await page.getByText(/已填入选中的文字/).waitFor()
      const library = (await list())[0].id
      const read = (operation, input = {}) => knowledge(page, operation, { library, ...input })
      assert.equal((await read('overview')).sources.length, 0)
      await field('来源地址或标题').fill('上线判断笔记')
      await snap('knowledge-excerpt')
      await click('预览收录')
      await page.locator('.kb-files button').first().waitFor()
      assert.equal((await read('overview')).sources.length, 0)
      await editor.fill('重新选取正文')
      assert(await button('确认收录').isDisabled())
      await editor.fill(wanted)
      await click('预览收录')
      await page.locator('.kb-files button').first().waitFor()
      await click('确认收录')
      await field('检索原文').waitFor()
      const saved = await read('overview')
      assert.equal(saved.sources.length, 1)
      const note = saved.sources[0]
      assert.equal(note.kind, 'note')
      assert.deepEqual(
        (await read('search', { source: note.id })).map((h) => h.body),
        [wanted],
      )
      assert.equal(saved.drafts.length, 0)
      assert.equal(saved.grants.length, 0)
      assert.equal(calls.length, 1)
      console.log(
        'PASS · a cross-message range is rejected and cancellation keeps the draft. Only the selected rendered text is indexed, after confirmation.',
      )

      const backToChat = async () => {
        await page.locator('aside .thread').filter({ hasText: '仅供本次核对' }).first().click()
        await paragraph.waitFor()
        assert.equal(await chat.inputValue(), draft)
      }
      await backToChat()
      await clear()
      await click(answerSave)
      await editor.waitFor()
      assert.equal(await editor.inputValue(), markdown)
      await page.getByText(/已填入整条内容/).waitFor()
      await click('预览收录')
      await page.locator('.kb-files button').first().waitFor()
      await click('取消收录')
      await paragraph.waitFor()
      assert.equal(await chat.inputValue(), draft)
      assert.equal((await read('overview')).sources.length, 1)
      await click('查看原文')
      const raw = page.locator('.agent-chat pre.result-copy')
      const source = '**发布回执**'
      assert.equal(await select(raw, source), source)
      for (
        let i = 0;
        i < 12 && !(await button(answerSave).evaluate((el) => el === document.activeElement));
        i++
      ) {
        await page.keyboard.press('Tab')
      }
      assert(await button(answerSave).evaluate((el) => el === document.activeElement))
      assert.equal(await page.evaluate(() => window.getSelection().toString()), source)
      await page.keyboard.press('Enter')
      await editor.waitFor()
      assert.equal(await editor.inputValue(), source)
      await click('取消收录')
      await paragraph.waitFor()
      console.log(
        'PASS · the whole-message path keeps original Markdown. Keyboard activation in source view preserves the raw range. Cancelling a preview writes nothing.',
      )

      await user.hover()
      assert.equal(await select(user, correction), correction)
      await click(userSave)
      await editor.waitFor()
      assert.equal(await editor.inputValue(), correction)
      assert(!(await optIn.isChecked()))
      await field('来源地址或标题').fill('客户周报要求')
      await optIn.check()
      await click('预览收录')
      await page.locator('.kb-files button').first().waitFor()
      await click('确认收录')
      await field('Wiki 正文').waitFor()
      assert.equal(await field('Wiki 正文').inputValue(), correction)
      assert(await button('保存并核对').isDisabled())
      await snap('knowledge-agreement')
      assert.equal(calls.length, 1)
      const final = await read('overview')
      assert.equal(final.sources.length, 2)
      assert.equal(final.pages.length, 0)
      assert.equal(final.grants.length, 0)
      assert.equal(final.drafts.length, 0)
      const sourceMessage = final.sources.find((s) => s.kind === 'message')
      assert(sourceMessage)
      // Redact an excerpt before switching destinations. A new library must
      // never re-create the form from unedited conversation text.
      await backToChat()
      await clear()
      await user.hover()
      await click(userSave)
      await editor.waitFor()
      assert.equal(await editor.inputValue(), question)
      const title = field('来源地址或标题')
      await title.fill('客户周报要求')
      await editor.fill(correction)
      await optIn.check()
      await click('核对更新')
      await page.locator('.kb-preview h2').getByText('已是最新版本').waitFor()
      await snap('knowledge-existing')
      await click('新建知识库')
      await field('知识库名称').fill('临时资料')
      await click('创建知识库')
      await page.getByRole('dialog').waitFor({ state: 'hidden' })
      await editor.waitFor()
      const chosen = field('当前知识库')
      const other = await chosen.inputValue()
      assert.notEqual(other, library)
      await snap('knowledge-new-destination')
      assert.equal(await editor.inputValue(), correction)
      assert.equal(await title.inputValue(), '客户周报要求')
      assert(await optIn.isChecked())
      assert(await button('确认收录').isDisabled())
      await click('预览收录')
      await page.locator('.kb-files button').first().waitFor()
      await chosen.selectOption(library)
      await page.waitForFunction(
        (id) => document.querySelector('[aria-label="当前知识库"]')?.value === id,
        library,
      )
      await editor.waitFor()
      await snap('knowledge-switched')
      assert.equal(await editor.inputValue(), correction)
      assert.equal(await title.inputValue(), '客户周报要求')
      assert(await optIn.isChecked())
      assert(await button('确认更新').isDisabled())
      assert.equal(await button('起草工作约定').count(), 0)
      assert.equal((await knowledge(page, 'overview', { library: other })).sources.length, 0)
      await click('核对更新')
      await button('起草工作约定').waitFor()
      await click('起草工作约定')
      await field('Wiki 正文').waitFor()
      assert.equal(await field('Wiki 正文').inputValue(), correction)
      const unchanged = await read('overview')
      assert.equal(unchanged.library.revision, final.library.revision)
      assert.equal(unchanged.sources.length, 2)
      assert.equal(unchanged.drafts.length, 0)
      assert.equal(unchanged.grants.length, 0)
      assert.equal(calls.length, 1)
      console.log(
        'PASS · edited text, title and choice survive creation and switching. New destination requires a fresh preview. Existing content opens the agreement without another write.',
      )
      ui = await first.reopen()
      for (const [source, expected] of [
        [sourceMessage, correction],
        [note, wanted],
      ]) {
        const hits = await knowledge(ui.page, 'search', { library, source: source.id })
        assert.deepEqual(
          hits.map((h) => h.body),
          [expected],
        )
      }
      assert.equal(calls.length, 1)
      console.log(
        'PASS · only the selected user correction reaches the optional agreement editor. Reopening verifies both stored excerpts. No implicit publication, employee grant or extra model calls.',
      )
    } catch (e) {
      await ui.snap('knowledge-failed').catch(() => {})
      throw e
    }
  },
  () => markdown,
)
