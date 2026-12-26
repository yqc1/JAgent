import type { RunEvent, RunView } from '../../shared/contracts'

export interface Activity {
  id: string
  states: Record<string, 'active' | 'done' | 'failed' | 'skipped'>
  finished: boolean
}

// Events drive intermediate status. Completed outputs also work after a late subscription or a replay gap.
export function activityFor(view: RunView, events: RunEvent[]): Activity {
  const states: Activity['states'] = Object.create(null)
  for (const event of events) {
    if (event.runId !== view.run.id) continue
    const name =
      event.type === 'NODE_SKIPPED' && typeof event.data.node === 'string'
        ? event.data.node
        : event.path.split('/').at(-1)
    if (!name) continue
    if (event.type === 'WORKER_STARTED') states[name] = 'active'
    if (event.type === 'WORKER_FINISHED') states[name] = 'done'
    if (event.type === 'WORKER_FAILED') states[name] = 'failed'
    if (event.type === 'NODE_SKIPPED') states[name] = 'skipped'
  }
  for (const item of view.result?.outputs ?? []) {
    const name = item.path.split('/').at(-1)
    if (name && states[name] !== 'failed' && states[name] !== 'skipped') states[name] = 'done'
  }
  const finished = !!view.result
  if (finished) for (const key of Object.keys(states)) if (states[key] === 'active') states[key] = 'skipped'
  return { id: view.run.id, states, finished }
}
