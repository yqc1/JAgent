import type { Assignment, Role } from './protocol'

export type PerRole = Pick<Assignment, 'model' | 'tools' | 'skills' | 'prompt'>
export type Editor = { spec: Assignment; memory: Record<string, PerRole>; confirmed: boolean }
export function switchRole(state: Editor, role: Role): Editor {
  const { spec, memory } = state
  if (spec.agent === role.id) return state
  const { model, tools, skills, prompt } = spec
  const saved = Object.hasOwn(memory, role.id) ? memory[role.id] : undefined
  const rememberedTools = (saved?.tools ?? role.defaultTools).filter((t) => role.tools.includes(t))
  const rememberedSkills = (saved?.skills ?? role.defaultSkills).filter((t) => role.skills.includes(t))
  return {
    memory: { ...memory, [spec.agent]: { model, tools: [...tools], skills: [...skills], prompt } },
    confirmed: false,
    spec: {
      ...spec,
      agent: role.id,
      model: saved && role.models.includes(saved.model) ? saved.model : role.models[0],
      tools: rememberedTools,
      skills: rememberedSkills,
      prompt: saved?.prompt ?? role.prompt,
    },
  }
}
