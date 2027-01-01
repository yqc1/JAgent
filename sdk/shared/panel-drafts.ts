import type { Fields, PanelItem } from './protocol'

// Keep the baseline until the user explicitly accepts a new version, even after further typing.
type Edit = { base: string; value: string }
export type Patch = ReadonlyMap<string, Edit>

export function amendField(
  patch: Patch | undefined,
  key: string,
  current: string,
  value: string,
  keep = false,
): Patch {
  const edited = new Map(patch)
  if (current === value) edited.delete(key)
  else edited.set(key, { base: keep ? current : (edited.get(key)?.base ?? current), value })
  return edited
}

export function needsReview(change: Edit | undefined, source: string) {
  return !!change && source !== change.base && source !== change.value
}

export function serverValue(item: PanelItem | undefined, key: string) {
  return item && Object.hasOwn(item.values, key) ? item.values[key] : ''
}

function sameValues(a: Fields, b: Fields) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([key, value]) => Object.hasOwn(b, key) && b[key] === value)
  )
}

export function recordChanged(before: PanelItem | undefined, now: PanelItem | undefined) {
  if (!before) return false
  return (
    !now ||
    before.id !== now.id ||
    before.status !== now.status ||
    before.title !== now.title ||
    before.subtitle !== now.subtitle ||
    before.indicator !== now.indicator ||
    !sameValues(before.values, now.values) ||
    !sameValues(before.metadata, now.metadata)
  )
}
