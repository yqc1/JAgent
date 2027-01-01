import { employeeRoute, type Roster } from '../shared/employee-route.ts'
import type { Employee } from '../shared/employees.ts'
import { resolveMentions } from '../shared/web-employee.ts'

export type MentionDraft = { text: string; localOnly?: boolean }
export type MentionEdit = { text: string; cursor: number }

// The picker only edits the address. Use the dispatch parser for greetings, names
// with spaces and ambiguous local/web entries. Never turn a local draft into chat.
export function mentionChoices(roster: Roster, draft: MentionDraft, caret?: number) {
  const { text } = draft
  if (draft.localOnly || roster.damaged || !roster.people.length) return
  const rows = [...roster.entries, ...roster.people]
  let prefix = ''
  let rest = text
  let query = ''
  if (caret !== undefined) {
    const start = Math.max(text.lastIndexOf('@', caret - 1), text.lastIndexOf('＠', caret - 1))
    if (start < 0 || caret <= start || caret - start > 41) return
    query = text.slice(start + 1, caret).toLowerCase()
    prefix = text.slice(0, start)
    rest = text.slice(caret)
    // Only a leading address is special. Never complete an email or an @ in prose.
    if (!resolveMentions(rows, prefix + '@')) return
  } else {
    const address = resolveMentions(rows, text)
    if (address) {
      if (!address.people.length) return
      const offset = address.body ? text.trimEnd().length - address.body.length : text.length
      prefix = text.slice(0, offset)
      rest = text.slice(offset)
    }
  }
  const previous = resolveMentions(rows, prefix)
  const named = previous?.people ?? []
  if (previous && (!named.length || previous.body || named.some((p) => !('active' in p) || !p.active))) return
  if (named.length >= 4) return
  if (named.length && !/[\s，,。:：、！!?？]$/.test(prefix)) prefix += '，'
  const counts = new Map<string, number>()
  for (const row of rows) counts.set(row.name, (counts.get(row.name) ?? 0) + 1)
  const choices = roster.people.filter(
    (person) =>
      person.active &&
      !named.includes(person) &&
      person.name.toLowerCase().includes(query) &&
      counts.get(person.name) === 1,
  )
  if (!choices.length) return
  return {
    choices,
    insert(person: Employee): MentionEdit | undefined {
      if (!choices.includes(person)) return
      const head = prefix + '@' + person.name + '，'
      const next = head + rest
      if (next.length > 128000) return
      const expected = [...named, person]
      const address = resolveMentions(rows, next)
      if (address?.people.length !== expected.length || !expected.every((p, i) => p === address.people[i]))
        return
      const route = employeeRoute(roster, next, { solo: false, auto: true, allowModel: false })
      if (route.kind !== 'model' && !(route.kind === 'check' && route.reason === 'task')) return
      return { text: next, cursor: head.length }
    },
  }
}
