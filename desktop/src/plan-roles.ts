import { choicesFor } from '../../sdk/shared/plan.ts'
import type { Library, TeamPlan, TeamStep } from '../shared/contracts'

export const collaborationSample =
  '请用自动协作，把这起客户投诉拆成子任务并行核查，再汇总结果。客户明早出差，要求今天补发缺少的配件或退款。订单显示整套已签收，仓库却记录分两箱发货，第二个运单只有揽收信息。请独立核对时间线与客户诉求、补发或退款的证据缺口和风险，交叉检查后拟一份 120 字以内的客户回复。只给建议，不实际操作。'

// Changing people must never add tools or skills. Keep edits and dependency edges,
// but bind the new member's configured model rather than the old member's model.
export function changeAgent(step: TeamStep, library: Library, id: string): TeamStep {
  const before = library.roles.find((r) => r.id === step.spec.agent)
  const role = library.roles.find((r) => r.id === id)
  if (!before || !role?.models.length || role.id === before.id) return step
  const spec = {
    ...step.spec,
    agent: id,
    model: role.models[0],
    prompt: step.spec.prompt === before.prompt ? role.prompt : step.spec.prompt,
  }
  const allowed = choicesFor({ ...step, spec }, library)
  spec.tools = spec.tools.filter((id) => allowed.tools.some((tool) => tool.id === id))
  spec.skills = spec.skills.filter((id) =>
    allowed.skills.some(
      (skill) =>
        skill.id === id &&
        skill.version === step.skillVersions[id] &&
        skill.requires.every((t) => spec.tools.includes(t)),
    ),
  )
  if (!spec.skills.length && role.skills.length) spec.tools = spec.tools.filter((id) => id !== 'open_skill')
  return {
    ...step,
    spec,
    skillVersions: Object.fromEntries(spec.skills.map((id) => [id, step.skillVersions[id]])),
  }
}

const sampleSteps = [
  ['facts', '梳理客户诉求', '只提取反馈中已知的事实和客户诉求，不猜测缺失的订单信息。'],
  ['policy', '核对缺失信息', '列出核实配件短缺需要的最少信息，说明哪些情况需要人工确认。'],
  ['reply', '起草客户回复', '根据两项交付拟一份 120 字以内的中文回复，标明待核实信息，不承诺发货或退款。'],
] as const

// Only the unedited built-in exercise gets sample copy. Never rewrite a user's goal,
// model-generated plan, business record or local folder assignment.
export function exampleTeam(plan: TeamPlan, library: Library): TeamPlan {
  if (
    plan.goal !== collaborationSample ||
    plan.steps.length !== sampleSteps.length ||
    !sampleSteps.every(([agent]) => library.roles.some((r) => r.id === agent && r.models.length))
  )
    return plan
  return {
    ...plan,
    steps: plan.steps.map((step, index) => {
      const [agent, title, focus] = sampleSteps[index]
      const next = changeAgent(step, library, agent)
      return { ...next, spec: { ...next.spec, title, goal: plan.goal + '\n本项工作 · ' + focus } }
    }),
  }
}
