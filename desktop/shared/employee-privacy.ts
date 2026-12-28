import { hasLoginLink } from './web-employee.ts'

export function unsafeLink(text: string) {
  // Users often paste a bare internal host (with no https:// prefix).
  const words = text.replaceAll('\u200d', '').match(/[^\s，。；、（）<>]+/g) ?? []
  return words.some((word) => /[/?&#;]/.test(word) && hasLoginLink(word))
}

export function hasCredential(text: string) {
  text = text.replaceAll('\u200d', '')
  // A complete pasted instruction must be as safe as one typed letter by letter.
  if (
    /(?:[账帐][号户]|用户名|username|login)\s*[:：=是为]\s*\S/i.test(text) &&
    /密码|口令|验证码|密钥|password|passwd|\bpwd\b/i.test(text)
  )
    return true
  if (/\b(?:sk-|gh[oprsu]_|github_pat_|Bearer\s+)[a-zA-Z0-9_-]{16,}/i.test(text)) return true
  if (
    /(?:密码|口令|验证码|密钥|令牌|(?:access|refresh|auth|session|id|api|bearer|csrf)?[-_]?token|password|passwd|pwd|(?:api|private|secret|access)[-_ ]?key|client[-_]?secret)["'”]?\s*(?:是|为|[:：=])\s*\S/i.test(
      text,
    )
  )
    return true
  return false
}

export function unsafeProfile(text: string) {
  return (
    /(?!\u200d)\p{Cf}|[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/u.test(text) ||
    hasCredential(text) ||
    unsafeLink(text)
  )
}
