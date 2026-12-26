import type { SessionSummary } from './protocol'

// Desktop and web use the same durable naming convention for user-created branches.
export function labelSession(item: SessionSummary): SessionSummary {
  const match = /^fork-([a-f0-9]{4})[a-f0-9-]+$/i.exec(item.id)
  if (!match) return item
  const label = '分支 ' + match[1].toUpperCase()
  return { ...item, title: item.title === item.id ? label : label + ' · ' + item.title }
}
