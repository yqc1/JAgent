import type { WorkerInfo } from '../shared/contracts'

// The personal runtime also registers collaboration roles and sample workflows.
// They are only for explicit task assignments, never implicit chat recipients.
export function chatTargets(workers: WorkerInfo[], personal: boolean, draft?: string, previous?: string) {
  const choices = personal ? workers.filter((w) => w.name === 'assistant' && w.kind !== 'team') : workers
  const selected = [draft, previous, 'assistant'].find((id) => choices.some((w) => w.name === id))
  return { choices, selected: selected ?? choices[0]?.name ?? '' }
}
