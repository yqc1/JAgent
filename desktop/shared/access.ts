import type { IdentityState } from './identity'
import {
  normalizeBook,
  normalizeEntry,
  providers,
  type ModelBook,
  type ModelEntry,
  type Provider,
} from './models.ts'

export type AccessStage = 'login' | 'provider' | 'ready'
export interface AccessState {
  stage: AccessStage
  identity: IdentityState
  platform: string
}
export const supported = ['deepseek', 'openai', 'anthropic', 'compatible'] as const
export type KeyProvider = (typeof supported)[number]

export function isKeyProvider(provider: Provider): provider is KeyProvider {
  return provider !== 'llama' && Object.hasOwn(providers, provider)
}

// Validate provider and destination before resolving a secret, including for /models.
export function keyed(raw: ModelEntry, listing = false): ModelEntry {
  const entry = normalizeEntry(raw, listing)
  if (!isKeyProvider(entry.provider) || entry.auth !== 'key') throw Error('请为默认模型填写自己的 API Key')
  if (entry.provider !== 'compatible' && providers[entry.provider].endpoint !== entry.endpoint)
    throw Error('该服务商只接受官方地址。使用其他网关时请选择 OpenAI 兼容。')
  if (
    entry.apiKey &&
    [entry.model, entry.name, entry.endpoint].some((field) => field.includes(entry.apiKey!))
  )
    throw Error('请仅在 API Key 栏填写密钥')
  return entry
}

export function primary(book: ModelBook) {
  const selected = book.entries.find((entry) => entry.id === book.defaultId)
  if (!selected) throw Error('请选择服务商并填写 API Key')
  return keyed(selected)
}

// Every desktop profile needs a working keyed default. Local models remain available as extra routes.
export function checkProfile(input: ModelBook, previous: ModelBook, onboarding: boolean) {
  const book = normalizeBook(input)
  if (book.revision !== previous.revision) throw Error('模型配置已经变化，请重新打开设置')
  const entry = primary(book)
  for (const item of book.entries) {
    if (item.provider !== 'llama' && item.auth !== 'key') throw Error('请为每个在线模型设置自己的 API Key')
    const saved = previous.entries.find((old) => old.id === item.id)
    if (item.provider !== 'llama') {
      keyed(item)
      // Only the host's stored book can attest to an existing credential.
      if (
        !item.apiKey &&
        !(saved?.hasKey && saved.provider === item.provider && saved.endpoint === item.endpoint)
      )
        throw Error('请为该服务商和地址填写自己的 API Key')
    }
    if (onboarding && item.id !== book.defaultId) {
      if (!saved || JSON.stringify(normalizeEntry(saved)) !== JSON.stringify(item))
        throw Error('进入工作台后才能更改其他模型')
    }
  }
  const before = previous.entries.find((e) => e.id === previous.defaultId)
  // Renaming a model, changing agent bindings or toggling auto-start must not incur a paid probe.
  const verify =
    onboarding ||
    !!entry.apiKey ||
    !before ||
    before.id !== entry.id ||
    before.provider !== entry.provider ||
    before.endpoint !== entry.endpoint ||
    before.model !== entry.model ||
    before.stream !== entry.stream
  return { book, entry, verify }
}
