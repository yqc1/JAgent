import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  checkFields,
  checkRecipe,
  draftValues,
  employeeMessage,
  webProfiles,
  isWebSetup,
  resolveMentions,
  summarize,
  website,
  type WebEmployee,
} from '../shared/web-employee.ts'

const example: WebEmployee = {
  id: randomUUID(),
  mode: 'transfer',
  name: '订单跟进助理',
  duty: '登记跟进',
  automatic: true,
  source: {
    start: 'https://orders.example.com/',
    fingerprint: 'a'.repeat(64),
    fields: [
      { label: '名称', type: 'column' },
      { label: '备注', type: 'column' },
    ],
  },
  target: {
    start: 'https://desk.example.com/',
    fingerprint: 'b'.repeat(64),
    fields: [
      { label: '说明', type: 'textarea' },
      { label: '客户', type: 'text' },
    ],
  },
  mapping: [1, 0],
}
test('web entry accepts HTTPS and host names, rejecting credentials, redirects and non-web schemes', () => {
  assert.equal(website('example.com'), 'https://example.com/')
  assert.equal(website(' HTTPS://erp.example.com:443/login '), 'https://erp.example.com/')
  assert.equal(website('oa.local:8443/start'), 'https://oa.local:8443/')
  for (const bad of [
    '',
    'https://a b/',
    'http://example.com',
    'https:///bad.test',
    'file:///example',
    'data:text/plain,hello',
    'javascript:void(0)',
    'https://example:pass@example.com',
    'https://example.com/?id=1',
    'https://example.com/#account',
    'https://example.com/token/123',
    'https://example.com/access_token%3Dsample',
    'https://example.com/magic-link/sample',
    'https://example.com/session/sample',
    '//example.com',
    'https:example.com',
    'https://bad.jagent.invalid',
    'https://orders.jagent.invalid/login',
  ])
    assert.throws(() => website(bad), bad)
})
test('only reviewed settings are serialized, even when extra fields are present', () => {
  const raw = {
    ...example,
    hidden: 'ignored',
    cookie: 'ignored',
    source: {
      ...example.source!,
      rows: [['ignored']],
      fields: example.source!.fields.map((field) => ({ ...field, value: 'ignored' })),
    },
  }
  const employee = checkRecipe(raw)
  assert.deepEqual(employee, example)
  const { id, name, mode, duty } = example
  assert.deepEqual(webProfiles([raw]), [{ id, name, mode, duty }])
  assert.throws(() => webProfiles([raw, raw]))
  assert.equal(checkRecipe({ ...example, duty: '核对 CRM v1.2 的记录' }).automatic, true)
  for (const address of [
    'https://portal.example.com',
    '使用 crm.example.com/orders 登记业务',
    '内网192.168.0.1:8080',
    'localhost:8080/app',
    '例子 portal．test',
    '访问财务.example 登记业务',
    '访问财务.公司/业务',
    '地址 portal.xn--55qx5d',
  ]) {
    assert.throws(() => webProfiles([{ ...raw, duty: address }]))
    assert.throws(() => checkRecipe({ ...raw, duty: address }))
  }
  assert.throws(() => webProfiles([{ ...raw, name: '密码：FAKE' }]))
  const { duty: ignored, automatic: off, ...legacy } = example
  assert.equal(checkRecipe({ ...legacy, trigger: '登记跟进' } as unknown as WebEmployee).automatic, false)
  const local = checkRecipe({
    ...legacy,
    name: 'crm.example.com 助理',
    trigger: '跟进',
  } as unknown as WebEmployee)
  assert.equal(local.automatic, false)
  assert.deepEqual(checkRecipe(local), local)
  assert.throws(() => checkRecipe({ ...local, automatic: true }))
  assert.throws(() => webProfiles([local]))
  assert.doesNotMatch(JSON.stringify(employee), /ignored|cookie/)
  assert.throws(() =>
    checkRecipe({ ...example, source: { ...example.source!, start: 'https://orders.jagent.invalid/' } }),
  )
  assert.throws(() =>
    checkRecipe({ ...example, target: { ...example.target!, start: 'https://desk.jagent.invalid/' } }),
  )
})
test('linking requires reviewed fields, correct types and bounded source indexes', () => {
  const fields = example.source!.fields
  checkFields(fields.slice(0, 1), fields)
  assert.throws(() => checkFields([], fields))
  assert.throws(() => checkFields([fields[0], fields[0]], fields))
  assert.throws(() => checkFields([{ ...fields[0], type: 'text' }], fields))
  const tooMany = Array.from({ length: 13 }, (_, i) => ({ ...fields[0], label: String(i) }))
  assert.throws(() => checkFields(tooMany, tooMany))
  for (const mapping of [[], [-1, 0], [0, 2], [1, 1.5], [1], [1, 0, 1]])
    assert.throws(() => checkRecipe({ ...example, mapping }))
  assert.throws(() => checkRecipe({ ...example, id: '-'.repeat(36) }))
  assert.throws(() => checkRecipe({ ...example, source: example.target }))
  assert.throws(() => checkRecipe({ ...example, name: '  ' }))
  assert.throws(() => checkRecipe({ ...example, duty: 'https://erp.example.com' }))
  assert.throws(() => checkRecipe({ ...example, duty: '' }))
})
test('only explicit addressing selects a browser profile locally', () => {
  for (const task of ['请帮我登记跟进。', '登记跟进人员', '讨论一下“登记跟进”', '请不要登记跟进', '']) {
    assert.equal(resolveMentions([example], task), undefined)
    assert.equal(employeeMessage(example, task), undefined)
  }
  assert.deepEqual(resolveMentions([example], '@新同事')?.people, [])
  assert.equal(employeeMessage(example, '请 @订单跟进助理 客户：春山'), '客户：春山')
  assert(isWebSetup('请帮我创建一个网页员工'))
  assert(!isWebSetup('有人说“添加网页员工”'))
})
test('form drafts use only matching labels, with no last-value-wins ambiguity', () => {
  const fields = example.target!.fields
  assert.deepEqual(draftValues(fields, '客户：白露；说明: 周五 18:00，跟进\n其他：忽略'), [
    '周五 18:00，跟进',
    '白露',
  ])
  assert.deepEqual(draftValues(fields, '客户：白露\n客户：春山\n说明：待确认'), ['待确认', ''])
  assert.deepEqual(draftValues(fields, '不相关：正文'), ['', ''])
})
test('a summary counts only the selected column, handles arbitrary strings and leaves source rows intact', () => {
  const data = {
    rows: [
      ['a', '待确认'],
      ['a', '__proto__'],
      ['b', '待确认'],
      ['c', ''],
    ],
    more: false,
  }
  assert.deepEqual(summarize(data, 1), [
    ['待确认', 2],
    ['__proto__', 1],
    ['（空值）', 1],
  ])
  assert.equal(data.rows[1][1], '__proto__')
  assert.deepEqual(summarize(data, 0), [
    ['a', 2],
    ['b', 1],
    ['c', 1],
  ])
})
