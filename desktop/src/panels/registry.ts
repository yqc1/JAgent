import type { PanelExtension } from './sdk'

// Trusted, build-time panel modules only. A server-provided string cannot select a script URL.
const items = import.meta.glob<{ default: PanelExtension }>('./extensions/*.tsx', { eager: true })
const panels = new Map<string, PanelExtension>()
for (const { default: extension } of Object.values(items)) {
  if (panels.has(extension.panelId)) throw Error('Duplicate panel extension ' + extension.panelId)
  panels.set(extension.panelId, extension)
}
export function panelBody(id: string) {
  return panels.get(id)?.Body
}
