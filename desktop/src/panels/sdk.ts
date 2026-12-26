import type { ComponentType } from 'react'
import type { Fields, PanelItem, PanelView } from '../../shared/contracts'

/** Stable presentation props. Hosts retain field validation, actions, tool approvals and transport. */
export interface PanelProps {
  view: PanelView
  item?: PanelItem
  fields: Readonly<Fields>
  readOnly: boolean
  setField: (id: string, value: string) => void
}
export interface PanelExtension {
  panelId: string
  Body: ComponentType<PanelProps>
}
export type { Fields, PanelItem, PanelView }
