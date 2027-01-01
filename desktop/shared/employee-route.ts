import { hasCredential, unsafeLink } from './employee-privacy.ts'
import type { Employee } from './employees.ts'
const hireRequest =
  /(?:创建|新建|建(?!议|设|筑)|添加|生成|新增)[^\n。，,；;！？!?]{0,60}?(?:员工(?!手册|文档)|助理|助手|专员|顾问|分析师|(?<!再|并|后|交给|继续|进行)编辑(?=$|出来|[\s，,。；;！？!?吧把呀啊呢])|秘书)/
import {
  isWebSetup,
  resolveMentions,
  website,
  type WebEmployee,
  type WebMode,
  type PageKind,
} from './web-employee.ts'

export type Roster = { entries: WebEmployee[]; people: Employee[]; damaged: boolean }

// Describe candidates for an ordinary, unaddressed draft. Never infer a dispatch from the switch alone.
export function staffingHint(
  roster: Roster,
  options: { auto: boolean; collaboration: boolean; web: boolean; knowledge?: 'main' | 'granted' },
) {
  if (options.knowledge === 'main') return '本轮引用仅供主 Agent 使用'
  if (options.knowledge === 'granted') return '本轮引用限已授权的员工使用'
  if (roster.damaged) return '请先检查员工档案'
  if (!options.auto) return '已关闭自动协作'
  if (!options.collaboration || (!roster.people.length && !roster.entries.length)) return '当前仅有主 Agent'
  const local = roster.people.filter((person) => person.active)
  if (local.some((person) => person.automatic) || (options.web && roster.entries.some((e) => e.automatic)))
    return '主 Agent 按需分工'
  if (local.length || (options.web && roster.entries.length)) return '需要协作时，请在开头 @ 点名'
  return '当前没有可参与的员工'
}

type WebsiteIdea = { mode: WebMode; addresses: Partial<Record<PageKind, string>> }
type Route =
  | { kind: 'web'; employee?: WebEmployee; setup?: WebsiteIdea; hint: string }
  | {
      kind: 'check'
      hint: string
      allowModel?: boolean
      reason?: 'mention' | 'web-mention' | 'capacity' | 'task' | 'changed'
      changed?: DraftEmployee
    }
  | { kind: 'model'; staff: Employee[]; solo: boolean }

// Ignore staff words that are part of a document title when inferring intent.
// Never strip file names from the delivered message or privacy checks.
function withoutDocuments(text: string) {
  return text.replace(/(?:员工|助理|助手|专员)(?:手册|文档|[^，,。；;\s.]{0,24}\.[a-z\d]{1,10}\b)/gi, '')
}

