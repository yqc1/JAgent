import { hasCredential, unsafeLink } from './employee-privacy.ts'
import {
  creationIdea,
  hireRequest,
  requestsSolo,
  matchStaff,
  routineIdea,
  type Employee,
  type EmployeeIdea,
} from './employees.ts'
import {
  isWebSetup,
  resolveMentions,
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
  | { kind: 'model'; staff: Employee[]; solo: boolean; hire?: EmployeeIdea; suggestion?: EmployeeIdea }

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

// Keep management at the main agent even if an existing employee matches the duty.
function management(text: string) {
  const request = withoutDocuments(text.split(/\n/, 1)[0]).replace(
    /“[^“”]*”|「[^「」]*」|"[^"]*"|《[^《》]*》/g,
    '',
  )
  const match = hireRequest.exec(request)
  if (match) {
    const prefix = request.slice(0, match.index)
    if (
      /(?:不要|不用|不想|别|勿|无需|拒绝|不能|禁止|不必|不需要|取消)(?:再|现在|直接|先|你|帮我|给我|替我|去|\s){0,8}$/.test(
        prefix,
      ) ||
      /^(?:比如|例如|假设|解释|介绍|什么是)|(?:怎么|如何|怎样)(?:创建|新建|添加)/.test(request) ||
      /(?:吗|么)[？?]?$/.test(request)
    )
      return 'main'
    return 'create'
  }
  if (
    /(?:员工|助理|助手|专员|同事)(?:名册|名单|列表|清单|目录|档案)|(?:哪些|哪个|几位|多少|几个|什么|列出|查看|列举|查询|看看|已有|现有|所有|当前|有无|有没有).{0,20}(?:员工|助理|助手|专员)|(?:员工|助理|助手|专员).{0,24}(?:是谁|有哪些|有谁|多少|几位|几个|哪位)|(?:停用|启用|移除|编辑|删除|修改|更改|更新|改名).{0,18}(?:员工|助理|助手|专员)/.test(
      request,
    )
  )
    return 'main'
}

function privateInput(text: string) {
  if (hasCredential(text)) return true
  return (
    hiring.test(text) &&
    /密码|密钥|验证码|[账帐][号户]|口令|令牌|password|passwd|api[-_ ]?key|client[-_]?secret/i.test(text)
  )
}

export function protectDraft(route: Route) {
  return route.kind === 'web' || route.kind === 'person' || (route.kind === 'check' && !route.reason)
}

export function employeeRoute(
  roster: Roster | undefined,
  task: string,
  options: { auto: boolean; solo: boolean; allowModel: boolean; localOnly?: boolean; createTool?: boolean },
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
  if (web) return { kind: 'web', setup: web, hint: '创建网页员工' }
  if (!roster) return direct
  if (hiring.test(text) && /登录|登陆/.test(text))
    return { kind: 'check', hint: '请去掉登录信息，涉及业务系统可直接创建网页员工' }
  const idea = creationIdea(text)
  if (idea && !options.createTool) return { kind: 'person', idea, hint: '核对员工职责' }
  const named = address?.people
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
  // A direct mention outranks keyword guesses. File tasks like “新建日报，再编辑” are not hiring requests.
  if (named && !options.solo && (!options.auto || named.some((p) => 'active' in p && !p.active)))
    return {
      kind: 'check',
      reason: 'mention',
      hint: options.auto ? '员工已停用，请核对名称' : '请启用自动协作后再点名',
      allowModel: true,
    }
  if (options.createTool && address && !options.solo && management(address.body) === 'create')
    return {
      kind: 'check',
      reason: 'mention',
      hint: '仅主 Agent 可创建员工，请移除点名后再发送',
      allowModel: true,
    }
  // Only a request to the main agent can bring up a hiring proposal.
  if (options.createTool && !named) {
    const intent = management(text)
    if (intent === 'main') return { ...direct, solo: true }
    if (intent === 'create' || idea)
      return { ...direct, hire: idea ?? { name: '', duty: '', triggers: [], rules: '' } }
  }
  if (requestsSolo(text)) return { ...direct, solo: true }
  const staff = options.auto && !options.solo ? matchStaff(roster.people, text) : []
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
