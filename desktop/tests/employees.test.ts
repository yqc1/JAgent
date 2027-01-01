import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { assignmentFor, validateEmployee, type Employee } from '../shared/employees.ts'
import { employeeRoute, protectDraft, staffingHint } from '../shared/employee-route.ts'
import { inspectLegacy } from '../shared/employee-import.ts'
import { route } from '../../sdk/shared/routes.ts'
import type { WebEmployee } from '../shared/web-employee.ts'

const weekly: Employee = validateEmployee({
  id: randomUUID(),
  name: '周报助理',
  duty: '仅整理资料',
  rules: '缺少日期标明待确认',
  automatic: true,
  active: true,
})
const budget: Employee = { ...weekly, id: randomUUID(), name: '预算专员', automatic: false }
const form: WebEmployee = {
  id: randomUUID(),
  name: '登记助理',
  duty: '登记客户',
  automatic: true,
  mode: 'fill',
  mapping: [],
  target: {
    start: 'https://example.com/',
    fingerprint: 'a'.repeat(64),
    fields: [{ label: '客户名称', type: 'text' }],
  },
}
const roster = { entries: [form], people: [weekly, budget], damaged: false }
const options = { auto: true, solo: false, allowModel: false }

test('ordinary drafts describe only available employees and respect the attached knowledge scope', () => {
  const ready = { auto: true, collaboration: true, web: true }
  const staff = { people: [weekly], entries: [], damaged: false }
  assert.equal(staffingHint(staff, ready), '主 Agent 按需分工')
  assert.match(staffingHint({ ...staff, people: [budget] }, ready), /点名/)
  assert.match(staffingHint({ ...staff, people: [{ ...weekly, active: false }] }, ready), /没有可参与/)
  assert.match(staffingHint(staff, { ...ready, auto: false }), /已关闭/)
  assert.match(staffingHint(staff, { ...ready, knowledge: 'main' }), /仅供主 Agent/)
  assert.match(staffingHint(staff, { ...ready, knowledge: 'granted' }), /仅|限已授权/)
  const browser = { ...staff, people: [], entries: [form] }
  assert.match(staffingHint(browser, ready), /按需分工/)
  assert.match(staffingHint(browser, { ...ready, web: false }), /没有可参与/)
  assert.match(staffingHint({ ...staff, damaged: true }, ready), /检查员工档案/)
})
test('name and duty validation never imports capability flags or arbitrary fields', () => {
  assert.deepEqual(validateEmployee({ ...weekly, tools: ['fs'], model: 'other' } as Employee), weekly)
  assert.throws(() => validateEmployee({ ...weekly, active: 1 as unknown as boolean }))
  assert.throws(() => validateEmployee({ ...weekly, name: '主 Agent' }))
  assert.throws(() => validateEmployee({ ...weekly, name: 'A\u0085B' }))
  assert.throws(() => validateEmployee({ ...weekly, automatic: 'on' as unknown as boolean }))
  assert.throws(() => validateEmployee({ ...weekly, rules: 'a'.repeat(1601) }))
  assert.deepEqual(assignmentFor(weekly), {
    id: weekly.id,
    name: weekly.name,
    brief: weekly.duty + '\n' + weekly.rules,
  })
})
test('only an explicit address constrains delegation, never a word, quoted instruction or role name', () => {
  for (const task of [
    '整理一下这周的进展',
    '周报',
    '预算专员',
    '周报助理在吗',
    '周报不是本周的任务',
    '登记客户',
    'Git 日报是什么？',
    '继续刚才那一步',
    '不用派人，自己做',
    '【周报】不是任务',
    '告诉我登记客户需要带哪些资料？',
  ]) {
    assert.deepEqual(employeeRoute(roster, task, options), { kind: 'model', staff: [], solo: false }, task)
  }
  for (const [task, staff] of [
    ['@预算专员 核对条目', [budget]],
    ['@周报助理 @预算专员 核对条目', [weekly, budget]],
  ] as const)
    assert.deepEqual(employeeRoute(roster, task, options), { kind: 'model', staff, solo: false })
  assert.equal(employeeRoute(roster, '@登记助理 输入资料', options).kind, 'web')
  assert.equal(employeeRoute(roster, '@登记助理 输入资料', { ...options, solo: true }).kind, 'check')
  assert.equal(employeeRoute(roster, '@预算专员 核对条目', { ...options, auto: false }).kind, 'check')
  assert.deepEqual(employeeRoute(roster, '周报', { ...options, solo: true }), {
    kind: 'model',
    staff: [],
    solo: true,
  })
})
test('web operations cannot silently fall through to the provider on a partial command', () => {
  assert.equal(employeeRoute(roster, '请帮我登记客户：客户名称：周报公司', options).kind, 'check')
  assert.equal(employeeRoute(roster, '登记资料\n客户名称：某公司', options).kind, 'check')
  assert.equal(employeeRoute(roster, '@已停用员工 预算资料', options).kind, 'check')
  assert.equal(employeeRoute({ ...roster, damaged: true }, '暂存', options).kind, 'check')
  assert.equal(
    employeeRoute(roster, '登记资料\n客户名称：某公司', { ...options, allowModel: true }).kind,
    'model',
  )
  assert.equal(employeeRoute(undefined, '登记客户', options).kind, 'model')
})
test('website onboarding can infer read, fill or transfer without navigating or storing signed URLs', () => {
  const tests = [
    [
      '创建一个网页员工，统计订单日报 https://orders.example.com',
      'read',
      { source: 'https://orders.example.com/' },
    ],
    [
      '请帮我创建一位网页员工，登记客户 https://crm.example.com/',
      'fill',
      { target: 'https://crm.example.com/' },
    ],
    [
      '帮我建个网页员工，从 https://erp.example.com 转填到 https://crm.example.com',
      'transfer',
      { source: 'https://erp.example.com/', target: 'https://crm.example.com/' },
    ],
    ['我每天在订单系统查日报，帮我创建一个员工 https://erp.example.com/?token=test', 'read', {}],
  ] as const
  for (const [task, mode, addresses] of tests) {
    const result = employeeRoute(roster, task, options)
    assert(result.kind === 'web', task)
    assert.deepEqual(result.setup, { mode, addresses })
  }
})
test('only validated per-turn employee briefs may cross the shared SDK bridge', () => {
  const base = { worker: 'assistant', task: '请复核', autoTeam: true }
  const staff = [assignmentFor(weekly)]
  assert.deepEqual(route('start', { ...base, employees: staff })[1], {
    ...base,
    session: undefined,
    employees: staff,
  })
  assert.throws(() => route('start', { ...base, autoTeam: false, employees: staff }))
  assert.throws(() => route('start', { ...base, employees: [{ ...staff[0], tools: ['write'] }] }))
  assert.throws(() => route('start', { ...base, employees: [] }))
  for (const row of [
    { ...staff[0], id: 'not_uuid' },
    { ...staff[0], name: '周\u200d报' },
    { ...staff[0], name: '\u0080' },
  ])
    assert.throws(() => route('start', { ...base, employees: [row] }))
  assert.throws(() => route('start', { ...base, employees: [staff[0], staff[0]] }))
  assert.throws(() =>
    route('start', {
      ...base,
      employees: [staff[0], { ...staff[0], id: randomUUID(), name: ' ' + staff[0].name }],
    }),
  )
})

