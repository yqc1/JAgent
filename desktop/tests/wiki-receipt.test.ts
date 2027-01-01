import { strict as assert } from 'node:assert'
import test from 'node:test'
import { wikiReceipt } from '../src/knowledge/receipt.ts'

const library = '1837e85b-4a21-4fc6-b583-01d5d5534811'
const page = '9a663825-6b03-41a1-9ab5-9e87da19a0ad'
const ref = 'knowledge:' + library + ':4.1'
const wiki = 'wiki:' + library + ':' + page + ':3'

test('rechecking a published article preserves the ordered evidence numbers', () => {
  assert.deepEqual(wikiReceipt([ref, 'knowledge:' + library + ':2.9', wiki]), {
    library,
    page,
    version: 3,
    refs: ['4.1', '2.9'],
  })
})
test('no reuse of original sources alone, employee summaries, evaluated rules or mixed receipts', () => {
  for (const entries of [
    [ref],
    ['summary:' + library + ':' + page],
    [ref, wiki + ':3'],
    [ref, wiki + ':5'],
    [ref, wiki, wiki],
    [ref, ref, wiki],
    [ref, 'summary:' + library + ':' + page, wiki],
    [ref.replace(library, page), wiki],
    [wiki],
    [wiki, ref],
  ])
    assert.equal(wikiReceipt(entries), undefined)
})
test('malformed local reference metadata is not an approval', () => {
  for (const entries of [
    [ref, wiki + '\n'],
    [ref, wiki + ':'],
    [ref, wiki + 'e1'],
    [ref, wiki + '000000000'],
    [ref + ':', wiki],
    [ref.replace('4.1', '4X1'), wiki],
    [ref, wiki.replace(page, '')],
    [...Array.from({ length: 13 }, (_, i) => ref + (i + 1)), wiki],
  ])
    assert.equal(wikiReceipt(entries), undefined)
})
