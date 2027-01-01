// Workflows and browser state stay local. Only opted-in capability summaries can cross the model boundary.
import { hasLoginLink, unsafeProfile } from './employee-privacy.ts'
export type WebMode = 'read' | 'fill' | 'transfer'
export type PageKind = 'source' | 'target'
export interface FieldShape {
  label: string
  type: 'text' | 'textarea' | 'select' | 'date' | 'number' | 'column'
}
export interface WebPage {
  start: string
  fingerprint: string
  fields: FieldShape[]
}
export interface WebEmployee {
  id: string
  name: string
  duty: string
  automatic: boolean
  mode: WebMode
  source?: WebPage
  target?: WebPage
  // Index in the approved source column list for each destination field.
  mapping: number[]
}
export interface Sheet {
  rows: string[][]
  more: boolean
}
export interface PageScan {
  ticket: string
  fingerprint: string
  fields: FieldShape[]
}
export interface WebMethods {
  open: [{ kind: PageKind; start: string }, string]
  show: [{ handle: string }, void]
  scan: [{ handle: string }, PageScan]
  read: [{ handle: string; ticket: string; fields: FieldShape[] }, Sheet]
  options: [{ handle: string; ticket: string; fields: FieldShape[] }, string[][]]
  preview: [{ handle: string; ticket: string; fields: FieldShape[]; values: string[] }, string]
  discard: [{ handle: string }, void]
  fill: [{ handle: string; approval: string }, void]
  close: [{ handle: string }, void]
}
export type WebCall = <K extends keyof WebMethods>(
  method: K,
  input: WebMethods[K][0],
) => Promise<WebMethods[K][1]>

export type WebProfile = Pick<WebEmployee, 'id' | 'name' | 'duty' | 'mode'>

// The host reconstructs this projection before every request. URLs, field names, values,
// cookies, fingerprints, and instructions for navigating a website stay in the desktop.
export function webProfiles(input: WebProfile[]): WebProfile[] {
  if (!Array.isArray(input) || input.length > 100) throw Error('可用网页员工最多 100 位。')
  const seen = new Set<string>()
  return input.map(({ id, name, duty, mode }) => {
    if (
      typeof id !== 'string' ||
      !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id) ||
      seen.has(id) ||
      typeof mode !== 'string' ||
      !Object.hasOwn(workKinds, mode) ||
      [name, duty].some(
        (s) => typeof s !== 'string' || !s.trim() || unsafeProfile(s) || containsWebAddress(s),
      ) ||
      name.length > 40 ||
      duty.length > 240
    )
      throw Error('网页员工职责或名称无效，请检查员工档案。')
    seen.add(id)
    return { id, name, duty, mode }
  })
}

// Do not let a pasted bare business address become part of the model-facing profile.
export function containsWebAddress(value: string) {
  return /:\/\/|[\p{L}\p{N}-]{1,63}\.(?:\p{L}{2,}|xn--[a-z0-9-]+)|(?:\d{1,3}\.){3}\d{1,3}|(?:localhost|\[[a-f0-9:]+\])(?=[:\/\s]|$)/iu.test(
    value.normalize('NFKC'),
  )
}

// Ignore retired synthetic sites on upgrade. Never navigate to them.
export function retiredWebsite(value: unknown) {
  const row = value as Partial<WebEmployee> | null
  const starts = [row?.source?.start, row?.target?.start].filter(Boolean)
  return (
    starts.length > 0 &&
    starts.every(
      (start) => start === 'https://orders.jagent.invalid/' || start === 'https://desk.jagent.invalid/',
    )
  )
}

