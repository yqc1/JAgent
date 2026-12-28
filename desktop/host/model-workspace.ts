import { providerProblem } from '../shared/provider-errors'
import { createHmac, randomBytes, randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { localManifest, type LocalAccess } from './local-access'
import customerCare from '../../examples/business.json'
import { LocalModel } from './local-model'
import { ModelStore, writeJson } from './model-store'
import { workspaceTools } from './workspace-tools'
import { connect, personalNamespace, probeModel, type RuntimeConnection } from './runtime'
import {
  modelsEndpoint,
  normalizeBook,
  normalizeEntry,
  type ModelEntry,
  type ModelBook,
  type ProfileRole,
} from '../shared/models'

const instructions = {
  assistant: {
    instructions:
      '你是 JAgent 的主 Agent。使用提问者的语言，直接、准确地完成当前请求。简单问题直接回答。复杂目标先分析任务和依赖，按步骤处理。不得虚构已创建员工或授予权限。未实际执行时不得声称已派发任务、调用工具或完成外部操作。',
  },
  ...Object.fromEntries(
    (['facts', 'policy', 'reply'] as const).map((id) => {
      const specialty = {
        facts: '整理与目标相关的事实、证据与缺失信息。',
        policy: '独立核实依据，指出信息缺口、风险与需要用户确认的事项。',
        reply: '汇总已有交付，按用户需要的格式直接给出结论和下一步。',
      }[id]
      return [
        id,
        {
          instructions: `遵循本次任务分工，使用提问者的语言。${specialty} 禁止声称已经执行未经确认的操作。仅当本次目标是处理客户咨询时，遵循以下客服规则。其他任务按原目标完成，无需采用客服回复格式。\n${customerCare.agents[id].instructions}`,
        },
      ]
    }),
  ),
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
  if (!response.ok) {
    const hint =
      response.status === 404
        ? '请确认服务地址。服务商未提供模型列表时可直接填写模型 ID。'
        : providerProblem(response.status).hint
    throw Error('读取模型失败 · HTTP ' + response.status + '，' + hint)
  }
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
  private readonly checkSalt = randomBytes(32)
  private proof?: { fingerprint: string; expires: number }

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

  // A manual connection check is also a validation for the next save in this profile.
  // Retain no plaintext credential or provider response. Discard on use or workspace change.
  private fingerprint(entry: ModelEntry, key: string) {
    return createHmac('sha256', this.checkSalt)
      .update(JSON.stringify([entry.id, definition(entry), key]))
      .digest('hex')
  }
  async consumeCheck(entry: ModelEntry) {
    const proof = this.proof
    this.proof = undefined
    if (!proof || proof.expires <= performance.now() || entry.auth !== 'key') return false
    const key = await this.store.key(entry)
    return !!key && this.fingerprint(entry, key) === proof.fingerprint
  }

  async test(raw: ModelEntry, manual = true) {
    this.proof = undefined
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
      const result = await probeModel(path, entry.model, key ? { [env]: key } : {})
      if (manual && key && entry.auth === 'key' && this.owner && !this.closed) {
        this.proof = { fingerprint: this.fingerprint(entry, key), expires: performance.now() + 120000 }
      }
      return result
    } finally {
      this.releaseCandidate()
      await rm(path, { force: true }).catch(() => {})
    }
  }

  async activate(input?: ModelBook, access?: LocalAccess): Promise<RuntimeConnection> {
    this.proof = undefined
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
              autoTeam: role === 'assistant',
              allowRework: true,
            },
          ]),
        )
        const directory = access ? join(this.dir, 'tasks', access.namespace) : this.dir
        await mkdir(directory, { recursive: true })
        const ws = await workspaceTools(this.home, this.dir, access)
        const base = access
          ? localManifest(access, book.bindings.assistant || book.defaultId, aliases)
          : book.customerExample
            ? { ...customerCare, agents }
            : { agents: { assistant: agents.assistant } }
        const manifest = { ...base, ...ws.config, agents: ws.bind(base.agents) }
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
          next.info.workspace = ws.info
          next.info.rosterNamespace = personalNamespace(
            this.owner ? this.home : undefined,
            join(this.dir, 'local.json'),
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
    this.proof = undefined
    this.active?.close()
    this.active = undefined
  }
  close() {
    this.closed = true
    this.stop()
    this.releaseCandidate()
  }
}
