import {
  creationIdea,
  requestsSolo,
  matchStaff,
  routineIdea,
  type Employee,
  type EmployeeIdea,
} from './employees.ts'
import {
  hasLoginLink,
  isWebSetup,
  mentionedEmployees,
  matchEmployees,
  website,
  type WebEmployee,
  type WebMode,
  type PageKind,
} from './web-employee.ts'

type Roster = { entries: WebEmployee[]; people: Employee[]; damaged: boolean }
type WebsiteIdea = { mode: WebMode; addresses: Partial<Record<PageKind, string>> }
type Route =
  | { kind: 'person'; idea: EmployeeIdea; hint: string }
  | { kind: 'web'; employee?: WebEmployee; setup?: WebsiteIdea; hint: string }
  | { kind: 'check'; hint: string; allowModel?: boolean; reason?: 'mention' | 'capacity' }
  | { kind: 'model'; staff: Employee[]; solo: boolean; suggestion?: EmployeeIdea }

function setup(task: string): WebsiteIdea | undefined {
  const text = task.trim()
  const direct =
    /^(?:(?:我|我们)(?:每天|日常|每周|平时|的工作)[^\n]{1,220}[，,。；]\s*)?(?:请\s*)?(?:我(?:想要|想|要|需要)\s*)?(?:帮我|给我|替我)?(?:创建|新建|建|添加|生成|新增)(?:一个|个|一位|位)?[^。\n]{0,50}(?:员工|助理|助手)/.test(
      text,
    )
  if (
    !isWebSetup(text) &&
    !(direct && /(?:网页|网站|业务系统|订单系统|CRM|ERP|办公系统|https?:\/\/)/i.test(text))
  )
    return
  const addresses: Partial<Record<PageKind, string>> = {}
  const links = text.match(/https?:\/\/[^\s，。；、（）<>]+/gi) ?? []
  const mode: WebMode =
    links.length >= 2 || /转填|跨系统|搬运|转录/.test(text)
      ? 'transfer'
      : /填写|录入|填表|登记|表单/.test(text)
        ? 'fill'
        : /查询|汇总|统计|报表|日报|查订单/.test(text)
          ? 'read'
          : 'transfer'
  // Use only safe, explicitly supplied starts. Do not navigate until the person opens the business window.
  for (const [i, raw] of links.slice(0, 2).entries()) {
    try {
      addresses[i === 1 || mode === 'fill' ? 'target' : 'source'] = website(raw)
    } catch {
      /* Request a clean address in the setup form. */
    }
  }
  return { mode, addresses }
}

function appearsToContainForm(rows: WebEmployee[], task: string) {
  if (!/[:：]/.test(task)) return false
  const labels = new Set(rows.flatMap((e) => e.target?.fields.map((f) => f.label) ?? []))
  // Check every delimiter, even in natural prose ("请登记，客户名称：…") and inline lists.
  for (const mark of task.matchAll(/[:：]/g)) {
    const before = task.slice(Math.max(0, mark.index - 100), mark.index).trimEnd()
    for (const label of labels) if (before.endsWith(label)) return true
  }
  return false
}

