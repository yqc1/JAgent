import test from 'node:test'
import assert from 'node:assert/strict'
import { runProblem, providerProblem } from '../shared/provider-errors.ts'

test('model errors retain the HTTP code and an actionable hint, never upstream text', () => {
  for (const [status, phrase] of [
    [400, '工具'],
    [401, 'API Key'],
    [402, '余额'],
    [403, '有权'],
    [404, '模型 ID'],
    [413, '缩短'],
    [422, '参数'],
    [429, '额度'],
    [503, '稍后'],
    [504, '结果'],
  ]) {
    const problem = runProblem('Model HTTP ' + status + ' private payload')
    assert.deepEqual(problem, providerProblem(status))
    assert.ok(problem.detail.includes('HTTP ' + status))
    assert.ok(problem.hint.includes(phrase))
    assert(!JSON.stringify(problem).includes('private payload'))
  }
  for (const value of ['Other HTTP 400', 'Model HTTP 200', 'Model HTTP 4030', 'job was cancelled', null])
    assert.equal(runProblem(value), undefined)
})