function setup(task: string): WebsiteIdea | undefined {
  const text = task.trim()
  // A plain how-to question can go to the main agent. Setup instructions and URLs stay local.
  if (
    /^(?:(?:我)?只是(?:想)?问(?:问|一下)?|请问|我想知道)?(?:如何|怎么|怎样)(?:创建|添加|新建)(?:一个|一位|个)?网页员工[呢啊？?。 ]*$/.test(
      text,
    )
  )
    return
  const intent = text.replace(
    /(?:禁止|不要|不用|无需|别|不得|不允许)(?:打开|访问|操作|使用|启动|调用|依赖)(?:网页|网站|浏览器)/g,
    '',
  )
  // Check the raw destination before filtering document titles. A bare host
  // selects the local wizard but never becomes a navigation target automatically.
  const destination =
    /https?:\/\/|网址|域名|(?:访问|进入|打开|接入|连接|登录|登陆|站点|链接)[^，,。；;\n]{0,48}[\p{L}\d-]\.[\p{L}\d]|(?:[a-z\d-]{1,63}\.){2,8}[a-z]{2,63}\b/iu.test(
      intent,
    )
  const request = withoutDocuments(text)
  const direct =
    hireRequest.test(request) ||
    (hiring.test(text) && (destination || /网页(?:员工|助理|助手)(?!手册|文档)/.test(text))) ||
    /^(?:(?:我|我们)(?:每天|日常|每周|平时|的工作)[^\n]{1,220}[，,。；]\s*)?(?:请\s*)?(?:我(?:想要|想|要|需要)\s*)?(?:帮我|给我|替我)?(?:创建|新建|建|添加|生成|新增)(?:一个|个|一位|位)?[^。\n]{0,50}(?:员工|助理|助手)/.test(
      request,
    )
  if (
    !isWebSetup(text) &&
    !(direct && (destination || /(?:网页|网站|浏览器|网店|业务系统|订单系统|CRM|ERP|办公系统)/i.test(intent)))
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

// Keep the privacy check broad for pasted addresses and credentials.
const hiring =
  /(?:创建|新建|建(?!议|设|筑)|添加|生成|新增)[^\n。]{0,60}(?:员工|助理|助手|专员|顾问|分析师|编辑|秘书)/

function privateInput(text: string) {
  if (hasCredential(text)) return true
  return (
    hiring.test(text) &&
    /密码|密钥|验证码|[账帐][号户]|口令|令牌|password|passwd|api[-_ ]?key|client[-_]?secret/i.test(text)
  )
}

export function protectDraft(route: Route) {
  return route.kind === 'web' || (route.kind === 'check' && (!route.reason || route.reason === 'web-mention'))
}

// Assignment needs an unambiguous name list. Draft privacy still applies if a
// second name is unknown, a pasted instruction has a prefix or the list is malformed.
function mentionsWebsite(entries: WebEmployee[], text: string) {
  if (!entries.length || !/[@＠]/.test(text)) return false
  // Tolerate full-width @, spaces and a missing delimiter after a pasted name.
  // A valid, resolved leading name is stripped by the caller.
  return text
    .split(/[@＠]/)
    .slice(1)
    .some((part) => {
      const start = part.trimStart()
      return entries.some(({ name }) => start.startsWith(name))
    })
}

// Keep the original local profile for each address until the author removes it.
// Drafts are in memory only. Never put these snapshots in the model request.
export type DraftEmployee = { person: Employee; start: number; end: number }
export function draftEmployees(
  roster: Roster,
  text: string,
  previous?: { text: string; employees?: DraftEmployee[] },
) {
  if (!/[@＠]/.test(text)) return
  const rows = [...roster.people, ...roster.entries]
  const known = new Map(previous?.employees?.map(({ person }) => [person.name, person]))
  const address = resolveMentions([...known.values(), ...rows.filter((p) => !known.has(p.name))], text)
  const selected = address?.spans.filter((s): s is DraftEmployee => 'active' in s.person) ?? []
  // While a greeting or a second name is being typed the complete list may
  // be temporarily unparseable. Retain the untouched tokens on either side of
  // the edit. Never find them by searching for another occurrence in the prose.
  if (!address?.people.length && previous?.employees) {
    for (const tag of previous.employees) {
      const { person, start, end } = tag
      if (selected.some((s) => s.person.name === person.name)) continue
      const tip = start + 1 + person.name.length
      if (text.startsWith(previous.text.slice(0, tip)))
        selected.push({ ...tag, end: text.startsWith(previous.text.slice(0, end)) ? end : tip })
      else if (text.endsWith(previous.text.slice(start))) {
        const shift = text.length - previous.text.length
        selected.push({ person, start: start + shift, end: end + shift })
      }
    }
  }
  return selected.length ? selected : undefined
}

export function employeeRoute(
  roster: Roster | undefined,
  task: string,
  options: {
    auto: boolean
    solo: boolean
    allowModel: boolean
    localOnly?: boolean
    employees?: DraftEmployee[]
  },
): Route {
  const direct: Route = { kind: 'model', staff: [], solo: options.solo }
  const text = task.trim()
  if (!text) return direct
  const address = roster && resolveMentions([...roster.entries, ...roster.people], text)
  const web = roster && setup(address?.body ?? text)
  // Website setup already strips unsafe addresses, and never submits to a model.
  const prose = web ? text.replace(/https?:\/\/[^\s，,。；;、（）<>]+/gi, '') : text
  if (privateInput(prose)) return { kind: 'check', hint: '请先移除账号、密钥或登录凭据' }
  if (unsafeLink(prose)) return { kind: 'check', hint: '网址可能包含登录凭据，请只保留系统域名' }
  if (roster && options.employees?.length) {
    const changed = options.employees.find(({ person: p }) => {
      const now = roster.people.find((e) => e.id === p.id)
      return (
        !now ||
        now.name !== p.name ||
        now.duty !== p.duty ||
        now.rules !== p.rules ||
        (address?.people.length && !address.people.includes(now))
      )
    })
    if (changed)
      return {
        kind: 'check',
        reason: 'changed',
        changed,
        hint: '「' + changed.person.name + '」的档案已变化，请删除原点名并重新选择',
      }
    if (!address && !web)
      return { kind: 'check', reason: 'mention', hint: '请把点名放在开头，或删除点名后再发送' }
  }
  if (web) return { kind: 'web', setup: web, hint: '创建网页员工' }
  if (!roster) return direct
  if (hiring.test(text) && /登录|登陆/.test(text))
    return { kind: 'check', hint: '请去掉登录信息，涉及业务系统可直接创建网页员工' }
  // Local checks are limited to data protection and explicit addressing. No staff search is run on prose.
  const named = address?.people
  if (mentionsWebsite(roster.entries, address?.people.length ? address.body : text))
    return { kind: 'check', reason: 'web-mention', hint: '这条消息包含网页员工，请只在开头点名一位网页员工' }
  if (named?.length === 1 && 'mode' in named[0]) {
    if (options.solo || !options.auto)
      return {
        kind: 'check',
        reason: 'web-mention',
        hint: '当前为独立处理。请先开启协作或在我的员工里打开业务窗口。',
      }
    return { kind: 'web', employee: named[0], hint: '在本机交给' + named[0].name }
  }
  if (named?.some((e) => 'mode' in e))
    return { kind: 'check', hint: '网页任务仅在本机处理，请单独点名一位网页员工' }
  if (named && named.length > 4)
    return { kind: 'check', reason: 'capacity', hint: '一次最多点名 4 位员工，请缩小范围' }
  // A bare selection has no work to send, even via the explicit solo fallback.
  if (named?.length && !address?.body) {
    if (named.some((e) => 'active' in e && !e.active))
      return { kind: 'check', reason: 'mention', hint: '点名的员工已停用，请重新选择' }
    if (options.solo || !options.auto)
      return { kind: 'check', reason: 'mention', hint: '当前为独立处理，请补充任务并开启协作，或移除点名' }
    return {
      kind: 'check',
      reason: 'task',
      hint: '已点名 ' + named.map((e) => e.name).join('、') + '，请补充任务',
    }
  }
  // An explicit exception for the unchanged message never enables delegation.
  if (options.allowModel) return { ...direct, solo: true }
  if (roster.damaged) return { kind: 'check', hint: '员工档案无法读取，请检查发送内容', allowModel: true }
  if (appearsToContainForm(roster.entries, text))
    return { kind: 'check', allowModel: true, hint: '可能包含业务表单数据，请在本机打开对应网页员工' }
  if (options.localOnly)
    return { kind: 'check', allowModel: true, hint: '这份草稿原本只在本机处理，请核对发送范围' }
  if (!named) return direct
  if (!named.length)
    return { kind: 'check', reason: 'mention', hint: '未找到点名的员工，请核对名称', allowModel: true }
  if (options.solo || !options.auto || named.some((e) => 'active' in e && !e.active))
    return {
      kind: 'check',
      reason: 'mention',
      hint: !options.auto || options.solo ? '当前为独立处理，请移除点名或开启协作' : '点名的员工已停用',
      allowModel: true,
    }
  return { ...direct, staff: named.filter((e): e is Employee => 'active' in e) }
}
