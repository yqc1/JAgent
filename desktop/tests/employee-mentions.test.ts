import assert from 'node:assert/strict'
import test from 'node:test'
import { draftEmployees, employeeRoute, type Roster } from '../shared/employee-route.ts'
import { mentionChoices } from '../src/employee-mentions.ts'

function employee(name: string, automatic = true, active = true) {
  return { name, id: name, duty: '核对', rules: '', automatic, active }
}
const weekly = employee('周报')
const editor = employee('周报 编辑', false)
const audit = employee('审校员')
const paused = employee('已停用', true, false)
const team: Roster = {
  damaged: false,
  people: [weekly, editor, audit, paused, employee('甲'), employee('乙')],
  entries: [{ id: 'web', name: '网页查询', duty: '只查', mode: 'read', automatic: true, mapping: [] }],
}
const options = { auto: true, solo: false, allowModel: false }

test('full-width local names and mixed punctuation narrow the same employee set', () => {
  for (const text of ['＠周报，＠审校员，整理周报', '请交给 ＠周报 @审校员 整理周报']) {
    assert.deepEqual(employeeRoute(team, text, options), {
      kind: 'model',
      staff: [weekly, audit],
      solo: false,
    })
    assert.deepEqual(
      draftEmployees(team, text)?.map((tag) => tag.person),
      [weekly, audit],
    )
  }
  assert.deepEqual(mentionChoices(team, { text: '＠校' }, 2)?.choices, [audit])
  assert.equal(employeeRoute(team, '＠网页查询，查订单', options).kind, 'web')
  assert.equal(employeeRoute(team, '＠周报，＠网页查询，查订单', options).kind, 'check')
  assert.deepEqual(employeeRoute(team, '发到 a＠b.c', options), { kind: 'model', staff: [], solo: false })
})

test('each draft remembers the selected identity across edits and a same-name replacement', () => {
  const text = '@周报，＠审校员，核实合并状态'
  const employees = draftEmployees(team, text)
  const replacement = { ...audit, id: 'replacement' }
  for (const next of [
    replacement,
    { ...audit, duty: '新任务' },
    { ...audit, rules: '新要求' },
    { ...audit, name: '新名字' },
  ]) {
    const roster = { ...team, people: [weekly, next] }
    const edited = draftEmployees(roster, text + '。', { text, employees })
    assert.deepEqual(
      edited?.map((tag) => tag.person),
      [weekly, audit],
    )
    const route = employeeRoute(roster, text, { ...options, allowModel: true, employees: edited })
    assert(route.kind === 'check' && route.reason === 'changed' && !route.allowModel)
    const prior = { text: text + '。', employees: edited }
    assert.deepEqual(
      draftEmployees(roster, '@周报，@', prior)?.map((tag) => tag.person),
      [weekly],
    )
    assert.deepEqual(
      draftEmployees(roster, '@周报，核对', prior)?.map((tag) => tag.person),
      [weekly],
    )
    assert.equal(draftEmployees(roster, '仅核对', prior), undefined)
  }
})

test('editing the greeting does not rebind a replaced employee or select a name inside the task', () => {
  const roster = { ...team, people: [{ ...weekly, id: 'new' }, audit] }
  const body = '核对正文里“＠周报”的意见，保留缩进。'
  const text = '@周报，＠审校员，' + body
  let draft = { text, employees: draftEmployees(team, text) }
  for (const prefix of ['这次', '这次交', '这次交给', '  请交给 ', '']) {
    const value = prefix + text
    draft = { text: value, employees: draftEmployees(roster, value, draft) }
    const route = employeeRoute(roster, value, { ...options, employees: draft.employees })
    assert(route.kind === 'check' && route.changed)
    const { start, end } = route.changed
    assert.equal(value.slice(start, end), '@周报，')
    const removed = value.slice(0, start) + value.slice(end)
    assert.equal(removed, prefix + '＠审校员，' + body)
    if (!prefix) {
      const recipients = draftEmployees(roster, removed, draft)
      assert.deepEqual(employeeRoute(roster, removed, { ...options, employees: recipients }), {
        kind: 'model',
        staff: [audit],
        solo: false,
      })
    }
  }
  for (const original of ['@周报，', '@周报，  ' + body, '＠周报，' + body]) {
    const selected = draftEmployees(team, original)![0]
    assert.equal(original.slice(selected.end), original.slice(4))
  }
})

test('direct and inline addressing preserve the prose, greeting and exact recipient identities', () => {
  const text = ' 编辑上周简报\n核对进度。  '
  const first = mentionChoices(team, { text })!.insert(weekly)!
  assert.equal(first.text, '@周报，' + text)
  const combined = mentionChoices(team, first)!.insert(editor)!
  assert.equal(combined.text, '@周报， @周报 编辑，编辑上周简报\n核对进度。  ')
  assert.deepEqual(employeeRoute(team, combined.text, options), {
    kind: 'model',
    staff: [weekly, editor],
    solo: false,
  })
  const before = '麻烦交给 @周报 编辑、@校'
  const fromTyped = mentionChoices(team, { text: before + text }, before.length)!
  assert.deepEqual(fromTyped.choices, [audit])
  const edit = fromTyped.insert(audit)!
  assert.equal(edit.text, '麻烦交给 @周报 编辑、@审校员，' + text)
  assert.equal(edit.text.slice(edit.cursor), text)
  assert.deepEqual(mentionChoices(team, { text: '@周报' }, 3)?.choices, [weekly, editor])
  assert.equal(mentionChoices(team, { text: '@周报' })?.insert(audit)?.text, '@周报，@审校员，')
})

test('no address completion in prose, nonlocal instructions, disabled profiles or damaged directories', () => {
  for (const text of [
    '发邮件 a@',
    '问问 @',
    '请交给 @周报 写给 @',
    '@网页查询 @',
    '@已停用 @',
    '@不存在 @',
  ]) {
    assert.equal(mentionChoices(team, { text }, text.length), undefined, text)
  }
  assert(!mentionChoices(team, { text: '@网页查询 订单' }))
  assert(!mentionChoices(team, { text: '请先核实', localOnly: true }))
  assert(!mentionChoices({ ...team, damaged: true }, { text: '' }))
  assert(!mentionChoices(team, { text: '@周报，核对' })?.insert(weekly))
  assert(!mentionChoices(team, { text: '资料' })?.insert(paused))
  assert(
    !mentionChoices({ ...team, people: [...team.people, employee('周报')] }, { text: '' })?.insert(weekly),
  )
  assert(!mentionChoices(team, { text: '@周报 @审校员 @甲 @乙 核对' }))
  assert(!mentionChoices(team, { text: '字'.repeat(127999) })?.insert(weekly))
  assert(!mentionChoices(team, { text: '查询 @网页查询 的结果' })?.insert(weekly))
})

test('just a local address cannot launch paid work, web tasks and solo mode retain their own routes', () => {
  const blank = employeeRoute(team, '@周报，@审校员，  ', options)
  assert(blank.kind === 'check' && blank.reason === 'task' && !blank.allowModel)
  for (const flags of [
    { auto: false },
    { solo: true },
    { allowModel: true },
    { solo: true, allowModel: true },
  ]) {
    const bare = employeeRoute(team, '@周报，', { ...options, ...flags })
    assert(bare.kind === 'check' && !bare.allowModel)
  }
  assert.equal(employeeRoute(team, '@网页查询', options).kind, 'web')
  for (const selection of [{ auto: false }, { solo: true }, { localOnly: true }]) {
    assert.equal(employeeRoute(team, '@周报，核实', { ...options, ...selection }).kind, 'check')
  }
})
