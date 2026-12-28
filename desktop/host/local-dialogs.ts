import { app, dialog, shell, type BrowserWindow } from 'electron'
import { join, resolve } from 'node:path'
import { realpath, stat } from 'node:fs/promises'
import type { LocalKind, LocalRequest } from '../shared/local'
import { LocalChoices } from './local-access'
import { java, bundledJar } from './runtime'

export class LocalDialogs {
  private readonly choices: LocalChoices
  constructor(root: string) {
    this.choices = new LocalChoices(root, app.getPath('home'), app.getPath('userData'))
  }

  reset() {
    this.choices.reset()
  }
  async choose(win: BrowserWindow, kind: LocalKind | 'example') {
    if (kind === 'example') {
      const source = app.isPackaged
        ? join(process.resourcesPath, 'daily')
        : resolve(__dirname, '../../../examples/daily')
      return this.choices.example(source, [
        java(),
        '-cp',
        bundledJar(),
        'dev.jagent.server.examples.ExpenseMcp',
      ])
    }
    if (!['files', 'skills', 'mcp'].includes(kind)) throw Error('选择类型无效')
    const manifest = kind === 'mcp'
    const result = await dialog.showOpenDialog(win, {
      title: manifest
        ? '选择可信的本机 MCP 配置'
        : kind === 'skills'
          ? '选择包含技能子目录的文件夹'
          : '选择本地任务目录',
      properties: [manifest ? 'openFile' : 'openDirectory'],
      filters: manifest ? [{ name: 'MCP JSON', extensions: ['json'] }] : undefined,
    })
    if (result.canceled || !result.filePaths.length) return null
    return this.choices.choose(kind, result.filePaths[0])
  }
  authorize(win: BrowserWindow, request: LocalRequest) {
    return this.choices.authorize(request, async (commands, folder) => {
      const lines = Object.entries(commands).map(([id, cmd]) => id + '  ' + JSON.stringify(cmd))
      const reply = await dialog.showMessageBox(win, {
        title: '启动本机 MCP 服务',
        type: 'warning',
        message: '仅运行你信任的本机程序',
        detail: [
          '程序会在所选目录启动并拥有当前系统账户的权限。JAgent 对工具的逐次审批无法限制程序自身的行为。',
          folder,
          ...lines,
        ].join('\n\n'),
        buttons: ['取消', '启动服务'],
        defaultId: 0,
        cancelId: 0,
      })
      return reply.response === 1
    })
  }
  async reveal(path: string) {
    if ((await realpath(path)) !== path || !(await stat(path)).isDirectory())
      throw Error('当前工作目录已变化，请重新选择')
    if (await shell.openPath(path)) throw Error('无法打开此工作目录')
  }
}
