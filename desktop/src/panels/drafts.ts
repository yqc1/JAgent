import type { Fields, PanelView } from '../../shared/contracts'
import { amendField, needsReview, serverValue, type Patch } from '../../../sdk/shared/panel-drafts.ts'
export { serverValue, recordChanged } from '../../../sdk/shared/panel-drafts.ts'

export type Drafts = ReadonlyMap<string, Patch>

export function amend(
  drafts: Drafts,
  record: string,
  key: string,
  current: string,
  value: string,
  keep = false,
): Drafts {
  const edited = amendField(drafts.get(record), key, current, value, keep)
  const next = new Map(drafts)
  if (edited.size) next.set(record, edited)
  else next.delete(record)
  return next
}

// Retire edits that have landed remotely before the user returns to the record.
// Never revive edits for records or columns no longer returned by the host.
export function reconcile(drafts: Drafts, page: PanelView): Drafts {
  const records = new Map(page.items.map((item) => [item.id, item]))
  const fields = new Set(page.spec.fields.map((f) => f.id))
  const kept = new Map<string, Patch>()
  for (const [record, patch] of drafts) {
    const entry = records.get(record)
    if (record ? !entry : records.size > 0) continue
    const rest = new Map(
      [...patch].filter(
        ([key, edit]) =>
          key !== page.spec.recordField && fields.has(key) && serverValue(entry, key) !== edit.value,
      ),
    )
    if (rest.size) kept.set(record, rest)
  }
  return kept
}

export function panelDraft(drafts: Drafts, page: PanelView, selected: string) {
  const item = page.items.find((v) => v.id === selected)
  const missing =
    (!!selected && !item) ||
    (!!page.spec.recordField && (!item || serverValue(item, page.spec.recordField) !== item.id))
  const patch = missing ? undefined : drafts.get(selected)
  const conflicts = new Set<string>()
  const values: Fields = Object.create(null)
  for (const f of page.spec.fields) {
    const change = page.spec.recordField === f.id ? undefined : patch?.get(f.id)
    const source = missing ? '' : serverValue(item, f.id)
    values[f.id] = change?.value ?? source
    if (needsReview(change, source)) conflicts.add(f.id)
  }
  return { item, missing, values, conflicts }
}
