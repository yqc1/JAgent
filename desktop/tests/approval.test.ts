import assert from 'node:assert/strict'
import test from 'node:test'
import { formatApproval } from '../../sdk/shared/approval.ts'

test('approval views retain server number literals, escapes, key order and duplicate keys', () => {
  const raw =
    '{"orderId":9007199254740993,"amount":0.2500,"next":[-0,3e+5,9223372036854775807],"key":1,"key":2,"note":"逗号, 空格 : \\\" []"}'
  const view = formatApproval(raw)
  assert(view.includes('9007199254740993'))
  assert(view.includes('9223372036854775807'))
  assert(view.includes('0.2500'))
  assert(view.includes('3e+5'))
  assert(view.includes('逗号, 空格 : \\" []'))
  assert.equal(view.match(/"key"/g)?.length, 2)
  assert.equal(formatApproval('plain text'), 'plain text')
  assert.equal(formatApproval('['.repeat(34) + '1' + ']'.repeat(34)), '['.repeat(34) + '1' + ']'.repeat(34))
})
