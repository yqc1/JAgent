export type LocalKind = 'files' | 'skills' | 'mcp'

// Opaque selections are issued by the host. Display paths never grant access.
export interface LocalChoice {
  id: string
  name: string
  detail: string
}
export type Picks = Partial<Record<LocalKind, LocalChoice>>
export interface LocalRequest {
  files: string
  skills?: string
  mcp?: string
  write: boolean
  terminal?: boolean
}
export interface LocalSummary {
  path: string
  write: boolean
  terminal?: boolean
  skills?: string
  servers: string[]
}

export interface WorkspaceInfo {
  path: string
  name: string
  write: boolean
  shells: ('bash' | 'powershell')[]
  git: boolean
  repository: boolean
}
