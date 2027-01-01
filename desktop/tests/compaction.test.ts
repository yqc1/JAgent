import { strict as assert } from 'node:assert'
import test from 'node:test'
import type { Session, TurnReceipt } from '../shared/contracts'
import {
  eligibleQuestions,
  historySummary,
  questionLabel,
  restoreQuestion,
  retainedAnswer,
  verifiedReduction,
} from '../src/compaction.ts'
import { transcript } from '../src/auto-team.ts'

const user = { role: 'USER', text: '相同问题' }
test('abridged questions never leave half an emoji', () => {
  assert.equal(questionLabel('字'.repeat(31) + '🙂 后文'), '字'.repeat(31) + '…')
  assert.equal(questionLabel('字'.repeat(30) + '🙂 后文'), '字'.repeat(30) + '🙂…')
  assert.equal(questionLabel('字'.repeat(30) + '🙂'), '字'.repeat(30) + '🙂')
})
const answer = { role: 'ASSISTANT', text: '回答' }
const tool = { role: 'TOOL', text: 'private tool output', callId: 'c' }
const messages: Session['messages'] = [
  user,
  answer,
  { ...user, text: 'grant question', localReferences: ['local'] },
  { ...answer, text: 'grant answer', localReferences: ['local'] },
  user,
  { role: 'ASSISTANT', text: '', calls: [{ id: 'c', name: 'inspect' }] },
  tool,
  answer,
  { role: 'USER', text: '当前提问' },
  { ...answer, text: '中间输出' },
  answer,
  { role: 'USER', text: '未来提问' },
  answer,
]
const change = { availableTurns: 2, retainedTurns: 1, omittedToolResults: 1, lastAnswerExcerpt: false }
const receipt: TurnReceipt = {
  runId: '05c3ed68-8f35-4d20-9723-1f24a4bfe2bd',
  worker: 'assistant',
  firstMessage: 8,
  messageCount: 3,
  savedAt: 1,
  usage: { modelCalls: 1, toolCalls: 0, inputTokens: 1, outputTokens: 1 },
  historyReduction: change,
}

test('reconstruct only the last eligible final answer, not tools, one-turn material or an unverified offset', () => {
  const text = '左边🙂省略内容\n右边'
  const cut = {
    prefixEnd: 4,
    suffixStart: text.length - 2,
    originalChars: text.length,
    marker: '\n...[middle omitted]...\n',
  }
  const session = [...messages]
  session[7] = { ...answer, text }
  const questions = eligibleQuestions(session)
  const current = { ...receipt, historyReduction: { ...change, lastAnswerExcerpt: true, answerCut: cut } }
  const found = retainedAnswer(session, questions, current)
  assert.deepEqual(found, { text, left: 4, right: text.length - 2, marker: cut.marker })
  assert.equal(
    retainedAnswer(session, questions, {
      ...receipt,
      historyReduction: { ...change, lastAnswerExcerpt: true },
    }),
    undefined,
  )
  for (const invalid of [
    { originalChars: 2 },
    { prefixEnd: 3 },
    { suffixStart: 3 },
    { marker: '' },
    { suffixStart: text.length },
  ]) {
    const historyReduction = { ...current.historyReduction, answerCut: { ...cut, ...invalid } }
    assert.equal(retainedAnswer(session, questions, { ...receipt, historyReduction }), undefined)
  }
  assert.equal(retainedAnswer(session, questions, { ...current, firstMessage: 7 }), undefined)
  session[6] = { ...tool, localReferences: ['only-once'] }
  assert.equal(retainedAnswer(session, questions, current), undefined)
  session[6] = tool
  session[7] = { ...tool, text }
  assert.equal(retainedAnswer(session, questions, current), undefined)
  session[7] = { ...answer, text, calls: [{ id: 'fake', name: 'call' }] }
  assert.equal(retainedAnswer(session, questions, current), undefined)
})

test('only eligible questions precede the exact final answer, even with identical text or a private turn', () => {
  const questions = eligibleQuestions(messages)
  assert.deepEqual(
    questions.map((q) => q.turn),
    [1, 3, 4, 5],
  )
  assert.deepEqual(
    questions.slice(0, change.availableTurns).map((q) => q.text),
    [user.text, user.text],
  )
  assert(!JSON.stringify(questions).includes('grant'))
  assert(!JSON.stringify(questions).includes('private tool'))
  assert.equal(verifiedReduction(questions, receipt), change)
  const rows = transcript(messages, true, [receipt])
  assert.deepEqual(
    rows.filter((m) => m.final).map((m) => m.text),
    [answer.text],
  )
  assert(!transcript(messages, true).some((m) => m.final))
  assert(!transcript(messages, true, [receipt, receipt]).some((m) => m.final))
  const altered = messages.map((m, i) => (i === 1 ? { ...m, localReferences: ['bound'] } : m))
  assert.equal(verifiedReduction(eligibleQuestions(altered), receipt), undefined)
})

test('do not infer history when counts, coordinates or flags are missing or contradictory', () => {
  const questions = eligibleQuestions(messages)
  assert.equal(verifiedReduction(questions, { ...receipt, historyReduction: undefined }), undefined)
  for (const patch of [
    { availableTurns: 0 },
    { availableTurns: 3 },
    { retainedTurns: 3 },
    { retainedTurns: -1 },
    { retainedTurns: 0, lastAnswerExcerpt: true },
    { omittedToolResults: 2 },
    { omittedToolResults: 0.5 },
    { retainedTurns: 2, omittedToolResults: 0 },
  ])
    assert.equal(
      verifiedReduction(questions, { ...receipt, historyReduction: { ...change, ...patch } }),
      undefined,
    )
  assert.match(historySummary(change, 3), /最近 1 轮/)
  assert.match(historySummary({ ...change, retainedTurns: 0 }, 3), /未带入/)
  assert.match(historySummary({ ...change, retainedTurns: 2 }, 3), /工具结果/)
  const excerpt = { ...change, availableTurns: 1, lastAnswerExcerpt: true, omittedToolResults: 0 }
  const beforeGrant = verifiedReduction(questions, { ...receipt, firstMessage: 4, historyReduction: excerpt })
  assert(beforeGrant)
  assert.equal(
    historySummary(beforeGrant, questions[beforeGrant.availableTurns - 1].turn),
    '第 1 轮回答仅带入首尾',
  )
})

test('draft recovery preserves the existing selection and is explicit, bounded and repeat-safe', () => {
  const draft = '@周报助理，  请复核  '
  const addition = '只有发布回执才算上线。'
  const result = restoreQuestion(draft, addition)
  assert.equal(result.text, draft + '\n\n补充此前的要求\n' + addition)
  assert(restoreQuestion(result.text!, addition).error)
  assert(restoreQuestion('', '＠同名员工，处理').error)
  assert(restoreQuestion('新稿', '@旧员工，代办').error)
  assert(restoreQuestion('', '  ').error)
  const room = 128000 - result.text!.length
  assert.equal(restoreQuestion(draft + 'x'.repeat(room), addition).text?.length, 128000)
  assert(restoreQuestion(draft + 'x'.repeat(room + 1), addition).error)
})
