// Shared display and validation rules. Credentials are write-only across the desktop bridge.
export const providers = {
  compatible: {
    title: 'OpenAI 兼容',
    endpoint: 'http://127.0.0.1:8080/v1/chat/completions',
    env: '',
    model: '',
  },
  deepseek: {
    title: 'DeepSeek',
    endpoint: 'https://api.deepseek.com/chat/completions',
    env: 'DEEPSEEK_API_KEY',
    model: '',
  },
  openai: {
    title: 'OpenAI',
    endpoint: 'https://api.openai.com/v1/chat/completions',
    env: 'OPENAI_API_KEY',
    model: '',
  },
  anthropic: {
    title: 'Anthropic',
    endpoint: 'https://api.anthropic.com/v1/messages',
    env: 'ANTHROPIC_API_KEY',
    model: '',
  },
  llama: { title: 'llama.cpp · 本机 GGUF', endpoint: '', env: '', model: '' },
} as const
export const assignments = {
  assistant: '主 Agent',
  facts: '事实梳理',
  policy: '核对信息',
  reply: '汇总撰写',
} as const
export type ProfileRole = keyof typeof assignments
export const specialties: Record<ProfileRole, string> = {
  assistant: '默认会话',
  facts: '事实与来源',
  policy: '风险与缺口',
  reply: '汇总交付',
}
export type Provider = keyof typeof providers
export type FileKind = 'server' | 'weights'
export interface ModelEntry {
  id: string
  name: string
  provider: Provider
  model: string
  endpoint: string
  stream: boolean
  temperature?: number
  maxTokens?: number
  thinking?: boolean
  auth: 'none' | 'env' | 'key'
  apiKey?: string
  hasKey?: boolean
  server?: string
  weights?: string
}
export interface ModelBook {
  revision: number
  entries: ModelEntry[]
  defaultId: string
  bindings: Partial<Record<ProfileRole, string>>
  autoStart: boolean
  customerExample?: boolean
}
export interface ModelCheck {
  elapsed: number
  input: number
  output: number
  model: string
}
export function emptyBook(): ModelBook {
  return { revision: 0, entries: [], defaultId: '', bindings: {}, autoStart: true, customerExample: false }
}
export function newEntry(provider: Provider, id: string): ModelEntry {
  const spec = providers[provider]
  return {
    id,
    name: '',
    provider,
    model: spec.model,
    endpoint: spec.endpoint,
    stream: true,
    auth: spec.env ? 'key' : 'none',
  }
}
export function endpointFor(provider: Provider, address: string): string {
  if (provider === 'llama') return ''
  let url: URL
  try {
    url = new URL(address.trim())
  } catch {
    throw Error('请填写完整的服务地址，如 https://example.com/v1')
  }
  if (url.username || url.password || url.hash || url.search || /[?#\r\n]/.test(address))
    throw Error('请将凭据填入密钥栏，服务地址不能含用户名、参数或片段')
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))
    throw Error('远程服务需要 HTTPS，本机可用 HTTP')
  const suffix = provider === 'anthropic' ? '/messages' : '/chat/completions'
  let path = url.pathname.replace(/\/+$/, '')
  if (!path) path = provider === 'deepseek' ? '' : '/v1'
  if (!path || /\/v\d+(?:beta)?$/i.test(path)) path += suffix
  url.pathname = path
  return url.href
}

export function modelsEndpoint(provider: Provider, endpoint: string): string {
  if (provider === 'llama') throw Error('本机模型使用所选 GGUF 文件')
  const url = new URL(endpointFor(provider, endpoint))
  if (!/\/(?:chat\/completions|messages)$/.test(url.pathname)) throw Error('自定义路径请直接填写模型 ID')
  url.pathname = url.pathname.replace(/\/(?:chat\/completions|messages)$/, '/models')
  return url.href
}

function field(value: unknown, max: number, label: string) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\u0000-\u001f]/.test(value))
    throw Error(`请填写有效的${label}，最多 ${max} 个字符`)
  return value.trim()
}

