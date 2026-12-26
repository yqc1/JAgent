import type { Library, TeamPlan, TeamStep } from './protocol'

export function planTitle(goal: string) {
  return Array.from(goal.trim().split(/\r\n?|\n/)[0])
    .slice(0, 36)
    .join('')
}

export function describeStep(step: TeamStep, library: Library) {
  const spec = step.spec
  const role = library.roles.find((r) => r.id === spec.agent)
  const tools = spec.tools.map((id) => library.tools.find((t) => t.id === id)?.label ?? id)
  const skills = spec.skills.map((id) => library.skills.find((t) => t.id === id)?.label ?? id)
  return {
    role: role?.label ?? spec.agent,
    tools,
    skills,
    review: spec.reviewer !== 'none',
    after: spec.deps.length ? '等待 ' + spec.deps.join('、') : '可先执行',
    focus: spec.goal.split('本项工作 · ').at(-1) ?? spec.goal,
  }
}

export function planCommand(plan: TeamPlan, start: boolean) {
  return { type: 'assignTeam' as const, input: { steps: plan.steps, start } }
}

/** Only the capabilities explicitly granted to this role and allowed in a batch can be selected. */
export function choicesFor(step: TeamStep, library: Library) {
  const role = library.roles.find((r) => r.id === step.spec.agent)
  const tools = library.tools.filter(
    (t) => role?.tools.includes(t.id) && (t.risk === 'READ' || t.risk === 'DRAFT'),
  )
  const skills = library.skills.filter(
    (s) => role?.skills.includes(s.id) && s.requires.every((id) => tools.some((t) => t.id === id)),
  )
  return { tools, skills, models: role?.models ?? [] }
}

export function toggleCapability(
  step: TeamStep,
  library: Library,
  category: 'skills' | 'tools',
  id: string,
): TeamStep {
  const options = choicesFor(step, library)
  if (!options[category].some((item) => item.id === id)) return step
  const selected = new Set(step.spec[category])
  if (selected.has(id)) selected.delete(id)
  else selected.add(id)
  const spec = { ...step.spec, [category]: [...selected] }
  const versions = { ...step.skillVersions }
  if (category === 'skills') {
    if (selected.has(id)) versions[id] = options.skills.find((item) => item.id === id)!.version
    else delete versions[id]
  }
  return { ...step, spec, skillVersions: versions }
}

export function stepProblem(step: TeamStep, library: Library): string {
  const spec = step.spec
  if (!spec.title.trim() || !spec.prompt.trim()) return '请填写任务名称和提示词'
  if (!Number.isInteger(spec.maxCalls) || spec.maxCalls < 0 || spec.maxCalls > 256)
    return '工具调用上限应为 0 至 256 的整数'
  if (!Number.isInteger(spec.deadline) || spec.deadline < 1 || spec.deadline > 120)
    return '执行时限应为 1 至 120 分钟的整数'
  const { skills, tools } = choicesFor(step, library)
  for (const skill of skills.filter((s) => spec.skills.includes(s.id))) {
    const missing = skill.requires.filter((id) => !spec.tools.includes(id))
    if (missing.length)
      return (
        skill.label +
        ' 需要工具 ' +
        missing.map((id) => tools.find((t) => t.id === id)?.label ?? id).join('、')
      )
  }
  if (
    library.roles.find((r) => r.id === spec.agent)?.skills.length &&
    !spec.skills.length &&
    spec.tools.includes('open_skill')
  )
    return '请至少选择一个技能，或移除技能读取工具'
  return ''
}

export function executionLabel(alias: string) {
  return alias === 'workflow' ? '业务流程' : alias === 'offline' ? '离线规则' : alias
}