test('local business data stays local across punctuation, missing recipes and damaged storage', () => {
  for (const task of [
    '登记资料，客户名称：样例商户',
    '登记资料：客户名称：样例商户',
    '我想登记客户，客户名称：样例商户',
    '整理周报，客户名称：样例商户',
  ]) {
    assert.equal(employeeRoute(roster, task, options).kind, 'check')
    assert.deepEqual(employeeRoute(roster, task, { ...options, allowModel: true }), {
      kind: 'model',
      staff: [],
      solo: true,
    })
  }
  assert.equal(
    employeeRoute(roster, '我要创建一个网页员工，使用 https://example.com/?token=sample', options).kind,
    'web',
  )
  assert.equal(employeeRoute(roster, '请参考 https://example.com/session/sample', options).kind, 'check')
  assert.equal(employeeRoute({ ...roster, damaged: true }, '这次自己做', options).kind, 'check')
  assert.equal(
    employeeRoute({ ...roster, entries: [] }, '登记客户\n客户名称：样例商户', { ...options, localOnly: true })
      .kind,
    'check',
  )
})
test('resolve whole names before activation or fallback, independent of directory order', () => {
  const long = { ...weekly, id: randomUUID(), name: '周报助理 北京' }
  for (const people of [
    [weekly, long],
    [long, weekly],
  ]) {
    assert.deepEqual(employeeRoute({ ...roster, people }, '请 @周报助理 北京 审阅', options), {
      kind: 'model',
      staff: [long],
      solo: false,
    })
    assert.deepEqual(employeeRoute({ ...roster, people }, '@周报助理 北京 @周报助理 审阅', options), {
      kind: 'model',
      staff: [long, weekly],
      solo: false,
    })
    const inactive = people.map((e) => (e === long ? { ...e, active: false } : e))
    assert.equal(employeeRoute({ ...roster, people: inactive }, '@周报助理 北京 审阅', options).kind, 'check')
  }
  assert.equal(employeeRoute(roster, '请 @旧员工 整理周报', options).kind, 'check')
  const short = { ...form, name: weekly.name }
  const r = { entries: [short], people: [long], damaged: false }
  assert.deepEqual(employeeRoute(r, '@周报助理 北京 审阅', options), {
    kind: 'model',
    staff: [long],
    solo: false,
  })
  assert.equal(employeeRoute(r, '请 @周报助理 北京 @周报助理 审阅', options).kind, 'check')
})

