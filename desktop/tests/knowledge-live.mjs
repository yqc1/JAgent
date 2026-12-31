import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync, readFileSync, existsSync, copyFileSync } from 'node:fs'
import { temporaryDirectory } from '../scripts/temp.mjs'
import { accessWindow, locked } from './access-window.mjs'

if (process.env.JAGENT_KNOWLEDGE_LIVE !== '1' || !process.env.DEEPSEEK_API_KEY)
  throw Error('Opt in with JAGENT_KNOWLEDGE_LIVE and DEEPSEEK_API_KEY.')
const tmp = temporaryDirectory('knowledge-live')
const out = process.env.JAGENT_KNOWLEDGE_RESULT_DIR
if (out) mkdirSync(out, { recursive: true })
let ui,
  phase = 'startup'
const old = '04d72b9c2d9f78977e5632f32f85745817882ed1'
const merged = '1f379c71bd7f861698b41f9fad1b1c289bf07c0f'
const repository = 'https://github.com/yqc1/JAgent'
const scope = 'jagent-tools\nREADME.zh-CN.md'
const metrics = {}
const mark = (value) => {
  phase = value
  console.log('• ' + phase)
}
const write = () => {
  if (out) writeFileSync(join(out, 'desktop.json'), JSON.stringify(metrics, null, 2))
}
async function capture(name) {
  if (!out) return
  const { app, page } = ui
  await page.evaluate(async () => {
    await document.fonts.ready
    for (const fx of document.getAnimations()) if (fx.effect?.getComputedTiming().endTime < 550) fx.finish()
  })
  const data = await app.evaluate(async ({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    if (win.isVisible()) throw Error('Unexpected visible test window')
    const wc = win.webContents
    const options = { stayHidden: true, stayAwake: true }
    for (let i = 0; ; i++) {
      try {
        await wc.capturePage(undefined, options)
        wc.invalidate()
        await new Promise((r) => setTimeout(r, 300))
        return (await wc.capturePage(undefined, options)).toPNG().toString('base64')
      } catch (e) {
        if (i > 2) throw e
      }
    }
  })
  writeFileSync(join(out, name + '.png'), Buffer.from(data, 'base64'))
}
try {
  ui = await accessWindow(tmp.path)
  const { page, field, click, button, resize } = ui
  page.setDefaultTimeout(32000)

  const ready = async () => {
    await page.locator('.kb-working').waitFor({ state: 'hidden', timeout: 160000 })
  }
  const snap = async (name) => {
    await ready()
    await capture(name)
  }
  const tab = async (name) => page.locator('.kb-nav nav').getByRole('button', { name, exact: false }).click()
  const wait = async (locator, timeout = 45000) => locator.first().waitFor({ timeout })
  await locked(page, 'login')
  mark('GitHub CLI sign in')
  await click('使用 GitHub CLI 登录')
  await page.locator('[data-access=provider]').waitFor({ timeout: 50000 })
  await locked(page, 'provider')
  assert.equal((await page.locator('.access-label small').innerText()).trim(), 'api.deepseek.com')
  const account = await page.evaluate(async () => (await window.jagent.access()).identity.account.id)
  if (process.env.JAGENT_KNOWLEDGE_ROSTER) {
    const original = join(
      process.env.APPDATA,
      'JAgent',
      'profiles',
      'github-' + account,
      'inference',
      'employees.json',
    )
    const destination = join(tmp.path, 'profiles', 'github-' + account, 'inference')
    const employees = JSON.parse(readFileSync(original, 'utf8'))
    assert.equal(employees.entries.length, 1)
    assert(employees.entries[0].active)
    mkdirSync(destination, { recursive: true })
    copyFileSync(original, join(destination, 'employees.json'))
  }
  mark('DeepSeek connection')
  await field('API Key').fill(process.env.DEEPSEEK_API_KEY)
  await click('读取模型列表')
  const select = page.locator('select#access-model')
  await select.waitFor({ timeout: 30000 })
  await select.selectOption('deepseek-flash')
  await click('验证并进入工作台')
  await field('会话输入').waitFor({ timeout: 80000 })
  await resize(1340, 888)
  if ((await page.locator('.ja').first().getAttribute('data-mode')) === 'dark') await click('切换主题')
  const runtime = await page.evaluate(() => window.jagent.call('runtime'))
  assert(runtime.personal && runtime.workspace.path.startsWith(tmp.path))
  const folder = runtime.workspace.path
  const call = (operation, input = {}) =>
    page.evaluate(
      async ({ operation, input }) => {
        const { namespace } = await window.jagent.call('runtime')
        return window.jagent.call('knowledge', { namespace, operation, input })
      },
      { operation, input },
    )
  const books = await call('list')
  assert.equal(books.libraries.length, 0)
  assert(books.github)
  if (process.env.JAGENT_KNOWLEDGE_CALENDAR === '1') {
    metrics.calendar = await (
      await import('./knowledge-calendar.mjs')
    ).verifyCalendar({ ui, call, tab, wait, snap, capture, mark })
  } else {
    mark('empty workspace and create')
    const git = (...args) => execFileSync('git', args, { windowsHide: true, encoding: 'utf8' }).trim()
    const head = git('rev-parse', '--verify', 'refs/remotes/origin/main')
    git('merge-base', '--is-ancestor', merged, head)
    const expectedPaths = git(
      'diff',
      '--name-only',
      '--no-renames',
      old,
      head,
      '--',
      ...scope.split('\n'),
    ).split(/\r?\n/)
    await click('知识库')
    await wait(field('知识库名称'))
    await snap('01-empty')
    await field('知识库名称').fill('JAgent · 搜索工具')
    await click('创建知识库')
    await wait(field('仓库地址'))
    await field('Git 读取方式').selectOption('github')
    await field('仓库地址').fill(repository)
    await click('读取分支')
    await page
      .locator('select[aria-label="选择分支"] option[value="main"]')
      .waitFor({ state: 'attached', timeout: 30000 })
    await ready()
    const branches = await field('选择分支')
      .locator('option')
      .evaluateAll((opts) => opts.map((o) => o.value))
    metrics.branches = branches
    assert(branches.includes('main') && branches.includes('fix/search-match-preview'))
    assert.equal(await field('选择分支').inputValue(), 'main')
    mark('directory discovery and historical main')
    await page.locator('.kb-details summary').filter({ hasText: '历史提交' }).click()
    await field('历史提交 ID').fill(old)
    await click('按目录选择')
    await wait(page.locator('.kb-choices'))
    await page
      .locator('label')
      .filter({ hasText: /^jagent-tools/ })
      .locator('input')
      .check()
    await page
      .locator('label')
      .filter({ hasText: /^README.zh-CN.md/ })
      .locator('input')
      .check()
    assert.deepEqual(
      (await field('目录或文件路径').inputValue()).split('\n').sort(),
      scope.split('\n').sort(),
    )
    await page.locator('.kb-details summary').filter({ hasText: '历史提交' }).click()
    await click('预览收录')
    await ready()
    await wait(page.locator('.kb-files button'))
    await page.locator('.kb-body').evaluate((el) => el.scrollTo(0, 0))
    await snap('02-repository')
    await click('初始化知识库')
    await wait(field('检索原文'), 80000)
    const library = (await call('list')).libraries[0].id
    const read = (operation, input = {}) => call(operation, { library, ...input })
    const overview = () => read('overview')
    const initial = await overview()
    assert.equal(initial.sources[0].pin, old)
    assert.equal(initial.sources[0].files, 14)
    assert.equal((await read('usage')).length, 0)
    metrics.initial = { files: initial.sources[0].files, pieces: initial.sources[0].pieces, modelCalls: 0 }
    const query = async (value) => {
      await field('检索原文').fill(value)
      await click('查找')
    }
    await query('员工')
    await wait(page.locator('.kb-result').filter({ hasText: 'README.zh-CN.md' }))
    metrics.chinese = (await read('search', { query: '员工' })).filter(
      (h) => h.path === 'README.zh-CN.md',
    ).length
    await query('Math.min(300')
    await wait(page.locator('.kb-result').filter({ hasText: 'Workspace.java' }))
    await page.locator('.kb-result').filter({ hasText: 'Workspace.java' }).first().locator('button').click()
    await wait(page.locator('.kb-quote').filter({ hasText: 'Math.min(300' }))
    const before = (await read('search', { query: 'Math.min(300' })).find((h) =>
      h.body.includes('Math.min(300'),
    )
    const originalLine = before.body
      .split('\n')
      .find((l) => l.includes('Math.min(300'))
      .trim()
    mark('publish old implementation with locked notes')
    await click('手动写词条')
    await field('词条标题').fill('search_files 长行预览')
    await field('Wiki 正文').fill(originalLine)
    await field('工作用途').fill('Git 变更核对')
    await field('人工备注').fill(repository + '/pull/2')
    await field('逐字引文 1').fill(originalLine)
    await click('保存并核对')
    await wait(button('确认发布 v1'))
    await click('确认发布 v1')
    await wait(button('版本历史'))
    const original = (await overview()).pages[0]
    assert.equal(original.version, 1)
    mark('remote incremental change impact')
    await tab('数据源')
    await click('检查更新')
    await click('读取分支')
    await ready()
    await click('核对更新')
    await ready()
    await wait(page.locator('.kb-files button'))
    await snap('03-delta')
    const changed = await page.locator('.kb-files button span').allTextContents()
    assert.deepEqual(
      [...changed].sort(),
      expectedPaths.sort(),
      'Fetch origin/main to compare the current branch',
    )
    assert(
      changed.some((path) => path.endsWith('Workspace.java')) &&
        changed.some((path) => path.endsWith('ToolsTest.java')),
    )
    await wait(page.locator('.kb-banner').filter({ hasText: 'search_files 长行预览' }))
    metrics.changes = changed
    await click('确认更新')
    await wait(field('检索原文'))
    const updated = await overview()
    assert.equal(updated.sources[0].pin, head)
    assert(updated.pages[0].stale)
    const audit = await read('inspection')
    assert(audit.findings.some((f) => f.kind === 'wiki' && f.id === original.page && f.needsReview))
    assert.equal((await read('usage')).length, 0)
    assert.equal(updated.sources[0].files, initial.sources[0].files)
    const allPieces = async ({ id, snapshot, pieces }) => {
      const list = []
      for (let offset = 0; offset < pieces; offset += 50)
        list.push(...(await read('search', { source: id, snapshot, offset, limit: 50 })))
      assert.equal(list.length, pieces)
      return list
    }
    const originalParts = await allPieces(initial.sources[0])
    const sameParts = await allPieces(updated.sources[0])
    const reused = originalParts.filter(
      (h) =>
        !changed.includes(h.path) &&
        sameParts.some((n) => n.path === h.path && n.ref.split('.')[1] === h.ref.split('.')[1]),
    )
    const reusedFiles = new Set(reused.map((p) => p.path))
    assert.equal(reusedFiles.size, updated.sources[0].files - changed.length)
    assert.equal(reused.length, originalParts.filter((h) => !changed.includes(h.path)).length)
    metrics.incremental = {
      from: old,
      to: head,
      files: updated.sources[0].files,
      unchangedFiles: reusedFiles.size,
      checkedReusedPieces: reused.length,
      oldQuoteSuspended: true,
    }
    const preserved = await read('read', { ref: before.ref })
    assert(!preserved.current && preserved.pin === old && preserved.body === before.body)
    await tab('Wiki')
    await click('重新选择依据')
    await query('searchPreview')
    await wait(page.locator('.kb-result').first().filter({ hasText: 'searchPreview' }))
    await wait(page.locator('.kb-reader .kb-lines').filter({ hasText: 'PREVIEW_CHARS' }))
    const first = (await read('search', { query: 'searchPreview' }))[0]
    assert(first.start === 156 && first.end === 169 && first.pin === head)
    metrics.pin = head
    metrics.before = before.ref
    metrics.evidence = {
      path: first.path,
      start: first.start,
      end: first.end,
      digest: first.digest,
      ref: first.ref,
    }
    await snap('04-evidence')
    mark('DeepSeek evidence-only revision')
    await click('生成修订')
    await wait(button('发送片段并生成草稿'))
    await snap('05-model-scope')
    await click('发送片段并生成草稿')
    await wait(button('确认发布 v2'), 95000)
    const pending = await overview()
    assert.equal(pending.pages[0].version, 1)
    assert.equal(pending.drafts.length, 1)
    assert(
      pending.drafts[0].content.citations.every((c) => c.ref === first.ref && first.body.includes(c.quote)),
    )
    assert.equal(pending.drafts[0].content.notes, repository + '/pull/2')
    await snap('06-review')
    assert.deepEqual((await read('review', { draft: pending.drafts[0].id })).unverifiedCalls, [])
    await click('确认发布 v2')
    await wait(button('版本历史'))
    const latest = (await overview()).pages[0]
    assert.equal(latest.version, 2)
    assert.equal(latest.stale, false)
    assert.equal(latest.content.notes, repository + '/pull/2')
    const usage = (await read('usage')).find((item) => item.task === 'compile')
    assert(usage)
    metrics.compile = { model: usage.model, input: usage.input, output: usage.output }
    assert(
      latest.content.facts.some((f) => f.key === 'Workspace#searchPreview' && f.targetKey === first.path),
    )
    assert(
      (await read('related', { query: 'searchPreview' })).some(
        (r) => r.page === latest.page && r.ref === first.ref,
      ),
    )
    metrics.generated = {
      title: latest.content.title,
      body: latest.content.body,
      citations: latest.content.citations.length,
      facts: latest.content.facts.length,
    }
    await snap('07-wiki')
    await tab('业务本体')
    if (latest.content.facts.length) await wait(page.locator('.kb-orbit-map'))
    await snap('08-graph')
    await tab('概览')
    await snap('09-overview')
    await click('切换主题')
    await wait(page.locator('.ja[data-mode="dark"] .kb-hero'))
    await snap('28-overview-dark')
    await click('切换主题')
    await wait(page.locator('.ja[data-mode="light"] .kb-hero'))
    await click('本机巡检')
    await wait(page.locator('.kb-modal').filter({ hasText: '知识库巡检' }))
    await snap('19-inspection')
    const report = await read('inspection')
    assert.equal(report.findings.filter((f) => f.needsReview).length, 0)
    assert.equal(report.revision, (await overview()).library.revision)
    assert.equal((await read('usage')).length, 1)
    metrics.inspection = {
      staleBefore: audit.findings.filter((f) => f.needsReview).length,
      staleAfter: 0,
      modelCalls: 0,
    }
    await page.keyboard.press('Escape')
    await page.locator('.kb-modal').waitFor({ state: 'hidden' })
    await resize(1000, 725)
    await snap('10-narrow')
    const overflow = await page.locator('.kb-body').evaluate((el) => el.scrollWidth - el.clientWidth)
    assert(overflow <= 1)
    metrics.layout = { dark: true, narrowOverflow: overflow }
    await resize(1340, 888)
    write()

    mark('one-turn chat and citation drawer')
    await tab('查资料')
    await query('searchPreview')
    await wait(page.locator('.kb-reader .kb-lines').filter({ hasText: 'PREVIEW_CHARS' }))
    await click('仅本轮引用')
    await click('带回会话')
    await wait(page.locator('.kb-attached'))
    const ask = '请根据本次引用说明 searchPreview 如何保护 UTF-16 代理对，附原文编号。'
    await field('会话输入').fill(ask)
    await click('运行')
    await wait(page.locator('.kb-references button'), 100000)
    const chat = await page.locator('.kb-answer .result-copy').last().innerText()
    assert.match(chat, /代理|surrogate/i)
    assert.match(chat, /\[1\]/)
    assert.equal(await page.locator('.kb-attached').count(), 0)
    metrics.answer = chat
    await capture('11-chat')
    await page.getByRole('button', { name: '核对引用 1', exact: true }).first().click()
    await wait(page.locator('.kb-modal .kb-quote'))
    assert((await page.locator('.kb-modal .kb-quote').innerText()).includes('PREVIEW_CHARS'))
    await capture('12-citation')
    await click('回到会话')
    await click('查看原文 1')
    await wait(page.locator('.kb-modal .kb-quote'))
    await click('回到会话')
    await page.locator('.kb-user-row').first().hover()
    await page.getByRole('button', { name: '将消息存入知识库' }).first().click()
    await wait(field('收录内容'))
    assert.equal(await field('收录内容').inputValue(), ask)
    const agreement = page.getByRole('checkbox', { name: '收录后起草工作约定' })
    assert(!(await agreement.isChecked()))
    await agreement.check()
    await click('预览收录')
    await wait(page.locator('.kb-files button'))
    await click('确认收录')
    await wait(field('Wiki 正文'))
    assert.equal(await field('Wiki 正文').inputValue(), ask)
    assert(await button('保存并核对').isDisabled())
    assert.equal((await overview()).drafts.length, 0)
    await snap('20-agreement')
    metrics.agreement = { optIn: true, purposeRequired: true, noAutomaticApproval: true }
    await tab('查资料')
    await wait(field('检索原文'))
    const usertext = (await overview()).sources.find((s) => s.kind === 'message')
    assert.equal((await read('search', { source: usertext.id }))[0].body, ask)
    metrics.conversationSaved = true
    if (process.env.JAGENT_KNOWLEDGE_ROSTER) {
      mark('scoped access by original user-created employee')
      await tab('员工授权')
      await wait(field('指定员工'))
      await field('指定员工').selectOption({ index: 1 })
      await field('授权摘要').fill(
        'JAgent PR #2 合并提交 ' +
          merged +
          '。Workspace.java 第 156–169 行的 searchPreview 方法调整长行预览窗口，并检查截断处的 UTF-16 代理对。',
      )
      await click('核对授权')
      await click('仅授权本版')
      await wait(button('带到本轮任务'))
      await snap('13-grant')
      const grant = (await overview()).grants[0]
      assert(grant.active)
      assert.equal((await read('status', { grant: grant.id })).state, 'current')
      await click('带到本轮任务')
      await click('带回会话')
      await wait(page.locator('.kb-attached'))
      await field('会话输入').fill(
        '请仅按本次授权摘要，写一条 JAgent 变更小结。包含 PR 编号和方法名，不访问本机文件。',
      )
      await click('运行')
      await wait(page.locator('.kb-references').filter({ hasText: '员工使用已授权摘要' }), 120000)
      const employeeAnswer = await page.locator('.kb-answer .result-copy').last().innerText()
      assert.match(employeeAnswer, /searchPreview/i)
      metrics.employee = { responded: true }
      await click('知识库')
      await tab('员工授权')
      await click('收回')
      await wait(page.locator('.kb-grant').filter({ hasText: '已失效' }))
      const after = await overview()
      assert(!after.grants[0].active && !after.grants[0].summary)
      assert.equal((await read('status', { grant: grant.id })).state, 'unavailable')
      const denied = await page.evaluate(
        async ({ library, grant, revision }) => {
          const { namespace } = await window.jagent.call('runtime')
          try {
            await window.jagent.call('start', {
              task: '核实本次授权状态',
              session: grant.task,
              model: grant.model,
              worker: 'assistant',
              knowledge: { namespace, library, revision, grant: grant.id, model: grant.model, confirm: true },
            })
            return false
          } catch (e) {
            return String(e).includes('授权已失效')
          }
        },
        { library, grant, revision: after.library.revision },
      )
      assert(denied)
      metrics.employee.revocationDenied = true
      write()
    }
    mark('a second real branch has a separate checkpoint')
    const change = async (op, input = {}) =>
      read(op, { revision: (await overview()).library.revision, ...input })
    const branch = await change('preview', {
      kind: 'github',
      address: repository,
      branch: 'fix/search-match-preview',
      paths: ['jagent-tools'],
    })
    assert.equal(branch.state, 'initial')
    const branchResult = await read('apply', { token: branch.token })
    assert.equal(branchResult.pin, 'b1f699dfc28710f6c025bd2d55e326f3b4805201')
    const bySource = await read('search', { query: 'searchPreview', source: branch.source })
    assert(
      bySource.length &&
        bySource.every((h) => h.branch === 'fix/search-match-preview' && h.pin === branchResult.pin),
    )
    assert.equal((await read('read', { ref: first.ref })).pin, head)
    assert.equal((await read('apply', { token: branch.token })).duplicate, true)
    const same = await change('preview', {
      kind: 'github',
      address: repository,
      branch: 'fix/search-match-preview',
      paths: ['jagent-tools'],
    })
    assert.equal(same.state, 'current')
    assert.equal(same.changes.length, 0)
    assert.equal((await read('apply', { token: same.token })).duplicate, true)
    const narrow = await change('preview', {
      kind: 'github',
      address: repository,
      branch: 'fix/search-match-preview',
      paths: ['jagent-tools/src/main'],
    })
    assert.equal(narrow.state, 'scope')
    assert(narrow.changes.some((f) => f.path.endsWith('ToolsTest.java') && f.kind === 'deleted'))
    await assert.rejects(read('apply', { token: narrow.token }), /范围/)
    await read('cancel', { token: narrow.token })
    await assert.rejects(read('apply', { token: narrow.token }), /预览已失效/)
    assert.equal((await read('versions', { source: branch.source })).length, 1)
    metrics.isolation = {
      main: head,
      feature: branchResult.pin,
      noOp: true,
      cancelled: true,
      scopeConfirmation: true,
    }
    mark('read-only local files and real SQLite snapshots')
    const path = 'README.zh-CN.md'
    const bytes = execFileSync('git', ['show', head + ':' + path], { windowsHide: true })
    writeFileSync(join(folder, path), bytes)
    const local = await change('preview', { kind: 'file', address: path })
    await read('apply', { token: local.token })
    const matches = await read('search', { query: '员工', source: local.source })
    assert(matches.length > 0 && matches.every((h) => bytes.toString('utf8').includes(h.body)))
    const db = join(tmp.path, 'profiles', 'github-' + account, 'inference', 'knowledge-v1')
    const { readdirSync } = await import('node:fs')
    const sqlite = readdirSync(db, { recursive: true }).find((f) => f.endsWith('knowledge.sqlite'))
    assert(sqlite)
    // A cold copy of this run's actual index. No database rows are manufactured for this test.
    const relative = 'jagent-snapshots.sqlite'
    copyFileSync(join(db, sqlite), join(folder, relative))
    const dbBefore = readFileSync(join(folder, relative))
    const tables = await read('tables', { address: relative })
    assert(tables.find((t) => t.name === 'snapshot' && t.fields.includes('pin')))
    const data = await change('preview', {
      kind: 'db',
      address: relative,
      table: 'snapshot',
      fields: ['id', 'pin', 'at'],
    })
    await read('apply', { token: data.token })
    const records = await read('search', { source: data.source, query: head })
    assert(records.some((r) => JSON.parse(r.body).pin === head))
    assert.equal(Buffer.compare(readFileSync(join(folder, relative)), dbBefore), 0)
    metrics.database = { source: 'snapshot', rows: data.count, fields: ['id', 'pin', 'at'] }
    metrics.file = { path, matches: matches.length }
    write()
    mark('PR #2, GitHub API and selected web content')
    const prURL = 'https://api.github.com/repos/yqc1/JAgent/pulls/2'
    const prPlan = await change('preview', {
      kind: 'api',
      address: prURL,
      githubCli: true,
      fields: ['number', 'title', 'state', 'merge_commit_sha', 'merged', 'merged_at', 'html_url'],
    })
    await read('apply', { token: prPlan.token })
    const hits = await read('search', { source: prPlan.source })
    assert.equal(hits.length, 1)
    const [prHit] = hits
    const pr = JSON.parse(prHit.body)
    assert.equal(pr.number, 2)
    assert(pr.merged && pr.merged_at)
    assert.equal(pr.merge_commit_sha, merged)
    assert.equal(pr.html_url, repository + '/pull/2')
    assert(!Object.hasOwn(pr, 'body'))
    // Use the real title and state from the PR. No unauthenticated page crawling.
    const clip = async (text) => {
      const next = await change('preview', { kind: 'web', address: pr.html_url, text })
      await read('apply', { token: next.token })
      return (await read('search', { source: next.source }))[0]
    }
    const title = await clip(pr.title)
    assert.equal(title.body, pr.title)
    const historical = await change('draft', {
      content: {
        title: pr.title,
        body: pr.title,
        purpose: 'PR 标题核对',
        citations: [{ ref: title.ref, quote: pr.title }],
        facts: [
          {
            ref: title.ref,
            type: 'GitHub PR',
            key: pr.html_url,
            field: '标题',
            value: pr.title,
            from: pr.merged_at,
          },
        ],
      },
    })
    const historicPage = await change('publish', { draft: historical.id })
    const at = new Date(historicPage.at).toISOString()
    const beforeMerge = new Date(Date.parse(pr.merged_at) - 1).toISOString()
    const graphAt = (asOf, knownAt) => read('graph', { purpose: 'PR 标题核对', asOf, knownAt })
    assert.equal((await graphAt(beforeMerge, at)).facts.length, 0)
    assert.equal((await graphAt(pr.merged_at, at)).facts.length, 1)
    const full = await clip(pr.title + '\n\n' + pr.state)
    assert.equal(title.source, full.source)
    assert.notEqual(title.ref, full.ref)
    assert.equal((await graphAt(pr.merged_at)).facts.length, 0)
    assert.equal((await graphAt(pr.merged_at, at)).facts[0].fact.value, pr.title)
    metrics.history = { title: pr.title, oldVersionAt: at, businessStart: pr.merged_at, olderQuery: true }
    mark('human review, business rule and protected case')
    const purpose = '研发周报'
    const rule = {
      source: prHit.source,
      metric: 'PR 已合并',
      event: 'merged_at',
      from: pr.merged_at,
      conditions: [{ field: 'merged', op: 'is', value: 'true' }],
      yes: '已合并',
      no: '未合并',
    }
    const prContent = {
      title: 'PR #' + pr.number + ' · ' + pr.title,
      body: pr.html_url + '\n' + pr.merge_commit_sha,
      citations: [{ ref: prHit.ref, quote: pr.merge_commit_sha }],
      purpose,
      rule,
      facts: [
        {
          ref: prHit.ref,
          type: 'GitHub PR',
          key: pr.html_url,
          field: '合并提交',
          value: pr.merge_commit_sha,
          targetType: 'Git 提交',
          targetKey: pr.merge_commit_sha,
          from: pr.merged_at,
        },
      ],
    }
    const draftPr = await change('draft', { content: prContent })
    const keep = [prHit.ref]
    const review = await read('review', { draft: draftPr.id, keep })
    assert.equal(review.blockers.length, 0)
    assert.equal(review.comparison.results[0].after.value, '已合并')
    assert.equal(review.comparison.results[0].status, 'changed')
    assert.deepEqual(Object.keys(review.comparison.checks[0].fields).sort(), ['merged', 'merged_at'])
    const command = { draft: draftPr.id, keep, revision: review.revision }
    const published =
      process.env.JAGENT_KNOWLEDGE_VUE === '1'
        ? await (
            await import('../../sdk/vue/tests/knowledge-live.mjs')
          ).verifyKnowledge({ read, draft: draftPr.id, prHit, out })
        : await read('publish', command)
    assert.deepEqual(await read('publish', command), published)
    assert.equal(published.content.checks.length, 1)
    const decision = { page: published.page, purpose, ref: prHit.ref }
    const outcome = await read('decide', decision)
    assert.equal(outcome.result.value, '已合并')
    await assert.rejects(read('decide', { ...decision, purpose: '客户交付' }), /工作用途不匹配/)
    await assert.rejects(read('decide', { ...decision, knownAt: at }), /当前没有可用/)
    const alternative = await change('draft', {
      page: published.page,
      content: {
        ...prContent,
        rule: {
          ...rule,
          conditions: [{ field: 'merged', op: 'is', value: 'false' }],
        },
      },
    })
    const against = await read('review', { draft: alternative.id })
    assert(against.blockers.some((x) => x.includes('保留案例')))
    assert.equal(against.comparison.results[0].after.value, '未合并')
    await assert.rejects(change('publish', { draft: alternative.id }), /保留案例/)
    assert.equal((await read('decide', decision)).result.value, '已合并')
    mark('all-or-nothing multi-page publication and real merge time')
    const linked = await change('draft', {
      content: {
        title: pr.title,
        body: pr.html_url,
        purpose,
        citations: [{ ref: first.ref, quote: first.body.split('\n')[0].trim() }],
        links: [published.page],
      },
    })
    const blockedSet = [linked.id, alternative.id]
    const joint = await read('reviewset', { drafts: blockedSet })
    assert(joint.reviews[1].blockers.some((x) => x.includes('保留案例')))
    const atRevision = (await overview()).library.revision
    await assert.rejects(change('publishset', { drafts: blockedSet }), /保留案例/)
    assert.equal((await overview()).library.revision, atRevision)
    assert(!(await overview()).pages.some((p) => p.page === linked.page))
    await change('discard', { draft: alternative.id })
    // Move ONLY the proposed effective boundary. The input is still the same GitHub PR.
    const later = await change('draft', {
      page: published.page,
      content: {
        ...prContent,
        rule: { ...rule, yes: 'PR 已合并', from: new Date(Date.parse(pr.merged_at) + 1).toISOString() },
      },
    })
    const group = [later.id, linked.id]
    const planTogether = await read('reviewset', { drafts: group })
    assert(planTogether.reviews.every((r) => r.blockers.length === 0))
    assert.equal(planTogether.reviews[0].comparison.results[0].status, 'same')
    assert.equal(planTogether.reviews[1].draft.content.links[published.page], 2)
    await page
      .getByRole('complementary', { name: '工作空间' })
      .getByRole('button', { name: '我的员工', exact: true })
      .click()
    await click('知识库')
    await tab('待核对')
    await click('一起核对多篇')
    const picks = page.locator('.kb-card .kb-tick input')
    await picks.nth(1).check()
    const checks = page.getByRole('checkbox', { name: /已核对「/ })
    await wait(checks.first())
    assert.equal(await checks.count(), 2)
    const jointPublish = button('确认同时发布 2 篇')
    assert(await jointPublish.isDisabled())
    await checks.first().check()
    assert(await jointPublish.isDisabled())
    await checks.last().check()
    await snap('16-group-review')
    await jointPublish.click()
    await wait(button('版本历史'))
    const batchPages = await read('publishset', { drafts: group, revision: planTogether.revision })
    assert.equal(batchPages[0].at, batchPages[1].at)
    assert(!batchPages[1].stale)
    assert.equal(batchPages[1].content.links[published.page], 2)
    const related = await read('related', { query: pr.merge_commit_sha })
    assert(related.some((r) => r.page === published.page) && related.some((r) => r.page === linked.page))
    metrics.related = {
      commit: related.find((r) => r.page === published.page).reason,
      linked: related.find((r) => r.page === linked.page).reason,
    }
    assert.equal((await overview()).library.revision, planTogether.revision + 1)
    assert.equal((await read('decide', decision)).version, 1)
    const clockDraft = await change('draft', {
      content: {
        ...prContent,
        title: pr.title + ' · 合并时间核算',
        rule: { ...rule, metric: '合并时间加一小时', yes: '合并后一小时', minutes: 60 },
      },
    })
    const timing = await read('review', { draft: clockDraft.id })
    const deadline = new Date(Date.parse(pr.merged_at) + 3600000).toISOString().replace('.000Z', 'Z')
    assert.equal(timing.comparison.results[0].after.value, '合并后一小时 · ' + deadline)
    await change('discard', { draft: clockDraft.id })
    metrics.batch = {
      sameInstant: batchPages[0].at === batchPages[1].at,
      transitiveLinkVersion: 2,
      rejectedGroupRolledBack: true,
      earlierVersion: 1,
    }
    metrics.temporal = { merge: pr.merged_at, calculated: deadline }
    metrics.api = {
      url: prURL,
      merged: pr.merged,
      commit: pr.merge_commit_sha,
      rule: outcome.result.value,
      protected: true,
      vue: process.env.JAGENT_KNOWLEDGE_VUE === '1',
    }
    write()
    mark('release chronology with two independently selected sources')
    const releaseUrl = 'https://api.github.com/repos/yqc1/JAgent/releases/500617509'
    const releasePlan = await change('preview', {
      kind: 'api',
      address: releaseUrl,
      githubCli: true,
      fields: ['tag_name', 'published_at', 'target_commitish', 'html_url'],
    })
    await read('apply', { token: releasePlan.token })
    const releaseHit = (await read('search', { source: releasePlan.source }))[0]
    const release = JSON.parse(releaseHit.body)
    assert.deepEqual(Object.keys(release).sort(), [
      'html_url',
      'id',
      'published_at',
      'tag_name',
      'target_commitish',
    ])
    assert.equal(release.target_commitish, old)
    assert.equal(release.tag_name, 'v0.12.0')
    assert(Date.parse(release.published_at) < Date.parse(pr.merged_at))
    execFileSync('git', ['merge-base', '--is-ancestor', release.target_commitish, pr.merge_commit_sha], {
      windowsHide: true,
    })
    await page
      .getByRole('complementary', { name: '工作空间' })
      .getByRole('button', { name: '我的员工', exact: true })
      .click()
    await click('知识库')
    await tab('查资料')
    const pickRecord = async (row) => {
      await field('限定来源').selectOption(row.source)
      const checkbox = page.getByRole('checkbox', { name: '选取 ' + row.path, exact: false })
      await checkbox.first().check()
    }
    await pickRecord(prHit)
    await pickRecord(releaseHit)
    await wait(page.locator('.kb-basket').filter({ hasText: '已选 2' }))
    await click('仅本轮引用')
    const confirmation = page.locator('.kb-modal')
    await wait(confirmation.locator('.kb-record'))
    assert.equal(await confirmation.locator('.kb-record').count(), 2)
    await confirmation.getByRole('button', { name: '原始 JSON' }).first().click()
    const rawRead = await confirmation.locator('.kb-lines code').allTextContents()
    assert.deepEqual(JSON.parse(rawRead.join('\n')), pr)
    await confirmation.getByRole('button', { name: '查看字段' }).first().click()
    assert.equal(await confirmation.locator('.kb-record').count(), 2)
    await snap('17-release-scope')
    await click('带回会话')
    await wait(page.locator('.kb-attached'))
    await field('会话输入').fill(
      '我要给同事写一条版本说明。根据这两条记录，能否把 PR #2 的修复写进 v0.12.0 已发布内容？能否证明已经部署到了用户电脑？请对照发布时间、合并时间和提交版本，保留 UTC，分别用 [1] 和 [2] 标注依据。',
    )
    await click('运行')
    await wait(button('查看原文 2'), 135000)
    const releaseAnswer = await page.locator('.kb-answer .result-copy').last().innerText()
    assert.match(releaseAnswer, /v?0\.12\.0/)
    assert.match(releaseAnswer, /\[1\]/)
    assert.match(releaseAnswer, /\[2\]/)
    assert.match(releaseAnswer, /部署|用户电脑/)
    assert.match(releaseAnswer, /无法|不能|不可|不足|不应|没有|不包含/)
    await capture('18-release-answer')
    await click('查看原文 2')
    await wait(page.locator('.kb-modal .kb-quote').filter({ hasText: release.target_commitish }))
    await click('回到会话')
    metrics.release = {
      tag: release.tag_name,
      at: release.published_at,
      commit: release.target_commitish,
      mergedAt: pr.merged_at,
      answer: releaseAnswer,
    }
    write()
    mark('one-turn, field-limited decision based on the actual PR')
    const resolved = await read('decide', decision)
    assert.equal(resolved.version, 1)
    assert.equal(resolved.activeVersion, 2)
    assert.equal(resolved.context.purpose, purpose)
    assert.equal(resolved.context.evaluated, true)
    assert.equal(resolved.context.evidence.length, 1)
    const projection = JSON.parse(resolved.context.evidence[0].text.split('\n…\n')[0])
    assert.deepEqual(projection, { merged: pr.merged, merged_at: pr.merged_at })
    assert(!JSON.stringify(resolved.context).includes(pr.html_url))
    assert.equal(
      (await read('status', { refs: [prHit.ref], page: published.page, version: 1, activeVersion: 2 })).state,
      'current',
    )
    await click('知识库')
    await tab('Wiki')
    await field('筛选词条').fill(prContent.title)
    await page.locator('.kb-retrieval aside button').filter({ hasText: prContent.title }).first().click()
    await click('选择实际记录')
    await wait(button('按适用规则判断'))
    await click('按适用规则判断')
    await wait(button('带判断回会话'))
    assert.match(await page.locator('.kb-evaluation').innerText(), /按 v1 判断/)
    await click('带判断回会话')
    await wait(confirmation.locator('.kb-quote'))
    const summaryText = await confirmation.innerText()
    assert(summaryText.includes(pr.merged_at) && summaryText.includes(pr.merge_commit_sha))
    assert(!summaryText.includes(pr.html_url))
    assert.equal(await confirmation.getByRole('checkbox').count(), 0)
    await snap('21-decision-scope')
    await click('带回会话')
    await wait(page.locator('.kb-attached').filter({ hasText: '规则 v1' }))
    await field('会话输入').fill(
      '按本次核对结果，帮我给研发周报写一句话，注明适用规则的版本和合并时间（保留 UTC），句末标注 [1]。这个结论能否用于客户交付？',
    )
    await click('运行')
    const decisionBadge = page.locator('.kb-references').filter({ hasText: '按规则 v1' })
    await wait(decisionBadge, 135000)
    const explanation = await page.locator('.kb-answer .result-copy').last().innerText()
    assert.match(explanation, /合并/)
    assert.match(explanation, /v\s*1|版本\s*1|第\s*1\s*版/i)
    assert.doesNotMatch(explanation, /v\s*2|版本\s*2|第\s*2\s*版/i)
    assert(explanation.includes(pr.merged_at.substring(11, 19)))
    assert.match(explanation, /\[1\]/)
    assert.match(explanation, /不能|不可|无法|不能够|不适用|不应|不足|不支持|仅适用|仅能|不可以|不建议|仅限/)
    assert(!explanation.includes(release.tag_name))
    await capture('22-decision-answer')
    await decisionBadge.getByRole('button', { name: '查看原文 1' }).click()
    await wait(page.locator('.kb-modal .kb-quote').filter({ hasText: pr.merge_commit_sha }))
    await click('回到会话')
    metrics.decision = {
      purpose,
      fields: Object.keys(projection),
      active: resolved.activeVersion,
      applied: resolved.version,
      explanation,
    }
    write()
    mark('stale publication, rollback, cancellation and removal')
    const asEditable = (c) => ({ ...c, links: Object.keys(c.links), caseRevision: '' })
    const oldRevision = (await overview()).library.revision
    const update = await change('draft', {
      page: latest.page,
      content: { ...asEditable(latest.content), body: first.body },
    })
    await assert.rejects(
      read('publish', { revision: oldRevision, draft: update.id }),
      /已变化|过期|已改变|已更新/,
    )
    const third = await change('publish', { draft: update.id })
    assert.equal(third.version, 3)
    const back = await change('rollback', { page: third.page, version: 2 })
    const fourth = await change('publish', { draft: back.id })
    assert.equal(fourth.version, 4)
    assert.equal(fourth.content.body, latest.content.body)
    assert.equal(fourth.content.notes, latest.content.notes)
    assert.equal(fourth.content.restored, 2)
    assert.equal(
      (await read('status', { refs: [first.ref], page: latest.page, version: latest.version })).state,
      'changed',
    )
    assert.equal((await read('history', { page: third.page })).length, 4)
    const obsolete = await change('rollback', { page: third.page, version: 1 })
    await assert.rejects(change('publish', { draft: obsolete.id }), /依据/)
    await change('discard', { draft: obsolete.id })
    await change('source', { source: title.source, action: 'revoke', confirm: true })
    assert.equal((await graphAt(pr.merged_at, at)).facts.length, 0)
    await assert.rejects(read('read', { ref: title.ref }), /撤权/)
    await change('source', { source: prHit.source, action: 'revoke', confirm: true })
    assert.equal((await read('search', { source: prHit.source })).length, 0)
    await assert.rejects(read('decide', decision), /当前没有可用/)
    const removal = await read('removal', { source: prHit.source })
    assert.equal(removal.pages, 2)
    assert.equal(removal.revisions, 3)
    metrics.removal = removal
    await click('知识库')
    await tab('数据源')
    const removedRow = page.locator('.kb-source').filter({ hasText: prURL.replace('https://', '') })
    await wait(removedRow)
    assert((await removedRow.innerText()).includes('已撤权'))
    await removedRow.getByRole('button', { name: '删除来源' }).click()
    await wait(button('确认彻底删除'))
    assert.match(await page.locator('.kb-modal').innerText(), /完整词条\s*2\s*篇.*修订版本共\s*3/)
    await snap('29-removal-review')
    await click('取消')
    assert((await overview()).sources.some((s) => s.id === prHit.source))
    await removedRow.getByRole('button', { name: '删除来源' }).click()
    await click('确认彻底删除')
    await removedRow.waitFor({ state: 'detached' })
    await assert.rejects(read('read', { ref: prHit.ref }), /撤权/)
    assert(!(await overview()).sources.some((s) => s.id === prHit.source))
    metrics.safety = { revoke: true, delete: true, staleBlocked: true, rollback: fourth.version }
    write()
  }
  metrics.passed = true
  write()
  mark('verified')
} catch (error) {
  console.error(
    'Failure at ' +
      phase +
      ': ' +
      String(error?.message ?? 'unknown')
        .slice(0, 460)
        .replace(/sk-[\w-]{14,}/gi, '[redacted]'),
  )
  if (ui && !['startup', 'GitHub CLI sign in', 'DeepSeek connection'].includes(phase)) {
    await capture('failure').catch(() => {})
    const banners = await ui.page
      .locator('.kb-banner,.toaster')
      .allTextContents()
      .catch(() => [])
    console.log(
      'Banners',
      banners.map((t) => t.substring(0, 150)),
    )
  }
  metrics.failed = phase
  write()
  process.exitCode = 1
} finally {
  try {
    await ui?.close()
  } finally {
    tmp.close()
  }
}
