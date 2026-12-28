import { validateEmployee, type Employee } from './employees.ts'
import type { WebEmployee } from './web-employee.ts'

export type ImportReview = { entries: Employee[]; invalid: number; clashes: number; overflow: number }

// Never send unreviewed rows, even to the local backend. A partial import requires a user decision.
export function inspectLegacy(raw: string, web: WebEmployee[]): ImportReview {
  const review: ImportReview = { entries: [], invalid: 0, clashes: 0, overflow: 0 }
  let rows: unknown
  try {
    rows = JSON.parse(raw)
  } catch {
    rows = undefined
  }
  if (!Array.isArray(rows)) return { ...review, invalid: 1 }
  const names = new Set(web.map((row) => row.name))
  const ids = new Set(web.map((row) => row.id))
  const words = new Set(web.map((row) => row.trigger.toLowerCase()))
  const conflicts = new Set<string>()
  const encoder = new TextEncoder()
  let size = encoder.encode(JSON.stringify({ revision: 1, entries: [] })).length
  for (const row of rows) {
    let entry
    try {
      // Before 0.11 the same user could add both “Git” and “git” to a single role.
      const terms = new Set<string>()
      const triggers = row.triggers.filter((word: string) => {
        const key = word.trim().toLowerCase()
        if (terms.has(key)) return false
        terms.add(key)
        return true
      })
      entry = validateEmployee({ ...row, triggers })
    } catch {
      review.invalid++
      continue
    }
    const keys = entry.triggers.map((t) => t.toLowerCase())
    if (names.has(entry.name) || ids.has(entry.id)) {
      review.invalid++
      continue
    }
    const bytes = encoder.encode(JSON.stringify(entry)).length + (review.entries.length ? 1 : 0)
    if (review.entries.length >= 500 || size + bytes > 480 * 1024) {
      review.overflow++
      continue
    }
    size += bytes
    ids.add(entry.id)
    names.add(entry.name)
    keys.forEach((k) => {
      if (words.has(k)) conflicts.add(k)
      words.add(k)
    })
    review.entries.push(entry)
  }
  if (conflicts.size) {
    review.clashes = conflicts.size
    for (const entry of review.entries)
      entry.triggers = entry.triggers.filter((t) => !conflicts.has(t.toLowerCase()))
  }
  return review
}
