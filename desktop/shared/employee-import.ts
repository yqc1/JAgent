import { unsafeProfile } from './employee-privacy.ts'
import { validateEmployee, type Employee } from './employees.ts'
import type { WebEmployee } from './web-employee.ts'

export type ImportReview = { entries: Employee[]; invalid: number; overflow: number }

// Never send unreviewed rows, even to the local backend. A partial import requires a user decision.
export function inspectLegacy(raw: string, web: WebEmployee[]): ImportReview {
  const review: ImportReview = { entries: [], invalid: 0, overflow: 0 }
  let rows: unknown
  try {
    rows = JSON.parse(raw)
  } catch {
    rows = undefined
  }
  if (!Array.isArray(rows)) return { ...review, invalid: 1 }
  const names = new Set(web.map((row) => row.name))
  const ids = new Set(web.map((row) => row.id))
  const encoder = new TextEncoder()
  let size = encoder.encode(JSON.stringify({ revision: 1, entries: [] })).length
  for (const row of rows) {
    let entry
    try {
      if (typeof row.automatic === 'boolean') entry = validateEmployee(row)
      else {
        const old = row.triggers
        if (
          !Array.isArray(old) ||
          old.length > 8 ||
          old.some(
            (t) =>
              typeof t !== 'string' ||
              t.length > 40 ||
              t.trim().length < 2 ||
              t.trim().startsWith('@') ||
              /[、,，；;\p{Cc}\p{Cf}]/u.test(t) ||
              unsafeProfile(t),
          )
        )
          throw Error('无效的历史档案')
        entry = validateEmployee({ ...row, automatic: old.length > 0 })
      }
    } catch {
      review.invalid++
      continue
    }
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
    review.entries.push(entry)
  }
  return review
}
