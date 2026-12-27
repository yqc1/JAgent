import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { localManifest, type LocalAccess } from './local-access'
import customerCare from '../../examples/business.json'
import { LocalModel } from './local-model'
import { ModelStore, writeJson } from './model-store'
import { connect, probeModel, type RuntimeConnection } from './runtime'
import {
  modelsEndpoint,
  normalizeBook,
  normalizeEntry,
  type ModelEntry,
  type ModelBook,
  type ProfileRole,
} from '../shared/models'

const instructions = {
  assistant: { instructions: 'Reply briefly and accurately in the language of the question.' },
  ...customerCare.agents,
}

function definition(item: ModelEntry, env?: string, local?: string) {
  return {
    provider: item.provider === 'llama' ? 'compatible' : item.provider,
    model: item.model,
    stream: item.stream,
    temperature: item.temperature,
    maxTokens: item.maxTokens,
    thinking: item.thinking,
    endpoint: local || item.endpoint,
    apiKeyEnv: env,
  }
}

async function readIds(response: Response) {
  if (!response.ok) throw Error('读取模型失败 · HTTP ' + response.status + '，请检查服务地址和凭据')
  const reader = response.body?.getReader()
  if (!reader) throw Error('模型列表为空')
  const decoder = new TextDecoder()
  let data = ''
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      data += decoder.decode(value, { stream: true })
      if (data.length > 2 * 1024 * 1024) throw Error('模型列表过大，请直接填写模型 ID')
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  let values: unknown
  try {
    values = JSON.parse(data + decoder.decode()).data
  } catch {}
  if (!Array.isArray(values)) throw Error('无法识别模型列表，请直接填写模型 ID')
  const ids: string[] = values
    .map((v) => v?.id)
    .filter((id) => typeof id === 'string' && id.length > 0 && id.length <= 160 && !/[\r\n]/.test(id))
  if (!ids.length) throw Error('服务没有返回可用模型，请确认权限或手动填写')
  return [...new Set(ids)].sort().slice(0, 2000)
}

export class ModelWorkspace {
  readonly store: ModelStore
  private readonly dir: string
  private active?: LocalModel
  private pending?: LocalModel
  private closed = false

  constructor(
    private readonly home: string,
    managed: boolean,
    private readonly owner?: string,
  ) {
    this.dir = join(home, 'inference')
    this.store = new ModelStore(home, managed, owner)
  }
  async autoStart() {
    const book = await this.store.read()
    return book.autoStart && book.entries.length > 0
  }

