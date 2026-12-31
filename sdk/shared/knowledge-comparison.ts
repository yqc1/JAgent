import type { KnowledgeReview } from './knowledge'

type Rows = KnowledgeReview['comparison']['results']
export type ImpactFilter = Rows[number]['status'] | 'all'
export const impactPageSize = 8

/** Only the visible range changes. The server always reviews and publishes the complete comparison. */
export function comparisonView(rows: Rows, query: string, filter: ImpactFilter, page: number) {
  const term = query.trim().normalize('NFKC').toLowerCase()
  const counts = { all: 0, changed: 0, same: 0, unknown: 0 }
  const matches = rows.filter((row) => {
    if (term && !row.key.normalize('NFKC').toLowerCase().includes(term)) return false
    counts.all++
    counts[row.status]++
    return filter === 'all' || row.status === filter
  })
  const pages = Math.max(1, Math.ceil(matches.length / impactPageSize))
  const current = Math.max(1, Math.min(page, pages))
  const start = (current - 1) * impactPageSize
  return { counts, pages, current, visible: matches.slice(start, start + impactPageSize) }
}