test('pasted login details and signed links can never opt into a provider request', () => {
  for (const text of [
    '帮我建个周报助理，登录账号为示例，密码为假数据',
    '请给我建个周报助理，用我的账号登录',
    '帮我创建一个网页员工，验证码为假数据',
    '给我添加个专员，密码是示例',
    '请帮我看看订单系统 https://crm.example.invalid/orders;jsessionid=DEMO',
    '查看 https://crm.example.invalid/?session_id=DEMO',
    '查看 https://crm.example.invalid/?key=DEMO',
    '查看 https://crm.example.invalid/?id=2&sig=DEMO',
    '查看 https://crm.example.invalid/?%6bey=DEMO',
    ...[',', ';', '，', '；', ' '].map((sep) =>
      ['请检查 CRM 网址:https://crm.example.invalid', '账号:DEMO', '密码:FAKE'].join(sep),
    ),
    '请检查 CRM 网址:https://crm.example.invalid;password:DEMO',
    '请检查 CRM 网址:https://crm.example.invalid,账号:DEMO,密码 FAKE',
    '请检查 CRM 网址:https://crm.example.invalid,"密码":"FAKE"',
    '@周报助理 https://crm.example.invalid/?refresh_token=DEMO',
    '查看 https://crm.example.invalid/log#id_token=DEMO',
    '查看 https://crm.example.invalid/log?auth-token=DEMO',
    '查看 https://crm.example.invalid/log?%61uth%5Ftoken=DEMO',
    '查看 https://crm.example.invalid/session-id/DEMO',
    '请查看 crm.example.invalid/desk;jsessionid=DEMO',
    '请查看 oa:443/desk?session_id=DEMO',
    'sk-' + 'x'.repeat(30),
  ]) {
    for (const directory of [roster, { ...roster, people: [], entries: [] }]) {
      const route = employeeRoute(directory, text, { ...options, allowModel: true })
      assert(route.kind === 'check' && !route.allowModel, text)
      assert(protectDraft(route), text)
    }
  }
})

test('form data stays private even in a mention or a draft predating the recipe', () => {
  const empty = { ...roster, entries: [] }
  const task = '登记客户\n客户名称：样例商户'
  assert.equal(employeeRoute(empty, task, options).kind, 'model')
  for (const text of [task, '@周报助理 客户名称：样例商户', '请 @旧员工 客户名称：样例商户']) {
    const localOnly = protectDraft(employeeRoute(roster, text, options))
    assert(localOnly)
    assert.equal(employeeRoute(empty, text, { ...options, localOnly }).kind, 'check')
  }
  assert.equal(protectDraft(employeeRoute(roster, '@周报', options)), false)
})

