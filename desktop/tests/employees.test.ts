import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  assignmentFor,
  creationIdea,
  matchStaff,
  routineIdea,
  validateEmployee,
  type Employee,
} from '../shared/employees.ts'
import { employeeRoute, protectDraft } from '../shared/employee-route.ts'
import { inspectLegacy } from '../shared/employee-import.ts'
import { route } from '../../sdk/shared/routes.ts'
import type { WebEmployee } from '../shared/web-employee.ts'

const weekly: Employee = validateEmployee({
  id: randomUUID(),
  name: '周报助理',
  duty: '仅整理资料',
  rules: '缺少日期标明待确认',
  triggers: ['周报', '本周进展', '这周的进展'],
  active: true,
})
const budget: Employee = { ...weekly, id: randomUUID(), name: '预算专员', triggers: ['预算'] }
const form: WebEmployee = {
  id: randomUUID(),
  name: '登记助理',
  trigger: '登记客户',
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

test('employee creation is a proposal on explicit requests, separate from ordinary tasks and quoted text', () => {
  assert.equal(creationIdea('帮我创建一个周报助理')?.name, weekly.name)
  assert.equal(creationIdea('请帮我创建一位预算助理吧！')?.name, '预算助理')
  assert.equal(creationIdea('给我建个编辑吧')?.name, '编辑')
  assert.equal(creationIdea('给我建个编辑，负责审核用词')?.duty, '审核用词')
  assert(creationIdea('我每天核对材料，帮我创建一个员工'))
  assert(routineIdea('我每周五都要整理周报。')?.triggers.includes('这周的进展'))
  for (const task of [
    '不要创建员工',
    '整理周报',
    '例如，帮我创建一个员工',
    '记录里写着“帮我创建一个周报助理”',
    '帮我创建员工吗？',
    '帮我创建一位网页员工',
  ])
    assert.equal(creationIdea(task), undefined, task)
  assert.equal(routineIdea('我每天都要登录系统并输入密码'), undefined)
  assert.equal(employeeRoute(roster, '帮我创建一个周报助理', options).kind, 'person')
})
test('name and duty validation never imports capability flags or arbitrary fields', () => {
  assert.deepEqual(validateEmployee({ ...weekly, tools: ['fs'], model: 'other' } as Employee), weekly)
  assert.throws(() => validateEmployee({ ...weekly, active: 1 as unknown as boolean }))
  assert.throws(() => validateEmployee({ ...weekly, name: '主 Agent' }))
  assert.throws(() => validateEmployee({ ...weekly, name: 'A\u0085B' }))
  assert.throws(() => validateEmployee({ ...weekly, triggers: ['任'] }))
  assert.throws(() => validateEmployee({ ...weekly, rules: 'a'.repeat(1601) }))
  assert.deepEqual(assignmentFor(weekly), {
    id: weekly.id,
    name: weekly.name,
    brief: weekly.duty + '\n' + weekly.rules,
  })
})
test('automatic work respects the opening request, per-turn solo override, precise mentions and disabled staff', () => {
  const all = roster.people
  assert.deepEqual(matchStaff(all, '整理一下这周的进展'), [weekly])
  assert.deepEqual(matchStaff(all, '整理周报和预算'), all)
  assert.deepEqual(matchStaff(all, '整理周报，请分派给员工'), [weekly])
  assert.deepEqual(matchStaff(all, '整理周报和预算，分别派给两位同事'), all)
  assert.deepEqual(matchStaff(all, '不要遗漏事实，交给周报助理'), [])
  assert.deepEqual(matchStaff(all, '@预算专员 只复核周报里的成本'), [budget])
  for (const task of [
    '请只派给 @预算专员 整理周报',
    '请只由 @预算专员 整理周报',
    '本次仅让 @预算专员 整理周报',
    '@预算专员 请不要遗漏未处理事项',
    '请 @预算专员 不要忽略派单进度',
  ]) {
    assert.deepEqual(matchStaff(all, task), [budget], task)
    assert.deepEqual(employeeRoute(roster, task, options), { kind: 'model', staff: [budget], solo: false })
  }
  assert.equal(employeeRoute(roster, '请只派给 @旧员工 整理周报', options).kind, 'check')
  assert.deepEqual(matchStaff(all, '@预算专员 @周报助理 帮我梳理'), [budget, weekly])
  assert.deepEqual(matchStaff([{ ...weekly, active: false }], '整理周报'), [])
  for (const task of [
    '只做方案，起草周报',
    '主 Agent 自己写周报',
    '不要派人核对预算',
    '改写这段文字：我需要本周进展',
    '内容\n周报',
    '解释“周报”',
    '@不存在的人 帮我核对预算',
  ])
    assert.deepEqual(matchStaff(all, task), [], task)
  const solo = employeeRoute(roster, '这次你自己处理周报', { ...options })
  assert.deepEqual(solo, { kind: 'model', staff: [], solo: true })
  const off = employeeRoute(roster, '整理周报', { ...options, auto: false })
  assert(off.kind === 'model' && !off.staff.length)
  const hint = employeeRoute(roster, '我每周都要核对工作', options)
  assert(hint.kind === 'model' && !hint.suggestion)
})
test('web operations cannot silently fall through to the provider on a partial command', () => {
  assert.equal(employeeRoute(roster, '请帮我登记客户：客户名称：周报公司', options).kind, 'web')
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
test('duty prohibitions belong to a proposal, while refusing delegation applies to the entire opening request', () => {
  const route = employeeRoute(roster, '帮我创建一个周报助理，负责整理周报，不要编造数据', options)
  assert(route.kind === 'person' && route.idea.duty.includes('不要编造数据'))
  assert.equal(routineIdea('我每周都要整理会议纪要')?.name, '纪要助理')
  for (const task of [
    '整理周报，这次只由主 Agent 处理',
    '帮我检查预算，别派给其他员工',
    '整理周报，这次你自己来',
    '整理周报，不要让员工参与',
    '整理周报，不需要协作',
    '整理周报，不要分派给员工',
    '整理周报，别转给其他人',
    '整理周报，请勿派发',
    '这次请不要把周报转给别人',
    '整理周报，不要分给别人做',
    '整理周报，禁止再拆分工作',
    '整理周报，关闭自动协作',
    '整理周报，不麻烦其他人了',
    '整理周报，不交给别人',
    '整理周报，主 Agent 亲自处理',
    '整理周报，do not delegate',
    '整理周报，不要让周报助理参与',
    '整理周报，别请 @周报助理 处理',
    '整理周报\n不要分配给助理',
  ]) {
    assert.deepEqual(employeeRoute(roster, task, options), { kind: 'model', staff: [], solo: true })
  }
})

test('resolve whole names before activation or fallback, independent of directory order', () => {
  const long = { ...weekly, id: randomUUID(), name: '周报助理 北京' }
  for (const people of [
    [weekly, long],
    [long, weekly],
  ]) {
    assert.deepEqual(matchStaff(people, '请 @周报助理 北京 审阅'), [long])
    assert.deepEqual(matchStaff(people, '@周报助理 北京 @周报助理 审阅'), [long, weekly])
    const inactive = people.map((e) => (e === long ? { ...e, active: false } : e))
    assert.deepEqual(matchStaff(inactive, '@周报助理 北京 审阅'), [])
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

test('narrowing a roster with too many matches resumes dispatch without clearing the draft', () => {
  const people = ['周报', '预算', '财务', '会议', '风险'].map((t) => ({
    ...weekly,
    id: randomUUID(),
    name: t + '助理',
    triggers: [t],
  }))
  const r = { ...roster, people }
  const full = employeeRoute(r, '整理周报预算财务会议风险', options)
  assert(full.kind === 'check' && full.reason === 'capacity')
  const localOnly = protectDraft(full)
  assert(!localOnly)
  const four = employeeRoute(r, '整理周报预算财务会议', { ...options, localOnly })
  assert(four.kind === 'model' && four.staff.length === 4)
  const one = employeeRoute(r, '@周报助理 只核对周报', { ...options, localOnly })
  assert(one.kind === 'model' && one.staff.length === 1)
})

test('desktop routes employee management to the main tool even with matching, disabled or overlapping roles', () => {
  const hr = { ...options, createTool: true }
  const existing = {
    ...roster,
    people: [...roster.people, { ...weekly, id: randomUUID(), name: '原有员工', triggers: ['日报'] }],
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
    assert(route.kind === 'model' && route.hire && route.staff.length === 0 && !protectDraft(route), task)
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
    assert.deepEqual(employeeRoute(existing, task, hr), { kind: 'model', staff: [], solo: true }, task)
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
    staff: [weekly],
    solo: false,
  })
})

test('file work respects explicit mentions even when an action or filename resembles a staff request', () => {
  const hr = { ...options, createTool: true }
  const git = { ...weekly, name: 'Git 日报助理', triggers: ['Git 日报'] }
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
    assert.deepEqual(employeeRoute(team, '整理 Git 日报，' + task, hr), expected, task)
    assert.equal(employeeRoute(off, named, hr).kind, 'check', task)
    assert.equal(employeeRoute(team, named, { ...hr, auto: false }).kind, 'check', task)
    assert.equal(employeeRoute(off, '@预算专员 @Git 日报助理 ' + task, hr).kind, 'check', task)
  }
  assert.equal(employeeRoute(team, '请 @Git 日报助理 查看员工手册.md，客户名称：示例', hr).kind, 'check')
  assert.equal(employeeRoute(team, '请 @Git 日报助理 查看员工手册.md，密码：示例', hr).kind, 'check')
})

test('business names are not instructions to open a browser or create a colleague', () => {
  const hr = { ...options, createTool: true }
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
    assert.equal(ask('请创建一位周报助理').kind, 'check')
    assert.equal(ask('帮我建个周报助理吧').kind, 'check')
    assert.equal(ask('麻烦帮我创建一位预算助理').kind, 'check')
    assert.equal(ask('请帮我创建一位文字编辑呢').kind, 'check')
    assert.equal(ask('请帮我创建一位文字编辑出来吧').kind, 'check')
    assert.equal(ask('新建 CRM 员工手册.md，登录密码：示例').kind, 'check')
    assert.equal(ask('新建 CRM 员工手册.md，再帮我创建一个网页员工').kind, 'web')
    assert.equal(ask('请帮我创建一位预算助理吧').kind, 'check')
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
    for (const field of ['name', 'duty', 'rules', 'triggers']) {
      assert.throws(
        () => validateEmployee({ ...weekly, [field]: field === 'triggers' ? [input] : input }),
        input,
      )
    }
    assert.equal(
      employeeRoute(roster, '周报 ' + input, { ...options, createTool: true }).kind,
      'check',
      input,
    )
  }
})

test('upgrade keeps safe rows, withholds credentials and never silently broadens trigger phrases', () => {
  const old = { ...weekly, duty: '整理团队进展 👨‍💻', triggers: ['Git 日报'] }
  const other = { ...budget, triggers: ['git 日报'] }
  const bad = { ...budget, rules: 'https://crm.example.invalid/?sig=FAKE' }
  assert.deepEqual(inspectLegacy(JSON.stringify([old, other, bad]), []), {
    entries: [
      { ...old, triggers: [] },
      { ...other, triggers: [] },
    ],
    clashes: 1,
    invalid: 1,
    overflow: 0,
  })
  assert.deepEqual(
    inspectLegacy(JSON.stringify([{ ...old, triggers: ['Git 日报', 'git 日报'] }, budget]), []).entries,
    [old, budget],
  )
  assert.equal(inspectLegacy('invalid', []).invalid, 1)
  assert.equal(inspectLegacy(JSON.stringify([old]), [{ ...form, trigger: 'git 日报' }]).clashes, 1)
  for (const triggers of [['Git 日报', 'git 日报'], ['日报、周报'], ['日报,周报']])
    assert.throws(() => validateEmployee({ ...weekly, triggers }))
  assert.equal(
    employeeRoute(roster, '请 @旧员工 创建日报助理', { ...options, createTool: true }).kind,
    'check',
  )
})

test('a business host without a scheme cannot be mistaken for a file in an employee request', () => {
  const hr = { ...options, createTool: true }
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
    const target = employeeRoute(roster, task, { ...options, createTool: true })
    assert.equal(target.kind, 'web', task)
    assert(protectDraft(target))
    assert(!JSON.stringify(target).includes('token=sample'))
  }
})
