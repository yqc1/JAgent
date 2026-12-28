import { unsafeProfile } from './employee-privacy.ts'
import { isWebSetup, mentionedEmployees } from './web-employee.ts'

export type Employee = {
  id: string
  name: string
  duty: string
  triggers: string[]
  rules: string
  active: boolean
}
export type EmployeeIdea = Pick<Employee, 'name' | 'duty' | 'triggers' | 'rules'>

export function validateEmployee(input: Employee): Employee {
  function short(text: string, max: number) {
    if (typeof text !== 'string' || !text.trim() || text.length > max || /[\p{Cc}\p{Cf}]/u.test(text))
      throw Error('请检查名称与接活关键词。')
    return text.trim()
  }
  if (
    !input ||
    typeof input.id !== 'string' ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(input.id) ||
    typeof input.active !== 'boolean'
  )
    throw Error('员工档案无效。')
  const name = short(input.name, 40)
  if (/[，。；@、,;:：]/.test(name) || /^(主\s*agent|atlas)$/i.test(name))
    throw Error('请为员工设置独立的名称，不含 @ 或分隔符。')
  if (
    typeof input.duty !== 'string' ||
    !input.duty.trim() ||
    input.duty.length > 600 ||
    typeof input.rules !== 'string' ||
    input.rules.length > 1600
  )
    throw Error('请填写职责，最多 600 字。工作要求最多 1600 字。')
  if (!Array.isArray(input.triggers) || input.triggers.length > 8)
    throw Error('每位员工最多可用 8 个接活关键词。')
  const triggers = [...new Set(input.triggers.map((t) => short(t, 40)))]
  if (new Set(triggers.map((t) => t.toLowerCase())).size !== triggers.length)
    throw Error('请合并重复的接活关键词。')
  if (triggers.some((t) => /[、,，；;]/.test(t))) throw Error('请把接活关键词逐个填写。')
  if ([name, input.duty, input.rules, ...triggers].some(unsafeProfile))
    throw Error('员工档案不能包含凭据、带登录信息的链接或隐藏字符。')
  if (triggers.some((t) => t.length < 2 || t.startsWith('@') || isWebSetup(t)))
    throw Error('接活关键词需要至少两个字，不能以 @ 开头。')
  return {
    id: input.id,
    name,
    duty: input.duty.trim(),
    rules: input.rules.trim(),
    triggers,
    active: input.active,
  }
}

// A small local parser can propose settings. Neither model text nor pasted instructions create accounts.
export function routineIdea(task: string): EmployeeIdea | undefined {
  const text = task.trim()
  if (
    !/^(?:我|我们|我平时|我的工作是|日常工作)[^。！？\n]{0,24}(?:每天|每日|每周|每(?:个)?星期|每月|经常|反复|定期|每次)/.test(
      text,
    ) ||
    text.length > 350 ||
    /不要|不用|不想|密码|密钥|登录|账号|https?:\/\//i.test(text)
  )
    return
  return ideaFor(text)
}
function ideaFor(text: string, designation = ''): EmployeeIdea {
  const ideas: Array<[RegExp, string, string[], string, string]> = [
    [
      /git\b|提交记录|提交日报/i,
      'Git 日报助理',
      ['Git 日报', '今日提交', '总结提交', '提交日报'],
      '根据当前仓库的本地 Git 提交记录整理日报。',
      '用 git_log 核对提交时间和编号。按改动主题汇总，标明提交编号。没有记录时如实说明，不猜测未提交的工作。',
    ],
    [
      /周报|工作进展|(?:每周|本周|这周|星期)(?!.*(?:会议|纪要|开会|例会|客户|客服|投诉|反馈|风险|审查|复核))/,
      '周报助理',
      ['周报', '本周进展', '这周的进展', '本周的进展', '本周工作'],
      '把我提供的工作记录整理为周报。',
      '按本周进展、风险、下周计划分段。没有依据的日期和负责人标为待确认。',
    ],
    [
      /会议|纪要|开会|例会/,
      '纪要助理',
      ['会议纪要', '会议记录', '整理会议', '整理纪要'],
      '梳理会上的决定和后续待办。',
      '分开记录已决定和待讨论事项，逐条标明负责人和截止日期，缺失信息写待确认。',
    ],
    [
      /客户|客服|投诉|反馈/,
      '客户跟进助理',
      ['客户反馈', '客户跟进', '回复客户'],
      '根据提供的客户反馈整理诉求、证据和回复草稿。',
      '不承诺退款、时间或其他外部操作。',
    ],
    [
      /风险|审查|复核/,
      '风险核对助理',
      ['核对风险', '风险复核', '审查风险'],
      '核对依据、矛盾和风险。',
      '按影响程度排序，并注明依据和缺少的材料。',
    ],
    [
      /日报|每天|每日/,
      '日报助理',
      ['日报', '今天的进展', '今日进展'],
      '整理当天的工作记录。',
      '输出完成项、待办和需要协助的问题。',
    ],
  ]
  const match = ideas.find(([re]) => re.test(designation || text))
  if (!match) return { name: designation, duty: '', rules: '', triggers: [] }
  const [, name, triggers, duty, rules] = match
  return { name: designation || name, duty, rules, triggers }
}

// Require the action and role in one clause. “编辑” also describes a file operation.
export const hireRequest =
  /(?:创建|新建|建(?!议|设|筑)|添加|生成|新增)[^\n。，,；;！？!?]{0,60}?(?:员工(?!手册|文档)|助理|助手|专员|顾问|分析师|(?<!再|并|后|交给|继续|进行)编辑(?=$|出来|[\s，,。；;！？!?吧把呀啊呢])|秘书)/