test('the four employee limit applies only to named recipients and a draft stays editable', () => {
  const people = ['周报', '预算', '财务', '会议', '风险'].map((t) => ({
    ...weekly,
    id: randomUUID(),
    name: t + '助理',
  }))
  const r = { ...roster, people }
  assert.deepEqual(employeeRoute(r, '整理周报预算财务会议风险', options), {
    kind: 'model',
    staff: [],
    solo: false,
  })
  const full = employeeRoute(r, '@周报助理 @预算助理 @财务助理 @会议助理 @风险助理 整理', options)
  assert(full.kind === 'check' && full.reason === 'capacity')
  const localOnly = protectDraft(full)
  assert(!localOnly)
  const four = employeeRoute(r, '@周报助理 @预算助理 @财务助理 @会议助理 整理', { ...options, localOnly })
  assert(four.kind === 'model' && four.staff.length === 4)
  const one = employeeRoute(r, '@周报助理 只核对周报', { ...options, localOnly })
  assert(one.kind === 'model' && one.staff.length === 1)
})

test('desktop routes employee management to the main tool even with matching, disabled or overlapping roles', () => {
  const hr = options
  const existing = {
    ...roster,
    people: [...roster.people, { ...weekly, id: randomUUID(), name: '原有员工' }],
  }
  for (const task of [
    '看下我的 Git 提交，每天帮我整理日报，这个帮我创建一个员工吧',
    '帮我建个 Git 日报助理，不要遗漏未处理事项',
    '帮我建个 Git 日报助理，整理日报，不用联网',
    '帮我创建一个 Git 日报助理，不要访问网页，只用本地记录',
    '我每天整理周报，这个帮我建个员工吧',
    '请创建一个预算助理',
  ]) {
    const route = employeeRoute(existing, task, hr)
    assert(route.kind === 'model' && route.staff.length === 0 && !protectDraft(route), task)
  }
  for (const task of [
    '请告诉我目前有哪些员工负责 Git 日报',
    '我的员工里有谁能整理周报？',
    '不要帮我创建日报助理',
    '不用创建预算专员',
    '请停用周报助理',
    '如何创建周报助理？',
    '我只是问如何创建网页员工？',
  ])
    assert.deepEqual(employeeRoute(existing, task, hr), { kind: 'model', staff: [], solo: false }, task)
  for (const task of [
    '帮我创建一个员工，密码：示例',
    '帮我创建周报助理，客户名称：保密',
    '帮我创建日报助理，账号为测试',
    '系统账号先记录，帮我新建，一位助理',
    '帮我创建日报助理，账户是测试',
  ]) {
    assert.equal(employeeRoute(existing, task, hr).kind, 'check', task)
  }
  assert.equal(employeeRoute(existing, '帮我创建网页员工', hr).kind, 'web')
  assert.equal(
    employeeRoute(existing, '给我建个网页员工 https://crm.example.invalid/,账号:DEMO,密码:FAKE', hr).kind,
    'check',
  )
  assert.equal(employeeRoute(existing, '帮我创建周报助理', { ...hr, localOnly: true }).kind, 'check')
  assert.deepEqual(employeeRoute(existing, '整理周报，不要遗漏待办', hr), {
    kind: 'model',
    staff: [],
    solo: false,
  })
})

test('file work respects explicit mentions even when an action or filename resembles a staff request', () => {
  const hr = options
  const git = { ...weekly, name: 'Git 日报助理' }
  const team = { ...roster, people: [git, budget] }
  const off = { ...team, people: [{ ...git, active: false }, budget] }
  for (const task of [
    '新建日报.md，再编辑第一行',
    '查看员工手册.md，列出关键条款',
    '生成原始数据，交给编辑组后期处理',
    '查看本周 Git 提交',
    '新建日报.md，再修改第一行',
  ]) {
    const named = '请 @Git 日报助理 ' + task
    const expected = { kind: 'model', staff: [git], solo: false }
    assert.deepEqual(employeeRoute(team, named, hr), expected, task)
    assert.deepEqual(employeeRoute(team, '整理 Git 日报，' + task, hr), { ...expected, staff: [] }, task)
    assert.equal(employeeRoute(off, named, hr).kind, 'check', task)
    assert.equal(employeeRoute(team, named, { ...hr, auto: false }).kind, 'check', task)
    assert.equal(employeeRoute(off, '@预算专员 @Git 日报助理 ' + task, hr).kind, 'check', task)
  }
  assert.equal(employeeRoute(team, '请 @Git 日报助理 查看员工手册.md，客户名称：示例', hr).kind, 'check')
  assert.equal(employeeRoute(team, '请 @Git 日报助理 查看员工手册.md，密码：示例', hr).kind, 'check')
})

