import { setTimeout as delay } from 'node:timers/promises'

// This is only called on the ephemeral, offline Java fixture. Use ordinary commands
// so every dispatch, revision and receipt is produced by the same server as the UI.
export async function handoffSample({ create, command, request }) {
  const id = 'handoff'
  const send = (type, input) => command(id, type, input)
  await create(id, '交接压缩演练')
  for (const [agent, title, tools, deps] of [
    ['lumen', '盘点库存', ['stock'], []],
    ['vega', '查采购单', ['inbound'], []],
    ['iris', '交接复核', ['calc', 'policy'], ['T-01', 'T-02']],
  ]) {
    await send('assign', {
      spec: {
        title,
        goal: title + '，列出仍需负责人确认的依据。',
        agent,
        model: 'offline',
        tools,
        skills: [],
        prompt: '在 {{warehouse}} 完成 {{goal}}',
        context: ['policy'],
        deps,
        channel: 'team',
        recipients: [],
        reviewer: deps.length ? 'me' : 'none',
        format: 'summary',
        maxCalls: 4,
        deadline: 2,
        onError: 'pause',
      },
    })
  }
  const task = 'T-03'
  await send('taskMemory', { task, revision: 1, text: '先列仍需核实的单据，再列可以沿用的数字。' })
  const original = await send('post', {
    to: task,
    kind: 'message',
    text: '冻结库存不可计入。只做核对，不提交采购申请。',
  })
  const important = original.board.messages.at(-1).id
  for (const zone of ['A', 'B', 'C']) {
    for (let i = 1; i <= 12; i++) {
      const shelf = zone + String(i).padStart(2, '0')
      const checks = Array.from(
        { length: 10 },
        (_, j) => shelf + '-' + (10 + j) + ' 货位封签完整，条码校验通过。',
      )
      await send('post', {
        to: 'all',
        kind: 'broadcast',
        text: '演练巡检记录 · ' + shelf + '\n' + checks.join('\n') + '\n本条不调整库存。',
      })
    }
  }
  for (const [task, state] of [
    ['T-01', 'done'],
    ['T-02', 'done'],
    ['T-03', 'review'],
  ]) {
    await send('accept', { task })
    const end = Date.now() + 12000
    while (true) {
      const board = (await request('/boards/' + id)).board
      const current = board.tasks.find((t) => t.id === task)
      if (current.status === state) {
        if (task === 'T-03') return { board, important }
        break
      }
      if (Date.now() >= end || current.status === 'failed')
        throw Error('Handoff sample stalled at ' + task + ' ' + current.status)
      await delay(50)
    }
  }
}

// A large tool call repeats the code. The next turn must retain the two Q&A pairs
// within the default budget, without editing the original session.
export async function historySample(request) {
  const session = 'history-budget'
  const code =
    '检查以下示例中的 Java 代码。\npublic String load() {\n' +
    '    // 仅供离线审查的样例。\n'.repeat(2020) +
    '    return null;\n}'
  const tasks = [
    '历史压缩演练 · 只检查返回空值和错误处理，后续请继续遵守。',
    code,
    '按前面的约定，继续检查这一行。 public String load() { return null; }',
  ]
  for (const task of tasks) {
    const run = await request('/runs', { worker: 'lead', task, session })
    const end = Date.now() + 15000
    for (;;) {
      const { result } = await request('/runs/' + run.id)
      if (result?.status === 'SUCCEEDED') break
      if (result || Date.now() >= end) throw Error('Offline conversation failed at ' + run.id)
      await delay(50)
    }
  }
  return { session, code }
}

// The side rail can be hidden, filtered, or a transient drawer. Look up the
// actual board and verify the destination before interacting with a reused T-03.
export async function showSampleBoard(page, title) {
  const active = page.locator('.mast-left').getByText(title, { exact: true })
  if (!(await active.isVisible()) || !(await page.locator('.team-session .graphArea').isVisible())) {
    await page.keyboard.press('Control+k')
    const search = page.getByRole('dialog', { name: '搜索', exact: true })
    await search.getByLabel('搜索关键词').fill(title)
    await search
      .locator('.memberRow')
      .filter({ hasText: '协作工作区' })
      .getByText(title, { exact: true })
      .click()
    await search.waitFor({ state: 'hidden' })
    await active.waitFor()
  }
  await page.locator('.team-session .graphArea').waitFor()
}

export async function showCompaction(page) {
  const button = (name) => page.getByRole('button', { name, exact: true })
  const sidebar = page.locator('aside.rail')
  const hidden = !(await sidebar.isVisible())
  if (hidden) await button('展开侧栏').click()
  await sidebar.waitFor()
  const folded = await button('展开会话与运行').isVisible()
  if (folded) await button('展开会话与运行').click()
  await sidebar.getByRole('button', { name: '运行记录', exact: true }).click()
  await button('刷新运行记录').waitFor()
  // A compact drawer closes on navigation. Restore the user's desktop layout too.
  if (folded && (await button('收起会话与运行').isVisible())) await button('收起会话与运行').click()
  if (hidden && (await button('收起侧栏').isVisible())) await button('收起侧栏').click()
  await page.getByRole('button', { name: /^本次服务/ }).click()
  await button('刷新运行记录').click()
  const runs = page.locator('.library .desk-item').filter({ hasText: /历史压缩演练|history-budget/ })
  await runs.nth(2).waitFor()
  await runs.first().click()
  const dialog = page.getByRole('dialog')
  await dialog.locator('summary').filter({ hasText: '执行过程' }).click()
  const row = dialog.locator('.event-row').filter({ hasText: '压缩上下文' })
  await row.waitFor()
  return row
    .locator('span')
    .last()
    .evaluate((value) => {
      value.scrollIntoView({ block: 'nearest' })
      return value.innerText
    })
}
