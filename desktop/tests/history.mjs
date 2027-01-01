import assert from 'node:assert/strict'
import { personalWindow } from './personal-window.mjs'

const rule = '只有发布回执才能算已上线。'
const prompts = [rule + '\n请梳理周报材料。', '先列出已经合并的变更。', '这些变更都可以写成已上线吗？']
// Force both kinds of reduction with the actual Java policy and its normal budget.
const answers = [
  '材料开始。' + '代码合并，等待发版。'.repeat(6800) + '材料结束。',
  '本周合并 7 项。',
  '目前只有合并记录。请补充本周的验收标准。',
  '将逐项核对发布回执。',
]
const draft = '@交付复核员，请再核对一遍。'
const augmented = draft + '\n\n补充此前的要求\n' + rule
const started = Promise.withResolvers()
const release = Promise.withResolvers()
function answer(body, calls) {
  const last = body.messages.at(-1)
  const data = last.content.startsWith('{') ? JSON.parse(last.content) : undefined
  const index = calls.length - 1
  const request = data?.request ?? last.content
  if (index === 4 && request === '重新核查项目验收') {
    started.resolve()
    return release.promise
  }
  if (index < 3) assert.equal(request, prompts[index])
  else {
    assert.equal(request, augmented)
    assert.equal(data.context.employees.length, 1)
  }
  assert(index < answers.length)
  return answers[index]
}