test('business names are not instructions to open a browser or create a colleague', () => {
  const hr = options
  for (const name of ['CRM 专员', 'ERP 助理', '业务系统顾问', '网页编辑', '电商网站专员']) {
    const person = { ...weekly, name }
    const team = { ...roster, people: [person, budget] }
    for (const instruction of [
      '新建日报.md，再编辑第一行',
      '生成原始数据，交给编辑组后期处理',
      '新建 CRM 日报.md，再编辑第一行',
      '生成 CRM 原始数据，交给编辑组后期处理',
      '生成 ERP 数据后再编辑',
      '新建 CRM 员工手册.md',
      '新建 CRM 员工文档.txt',
      '生成 ERP 专员名单.csv',
    ]) {
      for (const prefix of ['请 @' + name + ' ', '只派给 @' + name + ' @' + name + ' ']) {
        const task = prefix + instruction
        assert.deepEqual(employeeRoute(team, task, hr), { kind: 'model', staff: [person], solo: false }, task)
        assert.equal(employeeRoute(team, task, { ...hr, auto: false }).kind, 'check', task)
      }
    }
    const ask = (body: string) => employeeRoute(team, '请 @' + name + ' ' + body, hr)
    assert.equal(ask('帮我创建一个网页员工').kind, 'web')
    assert.equal(ask('帮我创建一个网页员工去访问crm.example.invalid').kind, 'web')
    assert.equal(ask('创建一个员工 https://crm.example.invalid').kind, 'web')
    assert.equal(ask('新建日报.md，客户名称：测试').kind, 'check')
    assert.equal(ask('请创建一位周报助理').kind, 'model')
    assert.equal(ask('帮我建个周报助理吧').kind, 'model')
    assert.equal(ask('麻烦帮我创建一位预算助理').kind, 'model')
    assert.equal(ask('请帮我创建一位文字编辑呢').kind, 'model')
    assert.equal(ask('请帮我创建一位文字编辑出来吧').kind, 'model')
    assert.equal(ask('新建 CRM 员工手册.md，登录密码：示例').kind, 'check')
    assert.equal(ask('新建 CRM 员工手册.md，再帮我创建一个网页员工').kind, 'web')
    assert.equal(ask('请帮我创建一位预算助理吧').kind, 'model')
    assert.equal(ask('@旧员工 新建日报.md，再编辑第一行').kind, 'check')
    assert.equal(ask('建个 CRM 内容编辑，负责每天录入官网文章').kind, 'web')
    assert.equal(ask('创建一个员工，账号：DEMO，密码 FAKE').kind, 'check')
  }
})

test('employee fields and chat share the same credential and login-link protections', () => {
  for (const input of [
    '账号：DEMO，密码 FAKE',
    '账户是DEMO，验证码 FAKE',
    'Username=DEMO, passwd FAKE',
    'pwd=FAKE',
    'refresh_token=FAKE',
    'https://example.invalid/?sig=FAKE',
    'crm.invalid/login;jsessionid=FAKE',
    'https://crm.invalid/?%2573ig=FAKE',
  ]) {
    for (const field of ['name', 'duty', 'rules']) {
      assert.throws(() => validateEmployee({ ...weekly, [field]: input }), input)
    }
    assert.equal(employeeRoute(roster, '周报 ' + input, options).kind, 'check', input)
  }
})

test('upgrade preserves manual-only profiles and drops obsolete trigger phrases, including collisions', () => {
  const { automatic: _a, ...a } = weekly
  const { automatic: _b, ...b } = budget
  const old = { ...a, triggers: ['Git 日报'] }
  const other = { ...b, triggers: ['git 日报'] }
  const bad = { ...budget, rules: 'https://crm.example.invalid/?sig=FAKE' }
  assert.deepEqual(inspectLegacy(JSON.stringify([old, other, bad]), []), {
    entries: [weekly, { ...budget, automatic: true }],
    invalid: 1,
    overflow: 0,
  })
  assert.deepEqual(inspectLegacy(JSON.stringify([old, { ...b, triggers: [] }]), []).entries, [weekly, budget])
  assert.equal(inspectLegacy('invalid', []).invalid, 1)
  assert.equal(inspectLegacy(JSON.stringify([old]), [{ ...form, name: old.name }]).invalid, 1)
  for (const triggers of [['密码：FAKE'], ['日报、周报'], ['日报,周报']])
    assert.equal(inspectLegacy(JSON.stringify([{ ...old, triggers }]), []).invalid, 1)
  assert.equal(employeeRoute(roster, '请 @旧员工 创建日报助理', options).kind, 'check')
})

