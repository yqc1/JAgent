export const permissionLevels = ['read', 'ask', 'workspace', 'full'] as const
export type PermissionLevel = (typeof permissionLevels)[number]

export const permissions: Record<PermissionLevel, { name: string; description: string; icon: string }> = {
  read: { name: '只读', description: '可看项目文件，禁止写入、命令和外部调用。', icon: 'eye' },
  ask: { name: '请求批准', description: '写文件、运行命令和外部调用前逐次确认。', icon: 'shield' },
  workspace: { name: '工作区自动', description: '可编辑当前目录，命令和外部调用需确认。', icon: 'folder' },
  full: {
    name: '完全访问',
    description: '可直接写入和执行命令，可能访问目录外的文件或联网。',
    icon: 'triangle',
  },
}
