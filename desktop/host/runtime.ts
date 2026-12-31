import { providerProblem } from '../shared/provider-errors'
import { app } from 'electron'
import { createHash, randomBytes } from 'node:crypto'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'
import { basename, join, resolve } from 'node:path'
import type { Runtime } from '../shared/contracts'
import { request } from './transport'
import { serviceEnvironment } from './service-environment'
import { trustedGitHubCli } from './trusted-cli'
import type { ModelCheck } from '../shared/models'
import { execFile } from 'node:child_process'

export interface RuntimeConnection {
  root: string
  token: string
  authority?: string
  grants?: import('./session-grants').SessionGrants
  info: Runtime
  config?: string
  close(): void
}

export function java() {
  const exe = process.platform === 'win32' ? 'java.exe' : 'java'
  const homes = [
    join(process.resourcesPath, 'runtime'),
    process.env.JAGENT_JAVA_HOME,
    process.env.JAVA_HOME,
    join(app.getPath('home'), '.jdks', '21'),
  ]
  for (const home of homes) if (home && existsSync(join(home, 'bin', exe))) return join(home, 'bin', exe)
  return exe
}

function stop(child: ChildProcessWithoutNullStreams) {
  if (child.exitCode !== null) return
  child.stdin.end()
  const timer = setTimeout(() => {
    if (child.exitCode === null) child.kill()
  }, 5000)
  timer.unref()
  child.once('exit', () => clearTimeout(timer))
}

function awaitPort(child: ChildProcessWithoutNullStreams) {
  return new Promise<number>((resolvePort, reject) => {
    const timeout = setTimeout(() => reject(Error('Java 启动超时，请检查配置中的模型和 MCP 服务')), 40_000)
    const lines = createInterface({ input: child.stdout })
    let ready = false
    lines.on('line', (line: string) => {
      const match = /^JAgent API http:\/\/127\.0\.0\.1:(\d+)\/v1$/.exec(line)
      if (!match || ready) return
      ready = true
      clearTimeout(timeout)
      resolvePort(Number(match[1]))
    })
    child.stderr.resume()
    child.once('error', () => {
      clearTimeout(timeout)
      reject(Error('无法启动 Java 21，请设置 JAGENT_JAVA_HOME'))
    })
    child.once('exit', () => {
      clearTimeout(timeout)
      if (!ready) reject(Error('Java 服务启动失败，请核对 JDK、配置文件、环境变量与数据目录权限'))
    })
  })
}

export function bundledJar() {
  const jar = app.isPackaged
    ? join(process.resourcesPath, 'jagent.jar')
    : resolve(__dirname, '../../../jagent-server/target/jagent-server-0.12.0-all.jar')
  if (!existsSync(jar)) throw Error('缺少 jagent.jar。请先在仓库根目录构建 jagent-server。')
  return jar
}

interface PersonalRuntime {
  name: string
  localModel: boolean
  labels: Record<string, string>
  keys: Record<string, string>
}

// The connection test uses the same Java provider as chat, with no tools, history or business data.
export function probeModel(config: string, model: string, keys: Record<string, string>): Promise<ModelCheck> {
  const start = Date.now()
  const args = [
    '-jar',
    bundledJar(),
    'run',
    '--config',
    config,
    '--worker',
    'assistant',
    '--task',
    'Reply only with OK.',
    '--json',
  ]
  return new Promise((resolve, reject) => {
    execFile(
      java(),
      args,
      {
        windowsHide: true,
        env: serviceEnvironment(process.env, keys),
        timeout: 35000,
        maxBuffer: 256 * 1024,
        encoding: 'utf8',
      },
      (error, stdout) => {
        let status, usage, failure, answer
        try {
          const run = JSON.parse(stdout)
          status = run.status
          failure = String(run.error || '').match(/Model HTTP (\d{3})/)?.[1]
          usage = run.usage
          answer = run.text
        } catch {
          /* Never echo provider errors or response bodies into UI error messages. */
        }
        if (
          !error &&
          status === 'SUCCEEDED' &&
          usage?.modelCalls === 1 &&
          typeof answer === 'string' &&
          answer.trim()
        ) {
          resolve({
            model,
            elapsed: Date.now() - start,
            input: usage.inputTokens,
            output: usage.outputTokens,
          })
        } else {
          const issue = failure ? providerProblem(Number(failure)) : undefined
          const hint =
            issue?.hint ??
            (error?.killed ? '连接超时，请检查网络后重试。' : '请检查服务地址、模型 ID 与流式响应设置。')
          reject(Error('连接测试失败' + (failure ? ' · HTTP ' + failure : '') + '，' + hint))
        }
      },
    )
  })
}

function profileScope(root?: string) {
  return root ? createHash('sha256').update(root).digest('hex').slice(0, 24) + ':' : ''
}

export function personalNamespace(root: string | undefined, config: string) {
  return (
    profileScope(root) + 'config-' + createHash('sha256').update(resolve(config)).digest('hex').slice(0, 24)
  )
}

export async function connect(
  config?: string,
  external = false,
  personal?: PersonalRuntime,
  profileRoot?: string,
): Promise<RuntimeConnection> {
  const platform = process.platform
  const scope = profileScope(profileRoot)
  if (external) {
    const port = Number(process.env.JAGENT_DESKTOP_PORT)
    const token = process.env.JAGENT_TOKEN
    if (!Number.isInteger(port) || port < 1 || port > 65535 || !token || token.length < 24)
      throw Error('外部服务需要有效的本机端口和 JAGENT_TOKEN')
    const root = `http://127.0.0.1:${port}/v1`
    await request(root, token, ['/health'])
    return {
      root,
      token,
      info: { platform, mode: 'external', namespace: scope + 'api-' + port, name: '本地 API · ' + port },
      close() {},
    }
  }
  const jar = bundledJar()
  if (!config) throw Error('请先登录并配置个人模型，或连接已配置的业务服务。')
  const namespace = personalNamespace(undefined, config)
  const state = join(profileRoot ?? app.getPath('userData'), 'workspaces', namespace)
  const token = randomBytes(36).toString('base64url')
  const authority = personal ? randomBytes(36).toString('base64url') : undefined
  const args = [
    ...(personal && trustedGitHubCli ? ['-Djagent.knowledge.gh=' + trustedGitHubCli] : []),
    '-Dstdout.encoding=UTF-8',
    '-Dstderr.encoding=UTF-8',
    '-jar',
    jar,
    'serve',
    '--managed',
    ...(authority ? ['--desktop-grants'] : []),
    '--port',
    '0',
    '--state',
    state,
    '--config',
    resolve(config),
  ]
  const env = serviceEnvironment(process.env, personal?.keys)
  const child = spawn(java(), args, { windowsHide: true, shell: false, stdio: 'pipe', env })
  child.stdin.on('error', () => {})
  child.stdin.write(token + '\n' + (authority ? authority + '\n' : ''), 'ascii')
  try {
    const port = await awaitPort(child)
    const root = `http://127.0.0.1:${port}/v1`
    await request(root, token, ['/health'])
    return {
      root,
      token,
      authority,
      config,
      info: {
        mode: 'config',
        personal: !!personal,
        localModel: !!personal?.localModel,
        modelLabels: personal?.labels,
        namespace: scope + namespace,
        platform,
        name: personal?.name ?? basename(config),
      },
      close: () => stop(child),
    }
  } catch (error) {
    stop(child)
    throw error
  }
}