async function prepare(ui) {
  await ui.app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false),
  )
  await ui.resize(1240, 800)
  await ui.page.locator('.ja').evaluate((el) => (el.dataset.mode = 'light'))
}
const notices = (ui) => ui.page.getByRole('button', { name: /本轮上下文/ })
await personalWindow(async (first) => {
  let ui = first
  const { calls } = ui
  try {
    await prepare(ui)
    await ui.click('创建第一位员工')
    await ui.click('创建员工')
    await ui.field('员工名称').fill('交付复核员')
    await ui.field('日常职责').fill('核对交付内容和依据')
    await ui.click('确认创建员工')
    await ui.page.getByRole('dialog').waitFor({ state: 'hidden' })
    await ui.click('新会话')
    for (const [i, text] of prompts.entries()) {
      await ui.field('会话输入').fill(text)
      await ui.click('运行')
      const marker = i === 0 ? '材料结束。' : answers[i]
      await ui.page
        .locator('.agent-chat .result-copy')
        .filter({ hasText: marker })
        .waitFor({ state: 'attached' })
      assert.equal(calls.length, i + 1)
      assert.equal(await notices(ui).count(), i)
    }
    assert(calls[1].messages.some((m) => m.content === prompts[0]))
    const excerpt = calls[1].messages.find((m) => m.content?.includes('[middle omitted]'))
    assert(excerpt?.content.startsWith('材料开始。') && excerpt.content.endsWith('材料结束。'))
    assert(!calls[2].messages.some((m) => m.content?.includes(rule)))
    assert(calls[2].messages.some((m) => m.content === prompts[1]))
    assert(!JSON.stringify(calls).includes('historyReduction'))
    const saved = await ui.page.evaluate(async () => {
      const [r] = await window.jagent.call('runs')
      return window.jagent.call('session', { id: r.session })
    })
    assert.equal(saved.messages[1].text, answers[0])
    assert.equal(saved.receipts[0].historyReduction, undefined)
    assert.equal(saved.receipts[1].historyReduction.lastAnswerExcerpt, true)
    const cut = saved.receipts[1].historyReduction.answerCut
    assert.equal(cut.originalChars, answers[0].length)
    const restored = answers[0].slice(0, cut.prefixEnd) + cut.marker + answers[0].slice(cut.suffixStart)
    console.log(
      'Raw answer',
      answers[0].length,
      'reconstructed',
      restored.length,
      'provider request',
      excerpt.content.length,
    )
    assert.ok(restored === excerpt.content, 'the reconstructed answer must equal the entire provider content')
    assert.equal(saved.receipts[2].historyReduction.retainedTurns, 1)
    await notices(ui).first().click()
    await ui.page.getByText(/回答只带入开头和结尾/).waitFor()
    assert.equal(await ui.button('补到草稿').count(), 0)
    const shown = () => ui.page.locator('.history-answer pre')
    const atStart = async () => {
      const visible = await shown()
        .locator('mark')
        .evaluate((el) => {
          const rect = el.getClientRects()[0]
          const box = el.parentElement.getBoundingClientRect()
          return (
            rect.top >= box.top - 1 &&
            rect.bottom <= box.bottom + 1 &&
            rect.top >= 0 &&
            rect.bottom <= innerHeight
          )
        })
      assert.ok(visible, 'the exact start of the marked passage should be visible')
    }
    assert.equal(await ui.button('带入的回答').getAttribute('aria-pressed'), 'true')
    assert.ok((await shown().textContent()) === excerpt.content)
    assert.equal(await shown().locator('mark').textContent(), cut.marker)
    await atStart()
    await ui.snap('context-excerpt')
    await ui.click('完整回答')
    assert.ok((await shown().textContent()) === answers[0])
    assert.ok(
      (await shown().locator('mark').textContent()) === answers[0].slice(cut.prefixEnd, cut.suffixStart),
    )
    await shown().evaluate((el) => (el.scrollTop = 0))
    await ui.click('定位省略处')
    await atStart()
    await ui.snap('context-answer-original')
    assert.equal(calls.length, 3)
    await ui.page.keyboard.press('Escape')
    await ui.page.getByRole('dialog').waitFor({ state: 'hidden' })
    assert.equal(await ui.field('会话输入').inputValue(), '')
    console.log(
      'PASS · the excerpt and omission match the actual provider requests. Full source retained, no extra calls.',
    )

    ui = await first.reopen()
    await prepare(ui)
    await ui.page.locator('aside .thread').filter({ hasText: rule }).first().click()
    await notices(ui).nth(1).waitFor()
    assert.equal(await notices(ui).count(), 2)
    await ui.resize(860, 600)
    await notices(ui).first().click()
    await shown().waitFor()
    await atStart()
    assert.ok((await shown().textContent()) === excerpt.content)
    assert.ok(
      await ui.page
        .getByRole('dialog')
        .evaluate(
          (el) =>
            el.getBoundingClientRect().height <= innerHeight + 1 && el.scrollWidth <= el.clientWidth + 1,
        ),
    )
    await ui.snap('context-answer-small')
    await ui.click('返回会话')
    await ui.resize(1240, 800)
    console.log(
      'PASS · exact answer excerpt and marked omission persist across reopen and narrow window, no new requests',
    )
    await ui.field('会话输入').fill(draft)
    await ui.snap('context-summary')
    await notices(ui).nth(1).click()
    const copy = ui.field('待补入的文字')
    await copy.waitFor()
    assert.equal(await copy.inputValue(), prompts[0])
    await copy.fill('＠已离职的员工，处理')
    assert(await ui.button('补到草稿').isDisabled())
    await copy.fill('只修改副本')
    const select = ui.field('查看历史提问')
    assert.equal(await select.locator('option').count(), 2)
    await select.selectOption('1')
    assert.equal(await ui.field('提问原文').inputValue(), prompts[1])
    assert.equal(await ui.button('补到草稿').count(), 0)
    await select.selectOption('0')
    assert.equal(await copy.inputValue(), '只修改副本')
    await ui.click('恢复原文')
    assert.equal(await copy.inputValue(), prompts[0])
    await copy.fill('取消后应丢弃本次编辑')
    await ui.click('返回会话')
    assert.equal(await ui.field('会话输入').inputValue(), draft)
    await ui.resize(860, 600)
    await ui.page.locator('.ja').evaluate((el) => (el.dataset.mode = 'dark'))
    await notices(ui).nth(1).click()
    await copy.waitFor()
    assert.equal(await copy.inputValue(), prompts[0])
    await ui.snap('context-review')
    await copy.focus()
    await copy.press('Control+Home')
    await copy.press('Shift+End')
    assert.equal(await copy.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd)), rule)
    await ui.button('将所选文字补到草稿').waitFor()
    await ui.snap('context-selection')
    await ui.click('将所选文字补到草稿')
    await ui.page.getByRole('dialog').waitFor({ state: 'hidden' })
    const field = ui.field('会话输入')
    await ui.page.waitForFunction(() => document.activeElement?.getAttribute('aria-label') === '会话输入')
    assert.equal(await field.inputValue(), augmented)
    assert.equal(calls.length, 3)
    assert.deepEqual(await ui.page.evaluate(() => window.jagent.call('runs')), [])
    await ui.snap('context-draft')
    assert(
      await notices(ui)
        .nth(1)
        .evaluate((el) => {
          const box = el.getBoundingClientRect()
          const reader = el.closest('.chat-reader').getBoundingClientRect()
          return box.top >= reader.top && box.bottom <= reader.bottom
        }),
      'an expanded draft should leave the previous context visible',
    )
    await ui.click('运行')
    await ui.page.locator('.agent-chat .result-copy').filter({ hasText: answers[3] }).waitFor()
    assert.equal(calls.length, 4)
    const reloaded = await ui.page.evaluate((id) => window.jagent.call('session', { id }), saved.id)
    assert.equal(reloaded.messages[0].text, prompts[0])
    assert.equal(reloaded.messages.at(-2).text, augmented)
    console.log(
      'PASS · reopened after restart. Keyboard selection restores only the original requirement to the same addressed draft. No model request before explicit send.',
    )
    const stopped = '重新核查项目验收'
    await field.fill(stopped)
    await ui.click('运行')
    const waited = setTimeout(() => started.reject(Error('follow-up did not start')), 15000)
    try {
      await started.promise
      await ui.click('停止本轮任务')
      await ui.click('重新编辑问题')
      assert.equal(await field.inputValue(), stopped)
      await notices(ui).nth(1).click()
      await copy.waitFor()
      await ui.snap('context-cancel')
      assert(await ui.button('补到草稿').isEnabled(), 'stopped work must not block recovery')
      await ui.click('补到草稿')
      assert.equal(await field.inputValue(), stopped + '\n\n补充此前的要求\n' + prompts[0])
      assert.equal(calls.length, 5)
      console.log(
        'PASS · the original request can be re-edited and supplemented after a cancelled turn, without rerunning anything.',
      )
    } finally {
      clearTimeout(waited)
      release.resolve('delayed response')
    }
  } catch (e) {
    await ui.snap('context-failed').catch(() => {})
    throw e
  }
}, answer)

