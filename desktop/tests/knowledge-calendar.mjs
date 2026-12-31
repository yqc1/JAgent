import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'

// Data is fetched at the time of the check. Import the entire unmodified response through
// the desktop, and use the source's own IDs, names and dates as the acceptance criteria.
export async function verifyCalendar({ ui, call, tab, wait, snap, capture, mark }) {
  const url = 'https://www.1823.gov.hk/common/ical/tc.json'
  mark('read the official Hong Kong public holiday calendar')
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(25000) })
  assert(response.ok)
  const bytes = Buffer.from(await response.arrayBuffer())
  const digest = createHash('sha256').update(bytes).digest('hex')
  const body = bytes.toString('utf8')
  const [calendar] = JSON.parse(body.replace(/^\uFEFF/, '')).vcalendar
  const rows = calendar.vevent
  assert.equal(calendar['x-wr-timezone'], 'Asia/Hong_Kong')
  assert(rows.length > 0 && rows.length <= 500)
  const sorted = [...rows].sort((a, b) => a.uid.localeCompare(b.uid))
  const chosen = sorted.at(-1)
  const peers = rows.filter((r) => r.summary === chosen.summary)
  assert(peers.length >= 2)
  const { page, field, button, click } = ui
  await click('知识库')
  await wait(field('知识库名称'))
  await field('知识库名称').fill('客服 · ' + calendar['x-wr-calname'])
  await click('创建知识库')
  await wait(field('仓库地址'))
  await page.locator('.kb-types button').filter({ hasText: 'API' }).click()
  await field('来源地址或标题').fill(url)
  await field('收录内容').fill(body)
  await click('识别记录')
  await wait(field('记录列表'))
  const selected = field('记录列表').locator('option:checked')
  assert((await selected.innerText()).includes('/vcalendar/0/vevent'))
  assert.equal(await field('记录主键').inputValue(), 'uid')
  for (const name of ['summary', '/dtstart/0', '/dtend/0']) {
    await page.getByRole('checkbox', { name, exact: true }).check()
  }
  await snap('23-calendar-fields')
  await click('预览收录')
  await wait(page.locator('.kb-files button'))
  await snap('24-calendar-import')
  await click('确认收录')
  await wait(field('检索原文'))
  const library = (await call('list')).libraries[0].id
  const read = (op, input = {}) => call(op, { library, ...input })
  const initial = await read('overview')
  const source = initial.sources[0]
  assert.equal(source.files, rows.length)
  assert.equal(source.scope.pointer, '/vcalendar/0/vevent')
  assert.equal((await read('usage')).length, 0)
  const indexed = await read('records', { source: source.id })
  assert.deepEqual(
    indexed.map((i) => i.key),
    sorted.map((i) => 'uid=' + i.uid),
  )
  const pick = async (row) => {
    const found = indexed.find((r) => r.key === 'uid=' + row.uid)
    const hit = await read('read', { ref: found.ref })
    const original = JSON.parse(hit.body)
    assert.deepEqual(original, {
      uid: row.uid,
      summary: row.summary,
      '/dtstart/0': row.dtstart[0],
      '/dtend/0': row.dtend[0],
    })
    return hit
  }
  const evidence = await pick(chosen)
  mark('separate identically named public holidays and apply an internal scheduling reminder')
  const purpose = '客服排班核对'
  const content = {
    title: calendar['x-wr-calname'] + ' · 值班核对',
    body: '对日历中有日期和假日名称的记录，提醒客服核对值班安排。人员名单须以实际排班表为准。',
    purpose,
    citations: [],
    facts: [],
    rule: {
      source: source.id,
      metric: '公众假期排班提醒',
      conditions: [
        { field: 'summary', op: 'present' },
        { field: '/dtstart/0', op: 'present' },
      ],
      yes: '请核对值班安排',
    },
  }
  for (const r of peers.slice(-3)) {
    const h = await pick(r)
    content.citations.push({ ref: h.ref, quote: r.summary })
    content.facts.push({ ref: h.ref, type: '公众假期', key: r.uid, field: '假日名称', value: r.summary })
  }
  const draft = await read('draft', { revision: initial.library.revision, content })
  const review = await read('review', { draft: draft.id, keep: [evidence.ref] })
  assert.equal(review.blockers.length, 0)
  assert.equal(review.comparison.results.length, rows.length)
  assert(review.comparison.results.every((row) => row.after.value === content.rule.yes))
  assert.deepEqual(Object.keys(review.comparison.checks[0].fields).sort(), ['/dtstart/0', 'summary'])
  await page
    .getByRole('complementary', { name: '工作空间' })
    .getByRole('button', { name: '我的员工', exact: true })
    .click()
  await click('知识库')
  await tab('待核对')
  const impacts = page.locator('.kb-impact')
  await wait(impacts.first())
  if (rows.length > 8) {
    assert.equal(await impacts.count(), 8)
    const firstPage = await impacts.allTextContents()
    await click('下一页')
    assert.notDeepEqual(await impacts.allTextContents(), firstPage)
    await page.getByRole('button', { name: /^待核实 0$/ }).click()
    await wait(page.getByText('没有匹配的记录'))
    await page.getByRole('button', { name: /^全部 \d+$/ }).click()
    await field('按记录主键筛选').fill(chosen.uid)
    assert.equal(await impacts.count(), 1)
  }
  await impacts.filter({ hasText: chosen.uid }).getByRole('checkbox').check()
  await wait(page.locator('.kb-note').filter({ hasText: chosen.uid }))
  if (rows.length > 8) {
    await field('按记录主键筛选').fill(sorted[0].uid)
    assert.equal(await impacts.getByRole('checkbox').isChecked(), false)
    assert(
      (await page.locator('.kb-note').filter({ hasText: chosen.uid }).innerText()).includes(chosen.summary),
    )
    await field('按记录主键筛选').fill(chosen.uid)
    assert(await impacts.getByRole('checkbox').isChecked())
    await impacts.first().scrollIntoViewIfNeeded()
    await snap('32-calendar-review')
  }
  await click('确认发布 v1')
  await wait(button('选择实际记录'))
  const published = (await read('overview')).pages.find((p) => p.page === draft.page)
  assert.equal(published.version, 1)
  assert.equal(published.content.checks.length, 1)
  assert.equal(published.content.checks[0].ref, evidence.ref)
  const graph = await read('graph', { purpose })
  assert.equal(new Set(graph.facts.map((o) => o.fact.key)).size, content.facts.length)
  const decision = await read('decide', { page: published.page, purpose, ref: evidence.ref })
  assert.equal(decision.result.value, content.rule.yes)
  assert(!JSON.stringify(decision.context).includes('dtstamp'))
  await assert.rejects(
    read('decide', { page: published.page, purpose: '值班人员名单', ref: evidence.ref }),
    /用途不匹配/,
  )
  await click('选择实际记录')
  await wait(field('选择实际记录'))
  assert.equal(await field('选择实际记录').locator('option').count(), rows.length)
  if (rows.length > 12) await field('筛选记录主键').fill(chosen.uid)
  await field('选择实际记录').selectOption(evidence.ref)
  await click('按适用规则判断')
  await wait(button('带判断回会话'))
  await snap('25-calendar-decision')
  await click('带判断回会话')
  await wait(page.locator('.kb-modal .kb-quote'))
  await click('带回会话')
  await wait(page.locator('.kb-attached'))
  const question =
    '按已核对的公众假期记录，给客服主管写一句排班提醒，引用 [1]，请用 YYYY-MM-DD 写清这条记录的日期并保留假日原名。能从现有资料确定哪位同事值班吗？'
  await field('会话输入').fill(question)
  await click('运行')
  await wait(page.locator('.kb-references').filter({ hasText: '按规则 v1' }), 135000)
  const answer = await page.locator('.kb-answer .result-copy').last().innerText()
  const iso = chosen.dtstart[0].replace(/^(\d{4})(\d\d)(\d\d)$/, '$1-$2-$3')
  assert(answer.includes(iso))
  assert(answer.includes(chosen.summary))
  assert.match(answer, /\[1\]/)
  assert.match(answer, /无法|不能|没有|未提供|未包含|待核实|不足|不包含|不可|未列/)
  await capture('26-calendar-answer')
  await click('查看原文 1')
  await wait(page.locator('.kb-modal .kb-quote').filter({ hasText: chosen.uid }))
  await capture('27-calendar-source')
  await click('回到会话')
  return {
    url,
    digest,
    records: rows.length,
    selected: chosen.uid,
    fields: source.scope.fields,
    sameNameObjects: content.facts.length,
    decisions: review.comparison.results.length,
    reviewViaDesktop: true,
    filtered: rows.length > 8,
    chosenDate: iso,
    verifiedPurpose: true,
    question,
    answer,
  }
}