test('a business host without a scheme cannot be mistaken for a file in an employee request', () => {
  const hr = options
  for (const task of [
    '帮我创建一个员工去访问crm.example.invalid',
    '帮我建个助理，登录 portal.invalid',
    '请建一位员工，接入财务.example',
    '我的域名是oa.invalid，这个帮我创建一个员工吧',
    '创建一位员工处理 support.example.invalid 每日进展',
  ]) {
    const target = employeeRoute(roster, task, hr)
    assert(target.kind === 'web' && target.setup, task)
    assert.deepEqual(target.setup.addresses, {}, task)
    assert(protectDraft(target))
  }
  for (const extra of ['?sig=FAKE', '/login;jsessionid=FAKE', '，账号：DEMO，密码 FAKE']) {
    const target = employeeRoute(roster, '帮我创建一个员工去访问crm.example.invalid' + extra, {
      ...hr,
      allowModel: true,
    })
    assert(target.kind === 'check' && !target.allowModel, extra)
  }
})

test('website setup is local even when the hiring request follows the description', () => {
  for (const task of [
    '你去看我的CRM，每天给我总结，这个帮我创建一个网页员工出来把',
    '帮我看 https://crm.example.invalid 每天登记新客户，这个帮我建个网页员工吧',
    '请在 https://crm.example.invalid 帮我创建一个网页员工',
    '到 https://erp.example.invalid/?token=sample 操作，这个帮我创建一个员工',
  ]) {
    const target = employeeRoute(roster, task, options)
    assert.equal(target.kind, 'web', task)
    assert(protectDraft(target))
    assert(!JSON.stringify(target).includes('token=sample'))
  }
})

test('pasting a web assignment in solo mode remains private after removing the name and deleting the employee', () => {
  for (const locked of [
    { auto: false, solo: false },
    { auto: true, solo: true },
  ]) {
    const pasted = employeeRoute(roster, '请 @登记助理 客户名称：内部企业', { ...options, ...locked })
    assert.equal(pasted.kind, 'check')
    assert(protectDraft(pasted))
    const removed = { ...roster, entries: [] }
    const after = employeeRoute(removed, '客户名称：内部企业', {
      ...options,
      localOnly: protectDraft(pasted),
    })
    assert.equal(after.kind, 'check')
    assert(protectDraft(after))
    assert.deepEqual(
      employeeRoute(removed, '客户名称：内部企业', { ...options, localOnly: true, allowModel: true }),
      { kind: 'model', staff: [], solo: true },
    )
  }
})

test('unresolved mixed mentions never discard the local privacy of a pasted web assignment', () => {
  const body = '核对客户编号 内部1234 的合同状态'
  for (const flags of [options, { ...options, auto: false }, { ...options, solo: true }]) {
    for (const names of [
      '请 @登记助理 @未匹配',
      '@未匹配 @登记助理',
      '@周报助理 @未知 @登记助理',
      '麻烦查一下 @登记助理',
      '＠登记助理 @未匹配',
      '@未匹配，@登记助理，',
      '@登记助理@未匹配',
      '@未匹配 @ 登记助理请查',
      '@登记助理麻烦你',
    ]) {
      const pasted = employeeRoute(roster, names + ' ' + body, flags)
      assert.equal(pasted.kind, 'check', names)
      assert(protectDraft(pasted), names)
      assert(pasted.kind === 'check' && !pasted.allowModel, names)
      const edited = employeeRoute({ ...roster, entries: [] }, body, {
        ...flags,
        localOnly: protectDraft(pasted),
      })
      assert(edited.kind === 'check' && edited.allowModel && protectDraft(edited), names)
    }
  }
})
