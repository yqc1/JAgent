// Same visible dispatch flow is used with the local model fixture and the opt-in provider.
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

export async function runTools(page, id) {
  return page.evaluate(
    (id) =>
      new Promise((resolve, reject) => {
        const tools = []
        const timeout = setTimeout(() => {
          stop()
          reject(Error('Event history unavailable'))
        }, 11000)
        const stop = window.jagent.watch('runs', id, 0, (e) => {
          if (e.type === 'TOOL_FINISHED') tools.push({ name: e.data.tool, status: e.data.status })
          if (e.type === 'RUN_FINISHED') {
            clearTimeout(timeout)
            stop()
            resolve(tools)
          }
        })
      }),
    id,
  )
}

export async function coordinate(ui, expectRejection = false) {
  const { page, click, field, mast, dialog, get, snap } = ui
  const previous = new Set((await get('boards')).boards.map((b) => b.id))
  await page.locator('aside.rail').getByRole('button', { name: '新建工作区任务', exact: true }).click()
  await field('任务名称').fill('海风小组 · 交付排期')
  await click('创建协作任务', dialog)
  await dialog.waitFor({ state: 'hidden' })
  const id = (await get('boards')).boards.find((b) => !previous.has(b.id))?.id
  assert(id)
  const snapshot = async () => (await get('board', { id })).board
  const task = (b, i) => b.tasks[i - 1]
  async function wait(i, status) {
    const deadline = Date.now() + 48000
    while (Date.now() < deadline) {
      const b = await snapshot()
      const t = task(b, i)
      if (t?.status === status) return b
      if (t && ['failed', 'stopped', 'review', 'done'].includes(t.status))
        throw Error(
          'Unexpected task state ' +
            t.id +
            ' ' +
            t.status +
            ' while expecting ' +
            status +
            (/^Model HTTP [45]\d{2}$/.test(t.summary) ? ' (' + t.summary + ')' : ''),
        )
      await delay(160)
    }
    throw Error('Timed out at task ' + i + ' waiting for ' + status)
  }
  async function assign(i, { role, title, goal, prompt, tools, skills = [], deps = [], review = 'me' }) {
    await click('指派 Agent', mast)
    const choice = dialog.locator('.role-tile').filter({ hasText: role })
    if (await choice.count()) await choice.first().click()
    else {
      assert.equal(await dialog.locator('.role-tile').count(), 1)
      await dialog.locator('.role-tile').first().click()
    }
    await field('任务名称').fill(title)
    await field('本次目标').fill(goal)
    await field('工具调用上限（次）').fill(String(tools.length + 1))
    await click('工具与技能', dialog)
    const grants = dialog.locator('.grant-box input[type=checkbox]')
    const enabled = new Set([...tools, ...skills])
    for (const input of await grants.all()) {
      const keep = enabled.has(await input.getAttribute('aria-label'))
      if ((await input.isChecked()) !== keep) await input.setChecked(keep, { force: true })
    }
    if (i === 2) await snap('assigned')
    await click('提示词', dialog)
    await field('本次提示词').fill(prompt)
    await click('依赖与通信', dialog)
    for (const dep of deps) await field('依赖 ' + dep).check({ force: true })
    await field('交付复核').selectOption(review)
    await click('核对指派', dialog)
    await click('确认指派', dialog)
    await dialog.waitFor({ state: 'hidden' })
    const t = task(await wait(i, 'queued'), i)
    assert.deepEqual([...t.spec.tools].sort(), [...tools].sort())
    assert.deepEqual(t.spec.skills, skills)
    assert.deepEqual(t.spec.deps, deps)
    assert.equal(t.resolved, prompt)
  }

  const inspect = async (i) => page.locator('[data-node="T-0' + i + '"]').click()
  await assign(1, {
    role: '主 Agent',
    title: '协调交付节点',
    goal: '向 T-02 核对演示清单的负责人和截止日，将结论发给主协调。',
    prompt:
      '按顺序各调用一次。先用 ask_peer 向 T-02 询问演示清单负责人和截止日，等待答复。再用 team_send 将收到的姓名和日期发送给 atlas。最终回答保留原日期和姓名，限 50 字。',
    tools: ['ask_peer', 'team_send'],
  })
  await assign(2, {
    role: '主 Agent',
    title: '查阅例会纪要',
    goal: '查阅会议纪要并直接回复 T-01 的问题。',
    prompt:
      '先调用 team_inbox 获取 T-01 发来的 question 的 id。调用 open_skill 加载 meeting-actions 并用 read_file 读取会议纪要.md。必须用 team_reply(to="T-01",quote=收到的提问id,text=简短结论) 回复，注明负责人和 ISO 日期。然后以文字交付两项待办，各列姓名和原日期，限 90 字。',
    tools: ['read_file', 'open_skill', 'team_inbox', 'team_reply'],
    skills: ['meeting-actions'],
    review: 'none',
  })
  await assign(3, {
    role: '主 Agent',
    title: '拟定交接摘要',
    goal: '根据两个前置交付拟定简短的内部交接摘要，列出两项待办、负责人和 ISO 日期。',
    prompt:
      '初次执行必须先调用一次 ask_owner 询问交付方式，答复后注明该方式。若有 feedback 则直接采用其中的方式与标题修订，不重复提问。只输出 130 字以内的稿件。',
    tools: ['ask_owner'],
    deps: ['T-01', 'T-02'],
  })
  await click('接收并等待')
  assert.deepEqual(task(await wait(3, 'blocked'), 3).waitingFor, ['T-01', 'T-02'])
  await field('收件人').selectOption('all')
  await field('消息内容').fill('本轮只做内部复核，请保留纪要中的原始日期。')
  await click('发送消息')
  await page.locator('.feedRow').filter({ hasText: '本轮只做内部复核' }).first().waitFor()
  const broadcast = (await snapshot()).messages.find((m) => m.kind === 'broadcast')
  assert.deepEqual(
    broadcast.audience.filter((a) => a.id.startsWith('T-')).map((a) => a.id),
    ['T-01', 'T-02', 'T-03'],
  )
  await inspect(1)
  await click('接收并执行')
  const waiting = await wait(1, 'waiting')
  const question = waiting.messages.find((m) => m.kind === 'question' && m.from.id === 'T-01')
  assert.equal(question.to, 'T-02')
  await snap('waiting')
  await inspect(2)
  await click('接收并执行')
  await wait(2, 'done')
  const first = await wait(1, 'review')
  const reply = first.messages.find((m) => m.kind === 'reply' && m.quote === question.id)
  assert.equal(reply?.from.id, 'T-02')
  assert.equal(reply.to, 'T-01')
  assert.match(reply.text, /小夏/)
  assert.match(reply.text, /2027-01-04/)
  assert(
    first.messages.some(
      (m) => m.kind === 'message' && m.from.id === 'T-01' && m.to === 'atlas' && m.text.includes('小夏'),
    ),
  )
  assert.deepEqual(task(first, 3).waitingFor, ['T-01'])
  assert(!task(first, 3).run)
  await inspect(1)
  await click('复核交付')
  await click('通过复核', dialog)
  let prior
  if (expectRejection) {
    const failure = await wait(3, 'failed')
    assert.deepEqual(
      failure.tasks.map((t) => t.status),
      ['done', 'done', 'failed'],
    )
    prior = failure.tasks
    await inspect(3)
    const details = page.locator('.inspector')
    await details.getByText('请求参数不兼容 · HTTP 400', { exact: true }).waitFor()
    await details.getByText(/请核对模型 ID、输入长度和工具设置/).waitFor()
    assert(!(await page.locator('body').innerText()).includes('TEST-REJECT-MARKER'))
    await click('重新执行')
  }
  const owner = await wait(3, 'waiting')
  if (prior) {
    const retained = (tasks) => tasks.slice(0, 2).map((t) => [t.output, t.run, t.revision])
    assert.deepEqual(retained(owner.tasks), retained(prior))
    assert.notEqual(owner.tasks[2].run, prior[2].run)
    console.log(
      'PASS · rejected model request explains the next step, retry retains both upstream deliveries',
    )
  }
  const clarification = owner.messages.find(
    (m) => m.kind === 'question' && m.from.id === 'T-03' && m.to === 'me',
  )
  assert(clarification)
  for (const dep of [1, 2])
    assert(
      owner.messages.some(
        (m) => m.kind === 'delivery' && m.to === 'T-03' && m.file === task(owner, dep).output,
      ),
    )
  await inspect(3)
  await click('回复问题')
  await field('消息内容').fill('使用内部邮件，仅拟稿，不发送。')
  await click('发送消息')
  await page.locator('.wideFeed .fullMessage').filter({ hasText: '使用内部邮件' }).first().waitFor()
  const submitted = await wait(3, 'review')
  assert(
    submitted.messages.some((m) => m.quote === clarification.id && m.from.id === 'me' && m.kind === 'reply'),
  )
  const original = task(submitted, 3).output
  assert.match(submitted.files.find((file) => file.id === original).text, /邮件/)
  await snap('messages')
  await click('收起通信中心')
  await inspect(3)
  await click('复核交付')
  await field('退回意见').fill(
    '请将首行改为「内部复核稿 · 内部邮件草稿」，两个短语均需原样保留。保留两个日期，仅供内部使用。',
  )
  await click('退回修改', dialog)
  await wait(3, 'paused')
  await click('恢复执行')
  const revised = await wait(3, 'review')
  const current = task(revised, 3).output
  assert.notEqual(current, original)
  const artifact = revised.files.find((f) => f.id === current)
  assert.equal(artifact.version, 2)
  for (const token of ['内部复核稿', '内部邮件', '小夏', '阿澈', '2027-01-04', '2027-01-06'])
    assert(artifact.text.includes(token), 'Missing ' + token)
  await click('复核交付')
  await snap('review')
  await click('通过复核', dialog)
  const b = await wait(3, 'done')
  assert(b.tasks.every((t) => t.status === 'done'))
  const runIds = [task(b, 1).run, task(b, 2).run, task(submitted, 3).run, task(b, 3).run]
  const events = (await Promise.all(runIds.map((run) => runTools(page, run)))).flat()
  assert(events.every((e) => e.status === 'ok'))
  for (const name of [
    'ask_peer',
    'team_inbox',
    'team_reply',
    'team_send',
    'ask_owner',
    'open_skill',
    'read_file',
  ])
    assert(
      events.some((e) => e.name === name),
      'Missing ' + name,
    )
  await click('通信')
  await page.locator('.toaster').first().waitFor({ state: 'hidden', timeout: 4500 })
  await snap('team')
  await click('展开通信中心')
  await field('收件人').selectOption('atlas')
  await click('添加交付物')
  assert.equal(
    await field('选择交付物')
      .locator('option[value="' + original + '"]')
      .count(),
    0,
  )
  await field('选择交付物').selectOption(current)
  await field('消息内容').fill('附件为已复核的第二版交接摘要。')
  await click('发送消息')
  await page.locator('.wideFeed .fullMessage').filter({ hasText: '附件为已复核' }).first().waitFor()
  const final = await snapshot()
  assert(final.messages.some((m) => m.from.id === 'me' && m.to === 'atlas' && m.file === current))
  await snap('attachment')
  await click('收起通信中心')
  return { id, runIds, events, artifact, board: final }
}

