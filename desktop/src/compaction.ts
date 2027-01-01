import type { HistoryReduction, Session, TurnReceipt } from '../shared/contracts'
import { boundary } from './handoff.ts'

/** Older run logs have message counts only. Neither measure is a token estimate. */
export function compactSummary(data: Record<string, unknown>) {
  const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0
  const { before, after, beforeContentChars, afterContentChars } = data
  if (count(beforeContentChars) && count(afterContentChars))
    return beforeContentChars.toLocaleString() + ' → ' + afterContentChars.toLocaleString() + ' 字符'
  return count(before) && count(after) ? before + ' → ' + after + ' 条消息' : ''
}

export type PriorQuestion = { first: number; turn: number; text: string; toolsBefore: number }

export function questionLabel(text: string) {
  const value = text.trim()
  if (value.length <= 32) return value
  return value.slice(0, boundary(value, 32) ? 32 : 31) + '…'
}

// Index once, before pagination. A grant anywhere in a turn disqualifies the
// whole turn. A recovery action can only see user text, never tool responses.
export function eligibleQuestions(messages: Session['messages']) {
  const questions: PriorQuestion[] = []
  let turn = 0
  let tools = 0
  for (let i = 0; i < messages.length;) {
    const first = i
    const user = messages[i++]
    if (user.role !== 'USER') continue
    turn++
    let excluded = !!user.localReferences?.length
    let results = 0
    while (i < messages.length && messages[i].role !== 'USER') {
      const m = messages[i++]
      if (m.localReferences?.length) excluded = true
      if (m.role === 'TOOL') results++
    }
    if (excluded) continue
    questions.push({ first, turn, text: user.text, toolsBefore: tools })
    tools += results
  }
  return questions
}

// The current question must immediately follow the eligible prefix. Old
// sessions and unverifiable reductions get no inferred list or draft action.
export function verifiedReduction(questions: PriorQuestion[], receipt: TurnReceipt) {
  const change = receipt.historyReduction
  if (!change) return
  const { availableTurns: before, retainedTurns: kept, omittedToolResults: tools, lastAnswerExcerpt } = change
  if (![before, kept, tools].every((n) => Number.isSafeInteger(n) && n >= 0)) return
  const current = questions[before]
  if (
    !current ||
    current.first !== receipt.firstMessage ||
    !before ||
    kept > before ||
    tools > current.toolsBefore ||
    typeof lastAnswerExcerpt !== 'boolean' ||
    (lastAnswerExcerpt && kept !== 1) ||
    (before === kept && !tools && !lastAnswerExcerpt)
  )
    return
  return change
}

// Read only the final answer of the last eligible turn. Never search the
// transcript for a delimiter: it can also occur in the user's source text.
export function retainedAnswer(
  messages: Session['messages'],
  questions: PriorQuestion[],
  receipt: TurnReceipt,
) {
  const change = verifiedReduction(questions, receipt)
  if (!change?.lastAnswerExcerpt || !change.answerCut || receipt.firstMessage >= messages.length) return
  const question = questions[change.availableTurns - 1]
  if (
    !question ||
    messages[question.first]?.role !== 'USER' ||
    messages[question.first].text !== question.text
  )
    return
  let end = question.first + 1
  while (end < receipt.firstMessage && messages[end]?.role !== 'USER') end++
  const turn = messages.slice(question.first, end)
  const answer = turn.at(-1)
  if (
    !answer ||
    answer.role !== 'ASSISTANT' ||
    answer.calls?.length ||
    answer.callId ||
    turn.some((m) => m.localReferences?.length)
  )
    return
  const { text } = answer
  const { prefixEnd: left, suffixStart: right, originalChars, marker } = change.answerCut
  if (
    text.length !== originalChars ||
    !boundary(text, left) ||
    !boundary(text, right) ||
    left < 1 ||
    left >= right ||
    right >= text.length ||
    typeof marker !== 'string' ||
    !marker
  )
    return
  return { text, left, right, marker }
}

export function historySummary(change: HistoryReduction, lastTurn: number) {
  const { availableTurns: before, retainedTurns: kept, omittedToolResults: tools, lastAnswerExcerpt } = change
  if (!kept) return '未带入此前可用的 ' + before + ' 轮对话'
  if (lastAnswerExcerpt) return '第 ' + lastTurn + ' 轮回答仅带入首尾'
  if (kept < before) return '可用的 ' + before + ' 轮中只带入最近 ' + kept + ' 轮'
  return '省略了 ' + tools + ' 条历史工具结果'
}

export function restoreQuestion(draft: string, text: string) {
  if (!text.trim()) return { error: '请先选择要补回的文字。' }
  if (/[@＠]/u.test(text)) return { error: '这段文字含有 @。请只选中要求正文，需要点名时在会话中重新选择。' }
  const addition = '补充此前的要求\n' + text
  if (draft === addition || draft.endsWith('\n\n' + addition)) return { error: '这段要求已在草稿末尾。' }
  const next = draft ? draft + '\n\n' + addition : addition
  if (next.length > 128000) return { error: '补入后会超过输入上限，请只选中需要的部分。' }
  return { text: next }
}