const early = '先'.repeat(31) + '🙂' + ' 仅使用已审核数据。'
const broad = '按地区整理复核记录。'
const longText = '地区清单\n' + '资料已核对🙂，需要主管复核。'.repeat(4900) + '\n以上只作草稿。'
await personalWindow(
  async (ui) => {
    await prepare(ui)
    const { page, click, field, calls } = ui
    for (const [question, reply] of [
      [early, '收到早先要求。'],
      [broad, '以上只作草稿。'],
      ['哪些建议可以提交？', '需要复核后再提交。'],
    ]) {
      await field('会话输入').fill(question)
      await click('运行')
      await page.locator('.agent-chat .result-copy').filter({ hasText: reply }).waitFor({ state: 'attached' })
    }
    const own = notices(ui)
    await own.waitFor()
    await own.click()
    const select = field('查看历史提问')
    const options = await select.locator('option').allTextContents()
    assert.equal(options.length, 2)
    assert.equal(await select.inputValue(), '1')
    await click('完整回答')
    const answer = page.locator('.history-answer pre')
    assert.ok((await answer.textContent()) === longText)
    await select.selectOption('0')
    assert.equal(await field('待补入的文字').inputValue(), early)
    assert.equal(await answer.count(), 0)
    assert.equal(await ui.button('补到草稿').count(), 1)
    await select.selectOption('1')
    const sent = calls[2].messages.find(
      (m) => m.role === 'assistant' && m.content.includes('[middle omitted]'),
    )
    assert.ok(sent && (await answer.textContent()) === sent.content)
    assert.equal(await ui.button('带入的回答').getAttribute('aria-pressed'), 'true')
    assert.equal(await ui.button('补到草稿').count(), 0)
    assert.equal(calls.length, 3)
    console.log(
      'PASS · previous question and clipped answer share a dialog without crossing text or draft actions',
    )
    assert.ok(options[0].isWellFormed() && options[0].endsWith('先…'), 'question label splits an emoji')
    await ui.snap('context-answer-switch')
  },
  (_body, calls) => ['收到早先要求。', longText, '需要复核后再提交。'][calls.length - 1],
)