export function website(value: string) {
  const raw = value.trim()
  if (
    !raw ||
    raw.length > 512 ||
    /[\s\\?#\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/.test(raw) ||
    raw.startsWith('/') ||
    (/^(?:https?:|[a-z][\w+.-]*:\/\/)/i.test(raw) && !/^https:\/\/[^/]/i.test(raw))
  )
    throw Error('请输入系统的 HTTPS 入口网址，去掉查询参数和登录凭据。')
  let url: URL
  try {
    url = new URL(raw.includes('://') ? raw : 'https://' + raw)
  } catch {
    throw Error('请检查系统网址。')
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    /[,;=]/.test(url.hostname) ||
    !url.hostname ||
    url.origin === 'null'
  )
    throw Error('仅支持 HTTPS 网页，请不要把账号或密码写在网址里。')
  if (/(^|\.)invalid\.?$/i.test(url.hostname)) throw Error('请输入有效的业务系统网址。')
  if (url.href.length > 512 || /%|;|=/.test(url.pathname) || hasLoginLink(url.pathname))
    throw Error('请填写业务系统首页，不要粘贴带登录凭据的链接。')
  // Only a scheme, host and port can be kept. Paths can contain transient login and record IDs.
  return url.origin + '/'
}

export const workKinds = {
  read: {
    label: '查询汇总',
    icon: 'chart',
    name: '订单日报助理',
    desc: '读出当前页的指定列，按字段汇总',
  },
  fill: {
    label: '表单录入',
    icon: 'sheet',
    name: '客户登记助理',
    desc: '从你提供的资料中按字段填入空白表单',
  },
  transfer: {
    label: '跨系统转填',
    icon: 'swap',
    name: '订单跟进助理',
    desc: '从一张表里选一行，转填到另一个系统',
  },
} as const

export function checkFields(fields: FieldShape[], available: FieldShape[]) {
  if (
    !Array.isArray(fields) ||
    !fields.length ||
    fields.length > 12 ||
    new Set(fields.map((f) => f.label)).size !== fields.length ||
    fields.some((f) => !available.some((a) => f.label === a.label && f.type === a.type))
  )
    throw Error('网页字段已变化，请重新核对。')
}

export function checkRecipe(recipe: WebEmployee): WebEmployee {
  const { mode, mapping, id } = recipe
  if (
    typeof mode !== 'string' ||
    typeof id !== 'string' ||
    !Object.hasOwn(workKinds, mode) ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
  )
    throw Error('网页员工无效。')
  function label(value: string) {
    if (typeof value !== 'string' || !value.trim() || value.length > 40 || /[\p{Cc}\p{Cf}]/u.test(value))
      throw Error('名称或字段标签无效，最多 40 字。')
    return value.trim()
  }
  function approved(page: WebPage | undefined, kind: PageKind) {
    if (!page || typeof page.fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(page.fingerprint))
      throw Error('请重新识别业务网页。')
    checkFields(page.fields, page.fields)
    const fields = page.fields.map(({ label: text, type }) => {
      if (
        kind === 'source'
          ? type !== 'column'
          : !['text', 'textarea', 'select', 'date', 'number'].includes(type)
      )
        throw Error('不支持该控件。')
      return { label: label(text), type }
    })
    const start = website(page.start)
    checkFields(fields, fields)
    return { start, fingerprint: page.fingerprint, fields }
  }
  const name = label(recipe.name)
  if (/[，。；@、,;:：]/.test(name) || /^(主\s*agent|atlas)$/i.test(name))
    throw Error('请为员工设置独立的名称，不含 @ 或分隔符。')
  // Older local-only profiles remain private until explicitly enabled from their editor.
  const legacy = !('duty' in recipe) && typeof (recipe as { trigger?: unknown }).trigger === 'string'
  const duty = legacy ? workKinds[mode].desc : recipe.duty
  const automatic = legacy ? false : recipe.automatic
  if (
    typeof duty !== 'string' ||
    !duty.trim() ||
    duty.length > 240 ||
    typeof automatic !== 'boolean' ||
    unsafeProfile(duty) ||
    containsWebAddress(duty) ||
    unsafeProfile(name) ||
    // Old names may contain a host. Keep these recipes usable only on this machine,
    // including after the first save converts the directory to the new format.
    (automatic && containsWebAddress(name))
  )
    throw Error('请填写不含网址和登录信息的日常职责，最多 240 字。')
  const source = mode === 'fill' ? undefined : approved(recipe.source, 'source')
  const target = mode === 'read' ? undefined : approved(recipe.target, 'target')
  if (
    !Array.isArray(mapping) ||
    mapping.length !== (source && target ? target.fields.length : 0) ||
    mapping.some((i) => !Number.isInteger(i) || i < 0 || !source || i >= source.fields.length)
  )
    throw Error('请为每个目标字段选择来源。')
  return {
    id,
    mode,
    name,
    duty: duty.trim(),
    automatic,
    source,
    target,
    mapping: [...mapping],
  }
}

function withoutGreeting(text: string) {
  // An explicit addressee takes precedence over duty words in the task.
  // Only strip a short list of addressing phrases immediately before @.
  const at = text.search(/[@＠]/)
  if (at > 0 && at <= 56) {
    const prefix = text.slice(0, at).replace(/[\s，,]/g, '')
    if (
      /^(?:(?:请|这次|本次|先|就|帮我|麻烦你|麻烦|替我|拜托|给我|帮忙)){0,4}(?:只|仅|只要|仅仅)?(?:交给|交由|转给|派给|分派给|分配给|委派给|指派给|派发给|委托给|委托|指派|安排|让|请|由|找|给)$/.test(
        prefix,
      )
    )
      return text.slice(at)
  }
  return text.replace(/^(?:(?:请|帮我|帮忙|麻烦你|麻烦|替我|给我|拜托|让|找)[\s，,]*){1,4}/, '')
}

// undefined means no explicit mention. An empty result means someone was named
// but could not be resolved. Resolve against the whole directory before eligibility.
export function mentionedEmployees<T extends { name: string }>(rows: T[], task: string): T[] | undefined {
  return resolveMentions(rows, task)?.people
}

// Keep the original message for delivery and privacy checks. Only the remaining
// request describes the job, even when the employee is called “CRM 专员”.
export function resolveMentions<T extends { name: string }>(rows: T[], task: string) {
  let rest = withoutGreeting(task.trim())
  if (!/^[@＠]/.test(rest)) return
  const matches: T[] = []
  const spans: { person: T; start: number; end: number }[] = []
  const limit = task.trimEnd().length
  while (/^[@＠]/.test(rest)) {
    const candidates = rows
      .filter((e) => {
        if (!rest.startsWith(e.name, 1)) return false
        const tail = rest.slice(1 + e.name.length)
        return !tail || /^[\s，,。:：、！!?？]/.test(tail)
      })
      .sort((a, b) => b.name.length - a.name.length)
    const found = candidates[0]
    if (!found || candidates[1]?.name === found.name) return { people: [] as T[], body: task, spans }
    if (!matches.includes(found)) matches.push(found)
    const start = limit - rest.length
    const nameEnd = start + 1 + found.name.length
    rest = rest.slice(1 + found.name.length).replace(/^[\s，,。:：、！!?？]+/, '')
    // Remove separators between names together. Keep the author's original indentation
    // and punctuation after the last separator inserted by the picker.
    const boundary = limit - rest.length
    const end = rest && !/^[@＠]/.test(rest) ? Math.min(nameEnd + 1, boundary) : boundary
    spans.push({ person: found, start, end })
  }
  return { people: matches, body: rest, spans }
}

// Only an explicit mention can attach raw, locally labelled values to a browser workflow.
export function employeeMessage(entry: Pick<WebEmployee, 'name'>, task: string) {
  const address = resolveMentions([entry], task)
  return address?.people.length === 1 ? address.body : undefined
}

export function isWebSetup(task: string) {
  return /^(?:请)?(?:我(?:想要|想|要|需要))?(?:帮我|给我|替我)?(?:新建|创建|添加|建|生成)(?:一个|一位|个)?网页员工[。！! ]*$/.test(
    task.trim(),
  )
}

// Parse user-supplied labelled lines only. Leave missing or repeated fields for the user to review.
export function draftValues(fields: FieldShape[], text: string) {
  const entries = new Map<string, string>()
  for (const part of text.split(/[\n;；]/)) {
    const m = /^\s*([^:：\n]{1,40})\s*[:：]\s*(.*)$/.exec(part)
    if (m) {
      const key = m[1].trim()
      entries.set(key, entries.has(key) ? '' : m[2].trim())
    }
  }
  return fields.map((f) => entries.get(f.label) ?? '')
}

// Recheck field mapping and row identity just before the transfer.
export function mappedValues(row: string[], mapping: number[]) {
  return mapping.map((i) => {
    if (!Number.isInteger(i) || i < 0 || i >= row.length) throw Error('来源记录的列数已变化。')
    return row[i]
  })
}
export function sameRecord(before: string[] | undefined, after: string[] | undefined) {
  return (
    !!before && !!after && before.length === after.length && before.every((value, i) => value === after[i])
  )
}

export function summarize(sheet: Sheet, index: number) {
  const groups = new Map<string, number>()
  for (const row of sheet.rows) {
    const text = row[index] || '（空值）'
    groups.set(text, (groups.get(text) ?? 0) + 1)
  }
  return [...groups].sort((a, b) => b[1] - a[1])
}
