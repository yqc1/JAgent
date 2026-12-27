/** A GitHub session identifies one local desktop profile. Business permissions are independent. */
export type IdentityAction =
  'current' | 'cli' | 'device' | 'web' | 'cli-web' | 'poll' | 'open' | 'copy-open' | 'cancel' | 'disconnect'
export interface IdentityState {
  cli: boolean
  device: boolean
  web?: boolean
  account?: { id: number; login: string; via: 'cli' | 'device' | 'web' }
  pending?: { via?: 'web' | 'cli-web'; userCode?: string; expiresAt: number; nextPoll: number }
}
