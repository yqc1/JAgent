// A small, inert subset for answers. Only these tags are emitted, never HTML, URL or style attributes.
type Tag =
  | 'p'
  | 'strong'
  | 'code'
  | 'pre'
  | 'h3'
  | 'h4'
  | 'ul'
  | 'ol'
  | 'li'
  | 'blockquote'
  | 'div'
  | 'table'
  | 'thead'
  | 'tbody'
  | 'tr'
  | 'th'
  | 'td'
export type Fragment = string | { tag: Tag; children: Fragment[]; start?: number }

function node(tag: Tag, children: Fragment[]): Fragment {
  return { tag, children }
}
function inline(text: string): Fragment[] {
  const tokens: Fragment[] = []
  let from = 0
  for (const match of text.matchAll(/\*\*([^*\n]{1,2048})\*\*|`([^`\n]{1,2048})`/g)) {
    if (from < match.index!) tokens.push(text.slice(from, match.index!))
    tokens.push(node(match[1] ? 'strong' : 'code', [match[1] || match[2]]))
    from = match.index! + match[0].length
  }
  if (from < text.length) tokens.push(text.slice(from))
  return tokens
}
const listItem = /^\s{0,3}([-+*]|\d{1,6}\.)\s+(.+)$/
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim())
function row(values: string[], tag: 'th' | 'td') {
  return node(
    'tr',
    values.map((v) => node(tag, inline(v))),
  )
}
export function parseAnswer(value: string): Fragment[] {
  if (value.length > 100000) return [value]
  const lines = value.replace(/\r\n?/g, '\n').split('\n')
  if (lines.length > 1600) return [value]
  const result: Fragment[] = []
  let para: string[] = []
  const flush = () => {
    if (para.length) result.push(node('p', inline(para.join('\n'))))
    para = []
  }
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const heading = line.match(/^(#{1,4})\s+(.+)$/)
    const item = line.match(listItem)
    if (!line.trim()) {
      flush()
      continue
    }
    if (line.startsWith('```')) {
      flush()
      const code: string[] = []
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i])
      result.push(node('pre', [node('code', [code.join('\n')])]))
      continue
    }
    if (heading) {
      flush()
      result.push(node(heading[1].length <= 2 ? 'h3' : 'h4', inline(heading[2])))
      continue
    }
    if (item) {
      flush()
      const ordered = item[1].endsWith('.')
      const children: Fragment[] = []
      let next: RegExpMatchArray | null = item
      while (next && next[1].endsWith('.') === ordered) {
        children.push(node('li', inline(next[2])))
        next = lines[i + 1]?.match(listItem) ?? null
        if (next && next[1].endsWith('.') === ordered) i++
      }
      const start = ordered ? Number(item[1].slice(0,-1)) : 1
      result.push(ordered && start !== 1 ? {tag:'ol',children,start} : node(ordered ? 'ol' : 'ul', children))
      continue
    }
    if (line.startsWith('> ')) {
      flush()
      result.push(node('blockquote', inline(line.slice(2))))
      continue
    }
    if (line.includes('|') && lines[i + 1]?.includes('|')) {
      const headers = cells(line),
        rule = cells(lines[i + 1])
      if (
        headers.length > 1 &&
        headers.length <= 20 &&
        headers.length === rule.length &&
        rule.every((c) => /^:?-{3,}:?$/.test(c))
      ) {
        flush()
        const body: Fragment[] = []
        i++
        while (lines[i + 1]?.includes('|')) {
          const values = cells(lines[i + 1])
          if (values.length !== headers.length) break
          i++
          body.push(row(values, 'td'))
        }
        result.push(node('div', [node('table', [node('thead', [row(headers, 'th')]), node('tbody', body)])]))
        continue
      }
    }
    para.push(line)
  }
  flush()
  return result
}
