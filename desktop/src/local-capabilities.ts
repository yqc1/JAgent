import type { Capability, WorkerInfo } from '../shared/contracts'

const descriptions: Record<string, [string, string, Capability['risk']]> = {
  workspace_info: ['查看本地环境', '查看工作目录、系统、当前时间和可用的终端。', 'READ'],
  list_files: ['列出文件', '列出当前工作目录内的文件与子目录。', 'READ'],
  search_files: ['搜索文件', '查找工作目录内包含指定文字的文件和行号。', 'READ'],
  read_file: ['读取文件', '读取工作目录内大小不超过 1 MiB 的 UTF-8 文本。', 'READ'],
  git_log: ['查看 Git 提交', '按本地日期查看当前仓库的提交编号、作者和标题。', 'READ'],
  write_file: ['新建文件', '确认内容后新建文件，已有文件不会被覆盖。', 'WRITE'],
  edit_file: ['修改文件', '核对替换前后的内容，仅替换一次精确匹配。', 'WRITE'],
  bash: ['运行 Bash', '核对命令后从工作目录运行 Bash，可访问目录外的文件或联网。', 'EXECUTE'],
  powershell: [
    '运行 PowerShell',
    '核对命令后从工作目录运行 PowerShell，可访问目录外的文件或联网。',
    'EXECUTE',
  ],
  list_employees: ['查看员工名册', '仅主 Agent 可用。查看本账号创建的本地员工姓名和启用状态。', 'READ'],
  create_employee: [
    '创建员工',
    '仅主 Agent 可用。根据描述提出姓名、职责、关键词和要求，经你确认后保存。',
    'WRITE',
  ],
}

export function localTool(id: string): Capability | undefined {
  if (!Object.hasOwn(descriptions, id)) return
  const [label, description, risk] = descriptions[id]
  return { id, label, description, risk }
}

export function localCatalog(tools: Capability[], workers: WorkerInfo[]) {
  const main = workers.find((w) => w.name === 'assistant')
  const chatOnly = ['create_employee', 'list_employees'].filter(
    (id) => main?.tools.includes(id) && !tools.some((t) => t.id === id),
  )
  return [
    ...chatOnly.map((id) => localTool(id)!),
    ...tools.map((t) => {
      const local = localTool(t.id)
      return local ? { ...local, risk: t.risk } : t
    }),
  ]
}
