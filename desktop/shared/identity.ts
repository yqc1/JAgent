/** GitHub is an optional display identity for this app session. It conveys no workspace permissions. */
export type IdentityAction = 'current' | 'cli' | 'device' | 'poll' | 'open' | 'cancel' | 'disconnect'
export interface IdentityState {
  cli: boolean
  device: boolean
  account?: { id: number; login: string; via: 'cli' | 'device' }
  pending?: { userCode: string; expiresAt: number; nextPoll: number }
}
