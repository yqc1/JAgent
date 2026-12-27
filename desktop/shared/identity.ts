/** A GitHub session identifies one local desktop profile. Business permissions are independent. */
export type IdentityAction = 'current' | 'cli' | 'device' | 'poll' | 'open' | 'cancel' | 'disconnect'
export interface IdentityState {
  cli: boolean
  device: boolean
  account?: { id: number; login: string; via: 'cli' | 'device' }
  pending?: { userCode: string; expiresAt: number; nextPoll: number }
}
