// Website employees are local, explicit recipes. They never contain a login session or example records.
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
  trigger: string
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

export const trainingSites: Record<PageKind, string> = {
  source: 'https://orders.jagent.invalid/',
  target: 'https://desk.jagent.invalid/',
}

// Keep chat and saved website recipes in sync on session identifiers, including
// servlet URL rewriting. Also check escaped names before any model routing.
export function hasLoginLink(value: string) {
  let link = value
  for (let i = 0; i < 3; i++) {
    if (
      /(?:https?:)?\/\/[^/\s]*@|[?&#;](?:key|sig|sid|sso|jwt|sso[-_]?ticket|auth)(?:=|%|:)|[?&#/;](?:j?session(?:[-_]?id)?|(?:api|access|private|secret)[-_]?key|(?:refresh|access|auth|id|api|bearer|csrf|session)?[-_]?token|magic[-_]?link|password|passwd|ticket|(?:oauth|auth)?[-_]?code|assertion|samlresponse|client[-_]?secret|signature|x-amz-signature)(?:[=/:;?&#]|%|$)/i.test(
        link,
      )
    )
      return true
    if (!/%[0-9a-f]{2}/i.test(link)) break
    try {
      link = decodeURIComponent(link)
    } catch {
      return true
    }
  }
  return false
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
  if (/^(?:.*\.)?jagent\.invalid\.?$/i.test(url.hostname) && !Object.values(trainingSites).includes(url.href))
    throw Error('练习系统地址无效。')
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
    trigger: '整理订单日报',
    desc: '读出当前页的指定列，按字段汇总',
  },
  fill: {
    label: '表单录入',
    icon: 'sheet',
    name: '客户登记助理',
    trigger: '登记客户',
    desc: '从你提供的资料中按字段填入空白表单',
  },
  transfer: {
    label: '跨系统转填',
    icon: 'swap',
    name: '订单跟进助理',
    trigger: '登记订单跟进',
    desc: '从一张表里选一行，转填到另一个系统',
  },
} as const

export function isPractice(employee: Pick<WebEmployee, 'source' | 'target'>) {
  return employee.source?.start === trainingSites.source || employee.target?.start === trainingSites.target
}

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
      throw Error('请填写员工名称和接活用语，最多 40 字。')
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
    if (Object.values(trainingSites).includes(start) && start !== trainingSites[kind])
      throw Error('练习系统类型不匹配。')
    checkFields(fields, fields)
    return { start, fingerprint: page.fingerprint, fields }
  }
  const name = label(recipe.name)
  if (/[，。；@、,;:：]/.test(name) || /^(主\s*agent|atlas)$/i.test(name))
    throw Error('请为员工设置独立的名称，不含 @ 或分隔符。')
  const trigger = label(recipe.trigger)
  if (trigger.startsWith('@') || isWebSetup(trigger)) throw Error('请换一句能说明员工职责的接活用语。')
  const source = mode === 'fill' ? undefined : approved(recipe.source, 'source')
  const target = mode === 'read' ? undefined : approved(recipe.target, 'target')
  if (source && target && (source.start === trainingSites.source) !== (target.start === trainingSites.target))
    throw Error('练习和真实业务请分开使用。')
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
    trigger,
    source,
    target,
    mapping: [...mapping],
  }
}

function withoutGreeting(text: string) {
  // An explicit addressee takes precedence over duty words in the task.
  // Only strip a short list of addressing phrases immediately before @.
  const at = text.indexOf('@')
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
  if (!rest.startsWith('@')) return
  const matches: T[] = []
  while (rest.startsWith('@')) {
    const candidates = rows
      .filter((e) => {
        if (!rest.startsWith('@' + e.name)) return false
        const tail = rest.slice(1 + e.name.length)
        return !tail || /^[\s，,。:：、！!?？]/.test(tail)
      })
      .sort((a, b) => b.name.length - a.name.length)
    const found = candidates[0]
    if (!found || candidates[1]?.name === found.name) return { people: [] as T[], body: task }
    if (!matches.includes(found)) matches.push(found)
    rest = rest.slice(1 + found.name.length).replace(/^[\s，,。:：、！!?？]+/, '')
  }
  return { people: matches, body: rest }
}

// Resolve explicit names first. Friendly prefixes can be dropped, but never infer a write from a fuzzy match.
export function employeeMessage(entry: Pick<WebEmployee, 'name' | 'trigger'>, task: string) {
  const text = task.trim()
  const clean = withoutGreeting(text)
  for (const message of [text, clean]) {
    for (const prefix of message.startsWith('@') ? ['@' + entry.name] : [entry.trigger]) {
      if (message === prefix) return ''
      if (message.startsWith(prefix) && /^[\s，,。:：！!?？]/.test(message.slice(prefix.length)))
        return message.slice(prefix.length).replace(/^[\s，,。:：！!?？]+/, '')
    }
  }
  return undefined
}
export function matchEmployees(roster: WebEmployee[], task: string) {
  return mentionedEmployees(roster, task) ?? roster.filter((e) => employeeMessage(e, task) !== undefined)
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

// The browser walkthrough and desktop use the same field mapping and optimistic row check.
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
