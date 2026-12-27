// Whitespace is the only permitted change to the payload a person is approving.
// Re-serializing a parsed value can round IDs, change amounts or drop repeated keys.
export function formatApproval(text: string): string {
  try {
    JSON.parse(text)
  } catch {
    return text
  }
  if (text.length > 65536) return text
  let out = '',
    depth = 0,
    quoted = false
  const newline = () => '\n' + '  '.repeat(depth)
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (quoted) {
      out += c
      if (c === '\\') out += text[++i]
      else if (c === '"') quoted = false
    } else if (c === '"') {
      quoted = true
      out += c
    } else if (c === '{' || c === '[') {
      if (++depth > 24) return text
      out += c + newline()
    } else if (c === '}' || c === ']') {
      depth--
      out += newline() + c
    } else if (c === ',') out += c + newline()
    else if (c === ':') out += ': '
    else if (!/\s/.test(c)) out += c
  }
  return out
}