  async list(raw: ModelEntry) {
    const entry = normalizeEntry(raw, true)
    const url = modelsEndpoint(entry.provider, entry.endpoint)
    const key = await this.store.key(entry)
    const headers: Record<string, string> = { Accept: 'application/json' }
    if (entry.provider === 'anthropic') {
      headers['anthropic-version'] = '2023-06-01'
      if (key) headers['x-api-key'] = key
    } else if (key) headers.Authorization = 'Bearer ' + key
    const result = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(13000) }).catch(
      () => {
        throw Error('无法读取模型列表，请检查网络与服务地址或直接填写模型 ID')
      },
    )
    const ids = await readIds(result)
    // A gateway may echo a submitted credential in an otherwise valid catalog.
    if (key && ids.some((id) => id.includes(key))) throw Error('服务商返回的模型列表无效')
    return ids
  }

  private async local(entry: ModelEntry) {
    await this.store.validateFiles(entry)
    const files = { server: entry.server!, weights: entry.weights!, name: entry.model }
    if (
      this.active?.running &&
      this.active.files.server === files.server &&
      this.active.files.weights === files.weights &&
      this.active.files.name === files.name
    )
      return this.active
    if (this.closed) throw Error('应用已关闭')
    this.pending = new LocalModel(files)
    return this.pending
  }
  private releaseCandidate() {
    if (this.pending !== this.active) this.pending?.close()
    this.pending = undefined
  }

  async test(raw: ModelEntry) {
    const entry = normalizeEntry(raw)
    const path = join(this.dir, 'check-' + randomUUID() + '.json')
    try {
      const local = entry.provider === 'llama' ? await (await this.local(entry)).start() : undefined
      const key = local?.key ?? (await this.store.key(entry))
      const env = 'JAGENT_PROFILE_KEY_PROBE'
      const spec = definition(entry, key ? env : undefined, local && local.root + '/v1/chat/completions')
      await mkdir(this.dir, { recursive: true })
      await writeJson(path, {
        policy: 'readOnly',
        limits: { modelCalls: 1, seconds: 30 },
        models: { probe: spec },
        agents: { assistant: { model: 'probe', maxSteps: 1 } },
      })
      return await probeModel(path, entry.model, key ? { [env]: key } : {})
    } finally {
      this.releaseCandidate()
      await rm(path, { force: true }).catch(() => {})
    }
  }

  async activate(input?: ModelBook, access?: LocalAccess): Promise<RuntimeConnection> {
    const book = normalizeBook(input ?? (await this.store.read()))
    if (access && !book.entries.length) throw Error('请先保存个人模型')
    const prepared = input ? await this.store.prepare(book) : undefined
    let next: RuntimeConnection | undefined
    let candidate: LocalModel | undefined
    try {
      if (!book.entries.length) {
        next = await connect(undefined, false, undefined, this.owner ? this.home : undefined)
      } else {
        const aliases = book.entries.map((e) => e.id)
        const labels: Record<string, string> = {}
        const models: Record<string, ReturnType<typeof definition>> = {}
        const keys: Record<string, string> = {}
        for (const entry of book.entries) {
          if (entry.provider === 'llama') candidate = await this.local(entry)
          const local = entry.provider === 'llama' ? await candidate!.start() : undefined
          const key = local?.key ?? (await this.store.key(entry))
          const variable = local
            ? 'JAGENT_LOCAL_MODEL_KEY'
            : 'JAGENT_PROFILE_KEY_' + entry.id.toUpperCase().replaceAll('-', '_')
          if (key) keys[variable] = key
          models[entry.id] = definition(
            entry,
            key ? variable : undefined,
            local && local.root + '/v1/chat/completions',
          )
          labels[entry.id] = entry.name
        }
        const agents = Object.fromEntries(
          Object.entries(instructions).map(([role, definition]) => [
            role,
            {
              instructions: definition.instructions,
              model: book.bindings[role as ProfileRole] || book.defaultId,
              allowedModels: aliases,
              allowRework: true,
            },
          ]),
        )
        const directory = access ? join(this.dir, 'tasks', access.namespace) : this.dir
        const manifest = access
          ? localManifest(access, book.bindings.assistant || book.defaultId, aliases)
          : { ...customerCare, policy: 'readOnly', agents }
        await mkdir(directory, { recursive: true })
        const file = join(directory, 'local.json')
        await writeJson(file, { ...manifest, sessionDirectory: 'sessions', models })
        try {
          next = await connect(
            file,
            false,
            {
              localModel: !!candidate,
              keys,
              labels,
              name: access
                ? access.summary.practice
                  ? '日常练习'
                  : basename(access.summary.path)
                : labels[book.defaultId],
            },
            this.owner ? this.home : undefined,
          )
          if (access) next.info.localTasks = access.summary
        } finally {
          // MCP arguments and directory grants only belong to this connection.
          if (access) await rm(file, { force: true }).catch(() => {})
        }
      }
      if (this.closed) throw Error('应用已关闭')
      if (prepared) await this.store.commit(prepared)
      if (this.active !== candidate) this.active?.close()
      this.active = candidate
      return next
    } catch (e) {
      next?.close()
      throw e
    } finally {
      this.releaseCandidate()
    }
  }
  ready() {
    return this.active?.ready() ?? false
  }
  stop() {
    this.active?.close()
    this.active = undefined
  }
  close() {
    this.closed = true
    this.stop()
    this.releaseCandidate()
  }
}
