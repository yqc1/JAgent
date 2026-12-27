import { safeStorage } from 'electron'
import { existsSync } from 'node:fs'
import { readFile, rename, rm, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { basename, join } from 'node:path'
import {
  emptyBook,
  normalizeBook,
  providers,
  type ModelBook,
  type ModelEntry,
  type FileKind,
} from '../shared/models'

export async function writeJson(file: string, value: unknown) {
  const temporary = file + '.' + randomUUID() + '.tmp'
  try {
    await writeFile(temporary, JSON.stringify(value), { mode: 0o600, flag: 'wx' })
    await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true }).catch(() => {})
  }
}

interface Stored {
  book: ModelBook
  secrets: Record<string, string>
}

async function seal(value: object) {
  if (
    !(await safeStorage.isAsyncEncryptionAvailable()) ||
    (process.platform === 'linux' && safeStorage.getSelectedStorageBackend() === 'basic_text')
  )
    throw Error('系统安全存储不可用，请先解锁系统密钥库')
  try {
    return (await safeStorage.encryptStringAsync(JSON.stringify(value))).toString('base64')
  } catch {
    throw Error('无法使用系统安全存储，请检查系统密钥库')
  }
}

async function open(value?: string) {
  if (!value) return undefined
  try {
    const plain = await safeStorage.decryptStringAsync(Buffer.from(value, 'base64'))
    return JSON.parse(plain.result) as { id: string; scope: string; key?: string }
  } catch {
    throw Error('当前系统账户无法读取原凭据，请重新输入密钥或重新选择本机文件')
  }
}
function scope(entry: ModelEntry) {
  return JSON.stringify([entry.provider, entry.endpoint, entry.server, entry.weights])
}
function withoutCredentials(item: ModelEntry, hasKey = false): ModelEntry {
  const copy = { ...item, hasKey }
  delete copy.apiKey
  return copy
}

// Keys never leave the main process after submission. Bind stored keys to the exact destination.
export class ModelStore {
  private readonly file: string
  private current?: Stored
  private readonly chosen: Record<FileKind, Set<string>> = { server: new Set(), weights: new Set() }
  constructor(
    root: string,
    private readonly localBoot: boolean,
    private readonly owner?: string,
  ) {
    this.file = join(root, 'models.json')
  }

  private scope(entry: ModelEntry) {
    return this.owner ? JSON.stringify([this.owner, scope(entry)]) : scope(entry)
  }

  private bootstrap(): Stored {
    const book = emptyBook()
    if (
      this.localBoot &&
      (!this.owner || (process.env.JAGENT_LLAMA_SERVER && process.env.JAGENT_GGUF_MODEL))
    ) {
      const server = process.env.JAGENT_LLAMA_SERVER || ''
      const weights = process.env.JAGENT_GGUF_MODEL || ''
      const model = process.env.JAGENT_LOCAL_MODEL_ID || basename(weights) || 'local'
      book.entries.push({
        id: 'local',
        provider: 'llama',
        name: model,
        model,
        server,
        weights,
        endpoint: '',
        auth: 'none',
        stream: true,
      })
      book.defaultId = 'local'
    }
    return { book, secrets: {} }
  }

  async load() {
    if (this.current) return this.current
    if (!existsSync(this.file)) return (this.current = this.bootstrap())
    try {
      const data = JSON.parse(await readFile(this.file, 'utf8')) as Stored
      const book = normalizeBook(data.book)
      book.entries = book.entries.map((e) => withoutCredentials(e, e.auth === 'key' && !!data.secrets[e.id]))
      return (this.current = { book, secrets: data.secrets })
    } catch {
      throw Error('模型设置文件格式错误，请检查用户数据目录下的 models.json')
    }
  }
  async read() {
    return (await this.load()).book
  }
  allow(kind: FileKind, path: string) {
    const file = basename(path).toLowerCase()
    if (kind === 'server' ? !['llama-server', 'llama-server.exe'].includes(file) : !file.endsWith('.gguf'))
      throw Error(kind === 'server' ? '请选择可信的 llama-server 程序' : '请选择 GGUF 文件')
    this.chosen[kind].add(path)
    return path
  }

  async validateFiles(entry: ModelEntry) {
    const source = await this.load()
    const files = ['server', 'weights'] as const
    const legacy =
      this.localBoot &&
      entry.server === process.env.JAGENT_LLAMA_SERVER &&
      entry.weights === process.env.JAGENT_GGUF_MODEL
    if (legacy || files.every((kind) => this.chosen[kind].has(entry[kind]!))) return
    const prior = source.book.entries.find((e) => e.id === entry.id && e.provider === 'llama')
    const grant = prior && (await open(source.secrets[entry.id]))
    const authorized =
      prior &&
      ((grant?.id === prior.id && grant.scope === this.scope(prior)) ||
        (this.localBoot &&
          prior.server === process.env.JAGENT_LLAMA_SERVER &&
          prior.weights === process.env.JAGENT_GGUF_MODEL))
    if (
      !files.every(
        (kind) => this.chosen[kind].has(entry[kind]!) || (authorized && entry[kind] === prior[kind]),
      )
    )
      throw Error('请使用文件选择器授权本机程序与模型文件')
  }

  async key(entry: ModelEntry): Promise<string | undefined> {
    if (entry.auth === 'none') return
    if (entry.auth === 'env') {
      const env = providers[entry.provider].env
      if (!env || entry.endpoint !== providers[entry.provider].endpoint)
        throw Error('环境变量只能用于对应服务商的官方地址')
      const key = process.env[env]?.trim()
      if (!key) throw Error(`未读取到 ${env}，请设置变量后重新启动，或改用手动输入`)
      return key
    }
    if (entry.apiKey) return entry.apiKey
    const saved = await open((await this.load()).secrets[entry.id])
    if (!saved?.key) throw Error(`请为「${entry.name || providers[entry.provider].title}」输入 API 密钥`)
    if (saved.id !== entry.id || saved.scope !== this.scope(entry))
      throw Error('服务商或地址已更改，请重新输入密钥')
    return saved.key
  }

  async prepare(input: ModelBook): Promise<Stored> {
    const book = normalizeBook(input)
    const old = await this.load()
    if (book.revision !== old.book.revision) throw Error('模型配置已经变化，请重新打开设置')
    const secrets: Record<string, string> = {}
    for (const entry of book.entries) {
      if (entry.provider === 'llama') {
        await this.validateFiles(entry)
        if (
          !this.localBoot ||
          entry.server !== process.env.JAGENT_LLAMA_SERVER ||
          entry.weights !== process.env.JAGENT_GGUF_MODEL
        )
          secrets[entry.id] = await seal({ id: entry.id, scope: this.scope(entry) })
      } else if (entry.auth === 'key') {
        const key = await this.key(entry)
        secrets[entry.id] = await seal({ id: entry.id, scope: this.scope(entry), key })
      }
    }
    book.revision++
    book.entries = book.entries.map((e) => withoutCredentials(e, e.auth === 'key'))
    return { book, secrets }
  }

  // Recovery must also work when the stored file cannot be parsed or decrypted.
  async clearForSetup() {
    const book = emptyBook()
    book.revision = (this.current?.book.revision ?? 0) + 1
    await this.commit({ book, secrets: {} })
  }

  async commit(prepared: Stored) {
    await writeJson(this.file, prepared)
    this.current = prepared
    this.chosen.server.clear()
    this.chosen.weights.clear()
  }
}
