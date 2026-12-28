import { useCallback, useState } from 'react'
import { inspectLegacy, type ImportReview } from '../../shared/employee-import'
import type { Runtime, EmployeeSnapshot } from '../../shared/contracts'
import { checkRecipe, retiredWebsite, type WebEmployee } from '../../shared/web-employee'
import { validateEmployee, type Employee } from '../../shared/employees'

function directory<T>(key: string, validate: (input: T) => T) {
  try {
    const rows = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(rows))
      return {
        entries: rows
          .filter((row) => !key.startsWith('web-employees:') || !retiredWebsite(row))
          .map(validate),
        damaged: false,
      }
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
type People = EmployeeSnapshot & { damaged: boolean; recovery?: ImportReview }
const rosterKey = (r: Runtime) => r.rosterNamespace ?? r.namespace
const legacy = (runtime: Runtime) => directory('text-employees:' + rosterKey(runtime), validateEmployee)

function checked(snapshot: EmployeeSnapshot): People {
  if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 0) throw Error('员工档案版本错误。')
  return { ...snapshot, entries: snapshot.entries.map(validateEmployee), damaged: false }
}

// Read the former local-only roster just once. A later empty roster means the user removed everyone.
export async function loadEmployees(runtime: Runtime): Promise<People> {
  if (!runtime.personal || !runtime.workspace) return { revision: 0, ...legacy(runtime) }
  const namespace = runtime.namespace
  try {
    const saved = checked(await window.jagent.call('employeeDirectory', { namespace }))
    if (saved.revision || saved.entries.length) return saved
    const web = directory('web-employees:' + rosterKey(runtime), checkRecipe)
    if (web.damaged) return { ...saved, damaged: true }
    const old = inspectLegacy(
      localStorage.getItem('text-employees:' + rosterKey(runtime)) ?? '[]',
      web.entries,
    )
    if (old.invalid || old.overflow) return { ...saved, damaged: true, recovery: old }
    if (!old.entries.length) return saved
    try {
      return checked(
        await window.jagent.call('saveEmployees', {
          namespace,
          snapshot: { revision: 0, entries: old.entries },
        }),
      )
    } catch {
      // Two initial renders might race during upgrade. Only accept the authoritative snapshot.
      const reloaded = checked(await window.jagent.call('employeeDirectory', { namespace }))
      if (reloaded.revision) return reloaded
      return { ...saved, damaged: true }
    }
  } catch {
    return { revision: 0, entries: [], damaged: true }
  }
}

export function useRoster(runtime: Runtime, initial: People) {
  const web = useDirectory('web-employees:' + rosterKey(runtime), checkRecipe)
  const [text, setText] = useState(initial)
  const accept = useCallback((next: People) => {
    setText((current) => {
      if (next.damaged) {
        if (current.revision === 0 && next.recovery && !current.recovery) return next
        return current.damaged ? current : { ...current, damaged: true }
      }
      if (current.revision > next.revision || (!current.damaged && current.revision === next.revision))
        return current
      return next
    })
  }, [])
  const refresh = useCallback(async () => {
    if (runtime.personal && runtime.workspace) accept(await loadEmployees(runtime))
  }, [runtime, accept])
  const entries = web.entries
  const people = text.entries
  async function save(entries: Employee[]) {
    if (text.damaged || web.damaged) throw Error('员工档案受损，已暂停修改。')
    if (!runtime.personal || !runtime.workspace) throw Error('需要先连接个人模型。')
    try {
      const snapshot = await window.jagent.call('saveEmployees', {
        namespace: runtime.namespace,
        snapshot: { revision: text.revision, entries },
      })
      accept(checked(snapshot))
    } catch (error) {
      await refresh()
      throw error
    }
  }
  function available(employee: { id: string; name: string }, replace?: string) {
    if (web.damaged || text.damaged) throw Error('员工档案受损，已暂停新增。')
    const duplicate = [...entries, ...people].some(
      (row) => row.id !== replace && (row.name === employee.name || row.id === employee.id),
    )
    if (duplicate) throw Error('此员工名称已被使用，请换一个。')
  }
  return {
    entries,
    people,
    refresh,
    recovery: text.recovery,
    async recover() {
      if (!text.recovery || text.revision !== 0 || web.damaged || !runtime.workspace)
        throw Error('请刷新后重新核对名册。')
      const snapshot = await window.jagent.call('saveEmployees', {
        namespace: runtime.namespace,
        snapshot: { revision: 0, entries: text.recovery.entries },
      })
      accept(checked(snapshot))
    },
    checkNew(input: Employee) {
      const e = validateEmployee(input)
      available(e)
    },
    damaged: web.damaged || text.damaged,
    create(input: WebEmployee, replace?: string) {
      if (replace && (!entries.some((row) => row.id === replace) || replace !== input.id))
        throw Error('网页员工档案已变化。')
      // A saved web receipt is bound to one approved recipe. Reconfiguration retires that receipt.
      const employee = checkRecipe(replace ? { ...input, id: crypto.randomUUID() } : input)
      if (employee.automatic && entries.filter((row) => row.id !== replace && row.automatic).length >= 100)
        throw Error('按职责协作的网页员工最多 100 位。可选择仅本机使用。')
      available(employee, replace)
      web.commit(replace ? entries.map((e) => (e.id === replace ? employee : e)) : [...entries, employee])
      return employee
    },
    async savePerson(input: Employee, previous?: Employee) {
      const e = validateEmployee(input)
      if (previous && (!people.includes(previous) || e.id !== previous.id))
        throw Error('员工已变更，请重新打开。')
      available(e, previous?.id)
      await save(previous ? people.map((row) => (row === previous ? e : row)) : [...people, e])
      return e
    },
    remove: web.remove,
    async removePerson(person: Employee) {
      if (!people.includes(person)) throw Error('员工已变更，请重新打开。')
      await save(people.filter((row) => row !== person))
    },
  }
}
