export type LocalKind = 'files' | 'skills' | 'mcp'

// Opaque selections are issued by the host. Display paths never grant access.
export interface LocalChoice {
  id: string
  name: string
  detail: string
}
export type Picks = Partial<Record<LocalKind, LocalChoice>>
export interface LocalRequest {
  practiceRoles?: boolean
  files: string
  skills?: string
  mcp?: string
  write: boolean
  terminal?: boolean
}
export interface LocalSummary {
  practiceRoles?: boolean
  path: string
  write: boolean
  terminal?: boolean
  skills?: string
  servers: string[]
  practice: boolean
}

export interface WorkspaceInfo {
  path: string
  name: string
  write: boolean
  shells: ('bash' | 'powershell')[]
  git: boolean
  repository: boolean
}
