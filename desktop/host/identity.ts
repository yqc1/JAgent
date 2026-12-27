import { fromCli, findCli, loginInBrowser } from './cli-login.ts'
import { authorizeWeb, exchangeEndpoint } from './web-oauth.ts'
import type { IdentityAction, IdentityState } from '../shared/identity.ts'
export { cliEnvironment } from './cli-login.ts'
const devicePage = 'https://github.com/login/device'
const clientPattern = /^[A-Za-z0-9]{16,32}$/
type BrowserAttempt = {
  via: 'web' | 'cli-web'
  controller: AbortController
  expiresAt: number
  timer: ReturnType<typeof setTimeout>
  code?: string
  url?: string
  account?: IdentityState['account']
  failure?: string
}
type BrowserOptions = {
  exchange?: string
  startCli?: typeof loginInBrowser
}

function profile(data: unknown, via: 'cli' | 'device' | 'web') {
  const value = data as { id?: number; login?: string }
  if (
    !value ||
    typeof value.id !== 'number' ||
    !Number.isSafeInteger(value.id) ||
    value.id <= 0 ||
    typeof value.login !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(value.login)
  )
    throw Error('GitHub 身份信息无效')
  return { id: value.id, login: value.login, via }
}

type Reply = {
  device_code?: string
  user_code?: string
  expires_in?: number
  interval?: number
  verification_uri?: string
  error?: string
  access_token?: string
  scope?: string
  token_type?: string
}

export class GitHubIdentity {
  private browser?: BrowserAttempt
  private readonly exchange?: string
  private readonly startCli: typeof loginInBrowser
  private operation?: AbortController
  private account?: IdentityState['account']
  private pending?: NonNullable<IdentityState['pending']> & { code: string; interval: number }

  private readonly clientId: string
  private readonly cli?: string
  private readonly transport: typeof fetch
  private readonly readCli: typeof fromCli
  private readonly now: () => number
  constructor(
    clientId = '',
    cli = findCli(),
    transport: typeof fetch = fetch,
    readCli = fromCli,
    now = Date.now,
    options: BrowserOptions = {},
  ) {
    this.exchange = clientPattern.test(clientId) ? exchangeEndpoint(options.exchange) : undefined
    this.startCli = options.startCli ?? loginInBrowser
    this.clientId = clientId
    this.cli = cli
    this.transport = transport
    this.readCli = readCli
    this.now = now
  }

  // Only public fields ever cross the isolated Electron bridge.
  current(): IdentityState {
    const result: IdentityState = { cli: !!this.cli, device: clientPattern.test(this.clientId) }
    if (this.exchange) result.web = true
    if (this.account) result.account = { ...this.account }
    if (this.browser) {
      const { via, code: userCode, expiresAt } = this.browser
      result.pending = { via, userCode, expiresAt, nextPoll: this.now() + 650 }
    }
    if (this.pending) {
      const { userCode, expiresAt, nextPoll } = this.pending
      result.pending = { userCode, expiresAt, nextPoll }
    }
    return result
  }

  private clearBrowser() {
    const attempt = this.browser
    this.browser = undefined
    if (attempt) {
      clearTimeout(attempt.timer)
      attempt.controller.abort()
    }
  }

  private async fromToken(reply: Reply, signal: AbortSignal, via: 'device' | 'web') {
    if (
      reply.error ||
      typeof reply.access_token !== 'string' ||
      !reply.access_token ||
      typeof reply.token_type !== 'string' ||
      reply.token_type.toLowerCase() !== 'bearer'
    )
      throw Error('GitHub 没有完成授权，请重试。')
    if (reply.scope) throw Error('登录只需要公开身份。请检查应用授权范围。')
    const data = await this.request('https://api.github.com/user', signal, undefined, reply.access_token)
    return profile(data, via)
  }

