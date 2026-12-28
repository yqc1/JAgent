import { unsafeProfile } from './employee-privacy.ts'

export type Employee = {
  id: string
  name: string
  duty: string
  automatic: boolean
  rules: string
  active: boolean
}
export type EmployeeIdea = Pick<Employee, 'name' | 'duty' | 'rules'>

export function validateEmployee(input: Employee): Employee {
  function short(text: string, max: number) {
    if (typeof text !== 'string' || !text.trim() || text.length > max || /[\p{Cc}\p{Cf}]/u.test(text))
      throw Error('请填写有效的员工名称。')
    return text.trim()
  }
  if (
    !input ||
    typeof input.id !== 'string' ||
    !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(input.id) ||
    typeof input.active !== 'boolean' ||
    typeof input.automatic !== 'boolean'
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
  if ([name, input.duty, input.rules].some(unsafeProfile))
    throw Error('员工档案不能包含凭据、带登录信息的链接或隐藏字符。')
  return {
    id: input.id,
    name,
    duty: input.duty.trim(),
    rules: input.rules.trim(),
    automatic: input.automatic,
    active: input.active,
  }
}

export function assignmentFor(e: Employee) {
  return { id: e.id, name: e.name, brief: [e.duty, e.rules].filter(Boolean).join('\n') }
}
