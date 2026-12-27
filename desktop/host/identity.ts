import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { IdentityAction, IdentityState } from '../shared/identity.ts'

const devicePage = 'https://github.com/login/device'
const clientPattern = /^[A-Za-z0-9]{16,32}$/
const cliArgs = ['api', 'user', '--hostname', 'github.com', '--jq', '{id: .id, login: .login}']

// Never look up a program in a workspace, the current directory or a user-supplied server manifest.
function findCli() {
  const candidates =
    process.platform === 'win32'
      ? [process.env.ProgramFiles, process.env.ProgramW6432]
          .filter((p): p is string => !!p && isAbsolute(p))
          .map((p) => join(p, 'GitHub CLI', 'gh.exe'))
      : ['/usr/bin/gh', '/usr/local/bin/gh', '/opt/homebrew/bin/gh']
  return candidates.find((p) => existsSync(p))
}

export function cliEnvironment(source: NodeJS.ProcessEnv) {
  const env: NodeJS.ProcessEnv = {
    GH_PROMPT_DISABLED: '1',
    GH_NO_UPDATE_NOTIFIER: '1',
    GH_NO_EXTENSION_UPDATE_NOTIFIER: '1',
    GH_HOST: 'github.com',
    GH_PAGER: 'cat',
    NO_COLOR: '1',
  }
  for (const key of [
    'HOME',
    'SystemRoot',
    'WINDIR',
    'USERPROFILE',
    'APPDATA',
    'LOCALAPPDATA',
    'TEMP',
    'TMP',
    'LANG',
    'XDG_CONFIG_HOME',
    'DBUS_SESSION_BUS_ADDRESS',
    'HTTPS_PROXY',
    'NO_PROXY',
  ]) {
    if (source[key]) env[key] = source[key]
  }
  return env
}

function fromCli(path: string, signal: AbortSignal): Promise<unknown> {
  return new Promise((resolve, reject) => {
    execFile(
      path,
      cliArgs,
      {
        env: cliEnvironment(process.env),
        windowsHide: true,
        shell: false,
        timeout: 25000,
        maxBuffer: 4096,
        signal,
      },
      (err, out) => {
        if (!err) {
          try {
            resolve(JSON.parse(out))
            return
          } catch {
            /* No command output in IPC errors. */
          }
        }
        reject(new Error('无法核对 GitHub CLI 身份，请检查网络或先在终端运行 gh auth login。'))
      },
    )
  })
}

function profile(data: unknown, via: 'cli' | 'device') {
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
  ) {
    this.clientId = clientId
    this.cli = cli
    this.transport = transport
    this.readCli = readCli
    this.now = now
  }

  // Only public fields ever cross the isolated Electron bridge.
  current(): IdentityState {
    const result: IdentityState = { cli: !!this.cli, device: clientPattern.test(this.clientId) }
    if (this.account) result.account = { ...this.account }
    if (this.pending) {
      const { userCode, expiresAt, nextPoll } = this.pending
      result.pending = { userCode, expiresAt, nextPoll }
    }
    return result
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

  async run(action: IdentityAction, open?: (url: string) => Promise<void>) {
    if (action === 'current') return this.current()
    if (action === 'disconnect' || action === 'cancel') {
      this.operation?.abort()
      this.operation = undefined
      this.pending = undefined
      if (action === 'disconnect') this.account = undefined
      return this.current()
    }
    if (action === 'open') {
      if (!this.pending || this.pending.expiresAt <= this.now() || !open) throw Error('请重新获取设备验证码')
      await open(devicePage)
      return this.current()
    }
    if (!['cli', 'device', 'poll'].includes(action) || this.operation || this.account)
      throw Error('当前无法切换 GitHub 身份')
    if (action !== 'poll' && this.pending) throw Error('请先取消本次登录')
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
        if (
          reply.error ||
          !reply.access_token ||
          typeof reply.access_token !== 'string' ||
          reply.token_type?.toLowerCase() !== 'bearer'
        )
          throw Error('GitHub 没有完成授权，请重试。')
        if (reply.scope) throw Error('登录只需要公开身份。请检查应用授权范围。')
        // Consume the token once. Neither the access token nor a refresh token is retained.
        const who = await this.request('https://api.github.com/user', signal, undefined, reply.access_token)
        if (!signal.aborted) {
          this.account = profile(who, 'device')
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