  private begin(via: BrowserAttempt['via'], open?: (url: string) => Promise<void>) {
    if (via === 'web' && (!this.exchange || !open)) throw Error('此版本未配置网页回调登录')
    if (via === 'cli-web' && (!open || !this.cli || this.current().device))
      throw Error('请使用当前版本提供的 GitHub 登录方式')
    const controller = new AbortController()
    const { signal } = controller
    const ttl = via === 'web' ? 300000 : 900000
    const item: BrowserAttempt = {
      via,
      controller,
      expiresAt: this.now() + ttl,
      timer: setTimeout(() => controller.abort(), ttl),
    }
    item.timer.unref()
    this.browser = item
    const flow =
      via === 'web'
        ? authorizeWeb(
            this.clientId,
            signal,
            async (url) => {
              item.url = url
              await open!(url)
            },
            async (fields) => {
              const reply = await this.request(this.exchange!, signal, fields)
              return this.fromToken(reply, signal, 'web')
            },
          ).then((who) => profile(who, 'web'))
        : this.startCli(this.cli!, signal, (code) => {
            if (!signal.aborted && this.browser === item && /^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code))
              item.code = code
          }).then(async () => {
            if (signal.aborted || this.browser !== item || !item.code) throw Error('网页授权未完成')
            return profile(await this.readCli(this.cli!, signal), 'cli')
          })
    void flow.then(
      (who) => {
        if (!signal.aborted && this.browser === item) item.account = who
      },
      (error) => {
        if (!signal.aborted && this.browser === item)
          item.failure =
            error instanceof Error && /^(GitHub |登录|无法|未取得|网页授权)/.test(error.message)
              ? error.message
              : 'GitHub 登录失败，请检查网络并重试。'
      },
    )
    return this.current()
  }

  private pollBrowser(item: BrowserAttempt) {
    const expired = item.controller.signal.aborted || this.now() >= item.expiresAt
    if (expired || item.failure || item.account) {
      this.clearBrowser()
      if (expired) throw Error('本次登录已过期，请重新登录。')
      if (item.failure) throw Error(item.failure)
      this.account = item.account
    }
    return this.current()
  }

  private async request(
    url: string,
    signal: AbortSignal,
    fields?: Record<string, string>,
    token?: string,
  ): Promise<Reply> {
    try {
      const response = await this.transport(url, {
        method: fields ? 'POST' : 'GET',
        credentials: 'omit',
        redirect: 'error',
        cache: 'no-store',
        signal: AbortSignal.any([signal, AbortSignal.timeout(18000)]),
        headers: {
          Accept: 'application/json',
          'User-Agent': 'JAgent-Desktop',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: fields ? new URLSearchParams(fields) : undefined,
      })
      if (!response.ok) throw Error()
      const data = await response.json()
      if (!data || typeof data !== 'object') throw Error()
      return data as Reply
    } catch {
      throw Error('暂时无法连接 GitHub，请检查网络后重试。')
    }
  }

  async run(action: IdentityAction, open?: (url: string) => Promise<void>, copy?: (code: string) => void) {
    if (action === 'current') return this.current()
    if (action === 'disconnect' || action === 'cancel') {
      this.clearBrowser()
      this.operation?.abort()
      this.operation = undefined
      this.pending = undefined
      if (action === 'disconnect') this.account = undefined
      return this.current()
    }
    if (action === 'open' || action === 'copy-open') {
      const pending = this.current().pending
      if (!pending || pending.expiresAt <= this.now() || !open) throw Error('请重新登录 GitHub')
      const url = pending.via === 'web' ? this.browser?.url : pending.userCode ? devicePage : undefined
      if (!url) throw Error('请等待登录页面就绪')
      if (action === 'copy-open') {
        if (!pending.userCode || !copy) throw Error('请手动复制验证码')
        copy(pending.userCode)
      }
      try {
        await open(url)
      } catch {
        throw Error('无法打开系统浏览器，请检查默认浏览器设置。')
      }
      return this.current()
    }
    if (!['cli', 'device', 'web', 'cli-web', 'poll'].includes(action) || this.operation || this.account)
      throw Error('当前无法切换 GitHub 身份')
    if (action !== 'poll' && (this.pending || this.browser)) throw Error('请先取消本次登录')
    if (action === 'web' || action === 'cli-web') return this.begin(action, open)
    if (action === 'poll' && this.browser) return this.pollBrowser(this.browser)
    const op = new AbortController()
    const { signal } = op
    this.operation = op
    try {
      if (action === 'cli') {
        if (!this.cli) throw Error('未找到 GitHub CLI')
        const data = await this.readCli(this.cli, signal)
        if (!signal.aborted) this.account = profile(data, 'cli')
      } else if (action === 'device') {
        if (!this.current().device) throw Error('此版本尚未配置 GitHub 登录')
        const issued = this.now()
        const reply = await this.request('https://github.com/login/device/code', signal, {
          client_id: this.clientId,
          scope: '',
        })
        if (signal.aborted) return this.current()
        if (reply.error === 'device_flow_disabled') throw Error('请先在 GitHub 应用设置中开启 Device Flow。')
        const { verification_uri, user_code, device_code, interval = 5, expires_in } = reply
        if (
          verification_uri !== devicePage ||
          typeof user_code !== 'string' ||
          !/^[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(user_code) ||
          typeof device_code !== 'string' ||
          !device_code ||
          device_code.length > 512 ||
          typeof expires_in !== 'number' ||
          !Number.isSafeInteger(expires_in) ||
          expires_in < 1 ||
          expires_in > 3600 ||
          !Number.isSafeInteger(interval) ||
          interval < 1 ||
          interval > 3600
        )
          throw Error('无法取得验证码，请检查 GitHub 应用配置。')
        this.pending = {
          userCode: user_code,
          code: device_code,
          expiresAt: issued + expires_in * 1000,
          interval: interval * 1000,
          nextPoll: this.now() + interval * 1000,
        }
      } else {
        const pending = this.pending
        if (!pending || this.now() >= pending.expiresAt) throw Error('验证码已过期，请重新登录。')
        if (this.now() < pending.nextPoll) return this.current()
        const reply = await this.request('https://github.com/login/oauth/access_token', signal, {
          client_id: this.clientId,
          device_code: pending.code,
          grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        })
        if (signal.aborted) return this.current()
        if (reply.error === 'authorization_pending' || reply.error === 'slow_down') {
          if (reply.error === 'slow_down')
            pending.interval = Math.max(
              pending.interval + 5000,
              Number.isSafeInteger(reply.interval) ? (reply.interval ?? 0) * 1000 : 0,
            )
          pending.nextPoll = this.now() + pending.interval
          return this.current()
        }
        if (reply.error === 'access_denied') throw Error('已在 GitHub 取消授权。')
        if (reply.error === 'expired_token' || this.now() >= pending.expiresAt)
          throw Error('验证码已过期，请重新登录。')
        const who = await this.fromToken(reply, signal, 'device')
        if (!signal.aborted) {
          this.account = who
          this.pending = undefined
        }
      }
      return this.current()
    } catch (error) {
      if (signal.aborted) return this.current()
      this.pending = undefined
      throw error
    } finally {
      if (this.operation === op) this.operation = undefined
    }
  }
}
