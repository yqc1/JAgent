import { choicesFor } from '../../sdk/shared/plan.ts'
import type { Library, TeamStep } from '../shared/contracts'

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