// Reassign the completed writer with no tools, keeping both accepted upstream deliveries.
export async function reassignWriter(ui, id) {
  const { page, click, field, dialog, get, snap } = ui
  const board = async () => (await get('board', { id })).board
  const before = await board()
  const writer = (b) => b.tasks.find((t) => t.id === 'T-03')
  const previous = writer(before)
  assert.equal(previous.status, 'done')
  assert.equal(previous.spec.agent, 'assistant')
  const old = before.files.filter((file) => file.by.id === previous.id)
  assert.equal(old.length, 2)
  await page.locator('aside.rail .thread').filter({ hasText: before.title }).click()
  await page.locator('[data-node="T-03"]').click()
  await click('重新指派')
  await field('本次目标').fill('汇总已核对的两项待办，拟一份仅供内部使用的邮件草稿。')
  await field('工具调用上限（次）').fill('0')
  await click('工具与技能', dialog)
  await field('ask_owner').uncheck({ force: true })
  await click('提示词', dialog)
  await field('本次提示词').fill(
    '第一行必须逐字写「内部复核稿 · 内部邮件草稿」，不加引号。下面按日期先后分两行，分别写负责人、YYYY-MM-DD 原日期和具体事项。保留内测日期待确认。只输出 130 字内的草稿，不外发。',
  )
  await click('依赖与通信', dialog)
  await click('核对指派', dialog)
  await snap('reassign')
  await click('确认改派', dialog)
  await dialog.waitFor({ state: 'hidden' })
  const queued = writer(await board())
  assert.equal(queued.status, 'queued')
  assert.equal(queued.revision, previous.revision + 1)
  assert.equal(queued.spec.maxCalls, 0)
  assert.deepEqual(queued.spec.tools, [])
  assert.deepEqual(queued.spec.skills, [])
  assert.deepEqual(queued.spec.deps, ['T-01', 'T-02'])
  assert(!queued.output && !queued.run && !queued.feedback)
  await click('接收并执行')
  await page.getByRole('button', { name: '复核交付', exact: true }).waitFor({ timeout: 50000 })
  const submitted = await board()
  const t = writer(submitted)
  const artifact = submitted.files.find((f) => f.id === t.output)
  assert.equal(t.status, 'review')
  assert.equal(artifact.version, 3)
  assert.equal(artifact.by.revision, queued.revision)
  assert(!old.some((f) => f.id === artifact.id))
  assert(artifact.text.startsWith('内部复核稿 · 内部邮件草稿'))
  for (const marker of [
    '小夏',
    '阿澈',
    '2027-01-04',
    '2027-01-06',
    '演示清单',
    '发票附件',
    '内测日期',
    '待确认',
  ])
    assert(artifact.text.includes(marker), 'Missing ' + marker)
  const result = await get('run', { id: t.run })
  assert.deepEqual(await runTools(page, t.run), [])
  assert.equal(result.result.text, artifact.text)
  assert.equal(result.result.usage.modelCalls, 1)
  await click('复核交付')
  await snap('final-review')
  await click('通过复核', dialog)
  await dialog.waitFor({ state: 'hidden' })
  await click('通信')
  await click('展开通信中心')
  await field('收件人').selectOption('atlas')
  await click('添加交付物')
  const select = field('选择交付物')
  for (const earlier of old)
    assert.equal(await select.locator('option[value="' + earlier.id + '"]').count(), 0)
  await select.selectOption(artifact.id)
  await field('消息内容').fill('请以第三版内部邮件草稿为准，已补齐交付方式。仅供内部复核。')
  await click('发送消息')
  await page.locator('.wideFeed .fullMessage').filter({ hasText: '请以第三版' }).first().waitFor()
  const final = await board()
  assert(final.messages.some((m) => m.from.id === 'me' && m.to === 'atlas' && m.file === artifact.id))
  assert.deepEqual(
    final.tasks.slice(0, 2).map((t) => t.run),
    before.tasks.slice(0, 2).map((t) => t.run),
  )
  assert(final.tasks.every((t) => t.status === 'done'))
  await snap('final-messages')
  await click('收起通信中心')
  await page.locator('.toaster').first().waitFor({ state: 'hidden', timeout: 4500 })
  await snap('final-team')
  return { artifact, board: final, usage: result.result.usage }
}
