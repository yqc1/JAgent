import { permissionLevels, type PermissionLevel } from '../shared/permissions.ts'
import type { WorkspaceInfo } from '../shared/local.ts'

// One instance per managed connection. Never serialize a decision or reuse it for a new chat.
export class SessionGrants {
  private readonly grants = new Map<string, PermissionLevel>()
  private generation = 0
  private pending = false

  private readonly workspace: WorkspaceInfo
  constructor(workspace: WorkspaceInfo) {
    this.workspace = workspace
  }

  reset() {
    ++this.generation
    this.grants.clear()
  }

  get(session: string): PermissionLevel {
    if (typeof session !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(session))
      throw Error('请打开有效的个人会话。')
    return this.grants.get(session) ?? 'ask'
  }

  async change(session: string, level: PermissionLevel, approve: () => Promise<boolean>) {
    const previous = this.get(session)
    if (!permissionLevels.includes(level)) throw Error('未知权限选项。')
    if (level === previous) return previous
    if (this.pending) throw Error('请先完成正在进行的权限确认。')
    if ((level === 'workspace' || level === 'full') && !this.workspace.write)
      throw Error('工作目录当前为只读，无法扩大权限。')
    if (level === 'full' && !this.workspace.shells.length) throw Error('此工作区未授权可用的终端。')
    if (permissionLevels.indexOf(level) > permissionLevels.indexOf(previous)) {
      const current = this.generation
      this.pending = true
      try {
        const accepted = await approve()
        if (this.generation !== current) throw Error('会话已结束，请重新确认。')
        if (!accepted) return previous
      } finally {
        this.pending = false
      }
    }
    if (level === 'ask') this.grants.delete(session)
    else this.grants.set(session, level)
    return level
  }

  // The renderer may indicate what it displayed, but it is never the source of the decision.
  forRun(session: string, displayed: unknown): PermissionLevel {
    const level = this.get(session)
    if (this.pending || (displayed ?? 'ask') !== level) throw Error('会话权限已变化，请核对后再发送。')
    return level
  }
}