export function normalizeEntry(item: ModelEntry, allowEmptyModel = false): ModelEntry {
  if (!item || typeof item.id !== 'string' || !/^(?:local|m_[a-z0-9-]{1,54})$/.test(item.id))
    throw Error('模型编号无效')
  if (typeof item.provider !== 'string' || !Object.hasOwn(providers, item.provider))
    throw Error('不支持此服务商')
  const spec = providers[item.provider]
  const local = item.provider === 'llama'
  const model = allowEmptyModel && !item.model?.trim() ? '' : field(item.model, 160, '模型 ID')
  const name = item.name?.trim() ? field(item.name, 54, '显示名称') : model.slice(0, 54)
  const endpoint = local ? '' : endpointFor(item.provider, field(item.endpoint, 1024, '服务地址'))
  if (typeof item.stream !== 'boolean' || !['none', 'env', 'key'].includes(item.auth))
    throw Error('连接方式无效')
  const result: ModelEntry = {
    id: item.id,
    name,
    model,
    endpoint,
    stream: item.stream,
    provider: item.provider,
    auth: local ? 'none' : item.auth,
  }
  if (item.temperature !== undefined) {
    const max = item.provider === 'anthropic' ? 1 : 2
    if (!Number.isFinite(item.temperature) || item.temperature < 0 || item.temperature > max)
      throw Error('温度范围为 0 到 ' + max)
    result.temperature = item.temperature
  }
  if (item.maxTokens !== undefined) {
    if (!Number.isSafeInteger(item.maxTokens) || item.maxTokens < 1 || item.maxTokens > 2147483647)
      throw Error('最大输出必须是正整数')
    result.maxTokens = item.maxTokens
  }
  if (item.thinking !== undefined) {
    if (item.provider !== 'deepseek' || typeof item.thinking !== 'boolean')
      throw Error('思考模式仅适用于 DeepSeek')
    result.thinking = item.thinking
  }
  if (local) {
    result.server = field(item.server, 2048, '推理程序路径')
    result.weights = field(item.weights, 2048, '模型文件路径')
  } else if (item.auth === 'env') {
    if (!spec.env || endpoint !== spec.endpoint) throw Error('环境变量凭据只可用于服务商的默认地址')
  } else if (item.auth === 'key' && item.apiKey) {
    const key = field(item.apiKey, 4096, 'API 密钥')
    if (!/^[\x21-\x7e]+$/.test(key)) throw Error('密钥不能包含空格或换行')
    result.apiKey = key
  }
  return result
}
export function normalizeBook(input: ModelBook): ModelBook {
  if (
    !input ||
    !Array.isArray(input.entries) ||
    input.entries.length > 24 ||
    !Number.isSafeInteger(input.revision) ||
    typeof input.autoStart !== 'boolean'
  )
    throw Error('模型设置无效，最多可保存 24 个模型')
  const entries = input.entries.map((e) => normalizeEntry(e))
  const ids = new Set(entries.map((e) => e.id))
  if (ids.size !== entries.length) throw Error('模型编号重复')
  if (new Set(entries.map((e) => e.name.toLowerCase())).size !== entries.length)
    throw Error('请为不同模型设置不同的显示名称')
  if (entries.filter((e) => e.provider === 'llama').length > 1)
    throw Error('同一工作区只能托管一个 GGUF，其他本地模型可用兼容 API 接入')
  if (entries.length && !ids.has(input.defaultId)) throw Error('请指定默认模型')
  const bindings: ModelBook['bindings'] = {}
  for (const role of Object.keys(assignments) as ProfileRole[]) {
    const id = input.bindings?.[role]
    if (id && !ids.has(id)) throw Error(assignments[role] + ' 绑定的模型已被移除')
    if (id) bindings[role] = id
  }
  return {
    revision: input.revision,
    entries,
    defaultId: entries.length ? input.defaultId : '',
    bindings,
    autoStart: input.autoStart && entries.length > 0,
    customerExample: input.customerExample === true && entries.length > 0,
  }
}
