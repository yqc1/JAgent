import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'

import { createServer } from 'node:net'
import { basename, dirname, isAbsolute } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const host = '127.0.0.1'
export type LocalFiles = { server: string; weights: string; name: string }

async function freePort() {
  return new Promise<number>((resolve, reject) => {
    const listener = createServer()
    listener.once('error', reject)
    listener.listen(0, host, () => {
      const address = listener.address()
      listener.close(() => {
        if (!address || typeof address === 'string') reject(Error('无法分配模型服务端口'))
        else resolve(address.port)
      })
    })
  })
}

function launchOptions({ server, weights, name }: LocalFiles) {
  if (!server || !weights || ![server, weights].every((p) => isAbsolute(p) && existsSync(p)))
    throw Error('请在模型设置中重新选择 llama-server 程序和 GGUF 文件')

  if (!name.trim() || name.length > 160 || name.startsWith('-') || /[\r\n,]/.test(name))
    throw Error('请检查本地模型名称')
  return { server, weights, name }
}

// Only the opt-in local profile owns this subprocess. No model path or credential crosses IPC.
export class LocalModel {
  private child?: ChildProcess
  private closed = false
  private current?: { key: string; name: string; root: string }

  constructor(readonly files: LocalFiles) {}

  get running() {
    return !!this.current && this.child?.exitCode === null && this.child.signalCode === null
  }

  async ready() {
    const profile = this.current
    if (!profile || !this.running) return false
    const response = await fetch(profile.root + '/health', {
      redirect: 'error',
      signal: AbortSignal.timeout(1800),
    }).catch(() => null)
    return profile === this.current && this.running && response?.ok === true
  }

  stop() {
    this.current = undefined
    if (this.child && this.child.exitCode === null && this.child.signalCode === null) this.child.kill()
    this.child = undefined
  }

  close() {
    this.closed = true
    this.stop()
  }

  async start() {
    if (this.current && this.running) return this.current
    const { server, weights, name } = launchOptions(this.files)
    const port = await freePort()
    const root = `http://${host}:${port}`
    const key = randomBytes(32).toString('base64url')
    const env = Object.fromEntries(
      Object.entries(process.env).filter(
        ([k]) => !/^(JAGENT_|LLAMA_|ELECTRON_|OPENAI_|ANTHROPIC_|DEEPSEEK_)/i.test(k),
      ),
    )
    env.LLAMA_API_KEY = key
    if (this.closed) throw Error('应用已关闭')
    // A relative argument avoids lossy Windows argv conversion for non-ASCII parent directories.
    const child = spawn(
      server,
      [
        '-m',
        './' + basename(weights),
        '--alias',
        name,
        '--no-webui',
        '--host',
        host,
        '--port',
        String(port),
        '-c',
        '4096',
        '-np',
        '2',
        '-t',
        '3',
        '-n',
        '384',
        '--temp',
        '0.1',
        '--seed',
        '42',
      ],
      { cwd: dirname(weights), windowsHide: true, shell: false, stdio: 'ignore', env },
    )
    this.child = child
    let failed = false
    child.once('error', () => {
      failed = true
    })
    const stopped = () =>
      failed || child.exitCode !== null || child.signalCode !== null || this.child !== child
    try {
      const until = Date.now() + 90000
      while (!stopped() && Date.now() < until) {
        const health = await fetch(root + '/health', {
          redirect: 'error',
          signal: AbortSignal.timeout(1500),
        }).catch(() => null)
        if (health?.ok) {
          const options = { redirect: 'error' as const, signal: AbortSignal.timeout(5000) }
          // Some builds allow public model listings. Verify that the actual inference route requires a key.
          const anonymous = await fetch(root + '/v1/chat/completions', {
            ...options,
            method: 'POST',
            body: '{}',
            headers: { 'content-type': 'application/json' },
          })
          if (anonymous.status !== 401) throw Error('本机推理服务未启用 API 密钥，请检查 llama-server 版本')
          const response = await fetch(root + '/v1/models', {
            ...options,
            headers: { Authorization: 'Bearer ' + key },
          })
          const models = response.ok ? ((await response.json()) as { data?: { id: string }[] }) : {}
          if (!models.data?.some((m) => m.id === name) || stopped()) throw Error('无法验证已加载的本地模型')
          if (stopped()) break
          this.current = { key, name, root }
          return this.current
        }
        await delay(250)
      }
      throw Error('本地模型加载失败，请检查 llama-server、GGUF 文件与可用内存')
    } catch (error) {
      this.stop()
      throw error
    }
  }
}