function unsafeLink(text: string) {
  // Users often paste a bare internal host (with no https:// prefix).
  const words = text.match(/[^\s，。；、（）<>]+/g) ?? []
  return words.some((word) => /[/?&#;]/.test(word) && hasLoginLink(word))
}

const hiring = /(?:创建|新建|建|添加|生成|新增)[^\n。]{0,60}(?:员工|助理|助手|专员|顾问|分析师|编辑|秘书)/

function privateInput(text: string) {
  // A complete pasted instruction must be as safe as one typed letter by letter.
  if (
    /(?:账号|帐户|用户名|username|login)\s*[:：=是为]\s*\S/i.test(text) &&
    /密码|口令|验证码|密钥|password|passwd|\bpwd\b/i.test(text)
  )
    return true
  if (/\b(?:sk-|gh[oprsu]_|github_pat_|Bearer\s+)[a-zA-Z0-9_-]{20,}/i.test(text)) return true
  if (
    /(?:密码|口令|验证码|密钥|令牌|(?:access|refresh|auth|id)[-_]?token|password|passwd|pwd|api[-_ ]?key|client[-_]?secret)["'”]?\s*(?:是|为|[:：=])\s*\S/i.test(
      text,
    )
  )
    return true
  return (
    hiring.test(text) &&
    /密码|密钥|验证码|账号|帐号|口令|令牌|password|passwd|api[-_ ]?key|client[-_]?secret/i.test(text)
  )
}

export function protectDraft(route: Route) {
  return route.kind === 'web' || route.kind === 'person' || (route.kind === 'check' && !route.reason)
}

export function employeeRoute(
  roster: Roster | undefined,
  task: string,
  options: { auto: boolean; solo: boolean; allowModel: boolean; localOnly?: boolean },
): Route {
  const direct: Route = { kind: 'model', staff: [], solo: options.solo }
  const text = task.trim()
  if (!text) return direct
  if (privateInput(text)) return { kind: 'check', hint: '请先移除账号、密钥或登录凭据' }
  const web = roster && setup(text)
  if (web) return { kind: 'web', setup: web, hint: '创建网页员工' }
  if (unsafeLink(text)) return { kind: 'check', hint: '网址可能包含登录凭据，请只保留系统域名' }
  if (!roster) return direct
  if (hiring.test(text) && /登录|登陆/.test(text))
    return { kind: 'check', hint: '请去掉登录信息，涉及业务系统可直接创建网页员工' }
  const idea = creationIdea(text)
  if (idea) return { kind: 'person', idea, hint: '核对员工职责' }
  const named = mentionedEmployees([...roster.entries, ...roster.people], text)
  const matches = named
    ? named.filter((e): e is WebEmployee => 'mode' in e)
    : matchEmployees(roster.entries, text)
  if (matches.length && named && named.length !== matches.length)
    return { kind: 'check', hint: '网页任务仅在本机处理，请单独点名一位网页员工' }
  if (matches.length > 1) return { kind: 'check', hint: '多位网页员工匹配，请用 @员工名称 点名' }
  if (matches.length === 1) return { kind: 'web', employee: matches[0], hint: '交给' + matches[0].name }
  // An explicit override is valid for this unchanged note only. Never forward it to employees.
  if (options.allowModel) return { ...direct, solo: true }
  if (roster.damaged) return { kind: 'check', hint: '员工档案无法读取，请检查发送内容', allowModel: true }
  if (appearsToContainForm(roster.entries, text))
    return { kind: 'check', allowModel: true, hint: '像是网页表单，未匹配接活用语' }
  if (options.localOnly)
    return { kind: 'check', allowModel: true, hint: '这份草稿原本只在本机处理，请核对发送范围' }
  if (named && !named.length)
    return { kind: 'check', reason: 'mention', hint: '未匹配员工，请核对名称', allowModel: true }
  if (requestsSolo(text)) return { ...direct, solo: true }
  const staff = options.auto && !options.solo ? matchStaff(roster.people, text) : []
  if (named && !staff.length && !options.solo)
    return {
      kind: 'check',
      reason: 'mention',
      hint: options.auto ? '员工已停用，请核对名称' : '请启用自动协作后再点名',
      allowModel: true,
    }
  if (staff.length > 4)
    return { kind: 'check', reason: 'capacity', hint: '匹配到超过 4 位员工，请缩小范围或用 @ 点名' }
  if (staff.length) return { ...direct, staff }
  const suggestion = routineIdea(text)
  if (
    !suggestion ||
    roster.people.some(
      (e) => e.name === suggestion.name || e.triggers.some((k) => suggestion.triggers.includes(k)),
    )
  )
    return direct
  return { ...direct, suggestion }
}