export function creationIdea(task: string): EmployeeIdea | undefined {
  const text = task
    .trim()
    .replace(/(员工|助理|助手|专员|顾问|分析师|编辑|秘书)(?:出来)?[吧把呀啊呢]+(?=[。！!]?$)/, '$1')
  if (
    text.length > 640 ||
    !hireRequest.test(text) ||
    /https?:\/\/|密码|密钥|验证码|登录/.test(text) ||
    /^(?:不要|不用|不想|例如|比如)/.test(text) ||
    isWebSetup(text)
  )
    return
  const explicit =
    /^(?:(?:我|我们)(?:每|平时|日常|的工作)[^。！？\n]{1,180}[，,。；]\s*)?(?:请\s*)?(?:我(?:想要|想|要|需要)\s*)?(?:帮我|给我|替我)?(?:创建|新建|添加|建|新增|生成)(?:一个|一位|个|位)?\s*([^，,。\n：:；;！!？?]{0,32}?(?:员工|助理|助手|专员|顾问|分析师|编辑|秘书))(?:[，,。\n：:；;！!\s]+([\s\S]*))?$/.exec(
      text,
    )
  if (!explicit) {
    if (
      /(?:帮我|给我|替我|请)(?:创建|新增|建)(?:一个|一位|个|位)?员工(?:出来)?[吧把啊呀呢！!。 ]*$/.test(
        text,
      ) &&
      !/不要|别|不用/.test(text)
    )
      return ideaFor(text)
    return
  }
  const raw = explicit[1].trim()
  if (raw.includes('网页')) return
  const designation = /^(?:文字|数字|普通|日常|新)?员工$/.test(raw) ? '' : raw
  const suggested = ideaFor(text, designation)
  const stated = explicit[2]?.trim().replace(/^(?:负责|帮我|用于)\s*/, '')
  if (stated) suggested.duty = stated.slice(0, 600)
  if (!suggested.triggers.length && designation) {
    const word = designation.replace(/(?:员工|助理|助手|专员|顾问|分析师|编辑|秘书)$/, '')
    if (word.length >= 2) suggested.triggers = [word]
  }
  return suggested
}

export function requestsSolo(text: string) {
  if (
    /\b(?:do\s+not|don't|don’t|never|no)\s+(?:auto[- ]?)?(?:delegate|delegation|assign|collaboration|teamwork|agents?)\b/i.test(
      text,
    )
  )
    return true
  const opening = text
    .trim()
    .replace(/“[^“”]*”|「[^「」]*」|"[^"]*"|《[^《》]*》/g, '')
    .replace(/[\t ]+/g, '')
  if (
    /^(?:(?:请|这次|本次|今天|先|你|主Agent)[，,\s]*){0,6}(?:自己|独立|单独|无需|不必|仅由(?!@)|只由(?!@)|只做方案|只给方案)/i.test(
      opening,
    )
  )
    return true
  if (
    /(?:只|仅)(?:由|让|要|给)?(?:主Agent|你)|(?:主Agent|你|本次|这次)(?:自己|独立|单独|亲自|来就[好行])/i.test(
      opening,
    )
  )
    return true
  // A refusal can come after the task and name a specific person. Limit scope
  // to the same clause so "不要编造数据，交给小周" does not switch modes.
  const deny =
    /(?:(?<![分特区鉴类个识])别(?!的|人)|无需|禁止|禁用|关闭|取消|勿|谢绝|不(?=要|用|需|想|允许|再|可|得|能|准|愿|希望|会|去|让|交|必|打算|分|转|派|协|召|找|安排|调用|麻烦|拆|委|外包|劳烦|给))/g
  const delegate =
    /分工|协作|合作|派|分[给配发]|转[给交派发]|安排|调用|交给|委托|外包|拆分|协同|接手|找人|麻烦|劳烦|参与|插手|协助|帮忙|跟进|介入|处理|执行|来做|员工|助理|助手|同事|他人|别人|其他人|agent/i
  for (const refusal of opening.matchAll(deny)) {
    const tail = opening
      .slice(refusal.index + refusal[0].length, refusal.index + 90)
      .split(/[，,。！？!?；;\n]/, 1)[0]
    // “不要遗漏未处理事项” is an instruction about the result.
    if (
      /^(?:要|再|允许|可|得|能|准|应该)*(?:遗漏|漏掉|忽略|跳过|忘记|编造|捏造|虚构|伪造|删掉|删除|修改|更改|隐瞒|省略|漏写)/.test(
        tail,
      )
    )
      continue
    if (delegate.test(tail)) return true
  }
  return false
}

export function matchStaff(list: Employee[], task: string) {
  const text = task.trim()
  if (!text || requestsSolo(text) || /^(?:别|不要|不用)/.test(text)) return []
  const named = mentionedEmployees(list, text)
  if (named) return named.every((e) => e.active) ? named : []
  const active = list.filter((e) => e.active)
  // Only the opening request can trigger delegation. Exclude quoted material and pasted data.
  const opening = text
    .split(/[\n:：]/, 1)[0]
    .slice(0, 180)
    .replace(/“[^“”]*”|「[^「」]*」|"[^"]*"|《[^《》]*》/g, '')
  if (!opening || /^(?:如何|什么是|为什么|怎么|请问|解释|介绍|创建|新建|添加)/.test(opening)) return []
  return active.filter((e) => e.triggers.some((term) => opening.toLowerCase().includes(term.toLowerCase())))
}
export function assignmentFor(e: Employee) {
  return { id: e.id, name: e.name, brief: [e.duty, e.rules].filter(Boolean).join('\n') }
}
