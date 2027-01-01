export function boundary(text: string, n: number) {
  return (
    Number.isInteger(n) &&
    n >= 0 &&
    n <= text.length &&
    !(n > 0 && n < text.length && /[\uD800-\uDBFF]/.test(text[n - 1]) && /[\uDC00-\uDFFF]/.test(text[n]))
  )
}

export function revealStart(mark: HTMLElement | null, padding = 8) {
  const body = mark?.parentElement
  if (!mark || !body) return
  // Use the first line in local coordinates, independent of the dialog's entrance scale.
  body.scrollTop = mark.offsetTop - padding
  body.scrollIntoView({ block: 'nearest' })
}
