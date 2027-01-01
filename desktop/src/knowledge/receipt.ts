const id = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
export type WikiReceipt = { library: string; page: string; version: number; refs: string[] }

// Only accept an ordinary Wiki turn written by KnowledgeTurn. A record-specific
// decision appends another version. Neither that nor a grant is reusable.
export function wikiReceipt(values?: readonly string[]): WikiReceipt | undefined {
  if (!values || values.length < 2 || values.length > 13) return
  const parts = values[values.length - 1].split(':')
  const [kind, library, page, v] = parts
  if (kind !== 'wiki' || parts.length !== 4 || !id.test(library) || !id.test(page)) return
  if (!/^[1-9]\d{0,9}$/.test(v) || Number(v) > 2147483647) return
  const refs: string[] = []
  for (const value of values.slice(0, -1)) {
    const fields = value.split(':')
    const [tag, book, ref] = fields
    if (
      tag !== 'knowledge' ||
      fields.length !== 3 ||
      book !== library ||
      !/^[1-9]\d{0,17}\.[1-9]\d{0,17}$/.test(ref) ||
      refs.includes(ref)
    )
      return
    refs.push(ref)
  }
  return { library, page, version: Number(v), refs }
}
