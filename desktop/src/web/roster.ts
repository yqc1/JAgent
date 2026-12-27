import { useState } from 'react'
import { checkRecipe, type WebEmployee } from '../../shared/web-employee'
import { validateEmployee, type Employee } from '../../shared/employees'

function directory<T>(key: string, validate: (input: T) => T) {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(rows)) return { entries: rows.map(validate), damaged: false }
  } catch {
    /* A damaged directory must never be overwritten. */
  }
  return { entries: [] as T[], damaged: true }
}
function useDirectory<T extends { id: string }>(key: string, validate: (input: T) => T) {
  const [state, set] = useState(() => directory(key, validate))
  function commit(next: T[]) {
    if (state.damaged) throw Error('无法读取员工档案，已暂停本地保存。')
    localStorage.setItem(key, JSON.stringify(next))
    set({ entries: next, damaged: false })
  }
  return { ...state, commit, remove: (id: string) => commit(state.entries.filter((row) => row.id !== id)) }
}
export function useRoster(namespace: string) {
  const web = useDirectory('web-employees:' + namespace, checkRecipe)
  const text = useDirectory('text-employees:' + namespace, validateEmployee)
  const entries = web.entries
  const people = text.entries
  function available(employee: { id: string; name: string }, triggers: string[], replace?: string) {
    if (web.damaged || text.damaged) throw Error('员工档案受损，已暂停新增。')
    const duplicate = [...entries, ...people].some(
      (row) => row.id !== replace && (row.name === employee.name || row.id === employee.id),
    )
    if (duplicate) throw Error('此员工名称已被使用，请换一个。')
    if (
      entries.some((row) => row.id !== replace && triggers.includes(row.trigger)) ||
      people.some((row) => row.id !== replace && row.triggers.some((t) => triggers.includes(t)))
    )
      throw Error('另一位员工已使用这句接活用语，请换一个。')
  }
  return {
    entries,
    people,
    damaged: web.damaged || text.damaged,
    create(input: WebEmployee, replace?: string) {
      const employee = checkRecipe(input)
      if (replace && (!entries.some((row) => row.id === replace) || replace !== employee.id))
        throw Error('网页员工档案已变化。')
      available(employee, [employee.trigger], replace)
      web.commit(replace ? entries.map((e) => (e.id === replace ? employee : e)) : [...entries, employee])
      return employee
    },
    savePerson(input: Employee, previous?: Employee) {
      const e = validateEmployee(input)
      if (previous && (!people.includes(previous) || e.id !== previous.id))
        throw Error('员工已变更，请重新打开。')
      available(e, e.triggers, previous?.id)
      text.commit(previous ? people.map((row) => (row === previous ? e : row)) : [...people, e])
      return e
    },
    remove: web.remove,
    removePerson: text.remove,
  }
}
