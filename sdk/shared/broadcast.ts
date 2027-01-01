import type { Address, Board } from './protocol'

// Match a human sender's broadcast recipients in Routing.post. An assignment
// is an address, even when several tasks use the same employee.
export type Recipient = Address & { title: string }

export function broadcastAudience(board: Board): Recipient[] {
  return [
    { id: 'atlas', agent: 'atlas', revision: 0, title: 'Atlas' },
    ...board.tasks
      .filter((t) => t.spec.channel === 'team')
      .map((t) => ({
        id: t.id,
        agent: t.spec.agent,
        revision: t.revision,
        title: t.spec.title,
      })),
  ]
}

function changes(to: readonly Recipient[], from: readonly Recipient[]) {
  const byId = new Map(from.map((person) => [person.id, person]))
  return to.filter((person) => {
    const old = byId.get(person.id)
    return !old || old.agent !== person.agent || old.revision !== person.revision
  })
}

export function audienceChanges(previous: readonly Recipient[] | undefined, current: readonly Recipient[]) {
  const added = previous ? changes(current, previous) : []
  const removed = previous ? changes(previous, current) : []
  return { added, removed, changed: !!(added.length || removed.length) }
}

// Inspecting the list or starting the draft pins it until confirmation or
// successful delivery. Even clearing and retyping must not approve new people.
export function draftAudience(
  draft: { text: string; file?: string },
  previous: Recipient[] | undefined,
  current: Recipient[],
) {
  return previous ?? (draft.text || draft.file ? current : undefined)
}
