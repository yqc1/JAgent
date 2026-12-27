import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
const cliArgs = ['api', 'user', '--hostname', 'github.com', '--jq', '{id: .id, login: .login}']

// Never look up a program in a workspace, the current directory or a user-supplied server manifest.
export function findCli() {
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

export function fromCli(path: string, signal: AbortSignal): Promise<unknown> {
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
        reject(new Error('未能核对本机账号，请检查网络或选择「通过 GitHub 网页登录」。'))
      },
    )
  })
}

export const browserArguments = [
  'auth',
  'login',
  '--hostname',
  'github.com',
  '--web',
  '--clipboard=false',
  '--skip-ssh-key',
] as const

// gh performs its own OAuth exchange and credential storage. Only a device code and
// the fixed github.com verification destination may be accepted from its output.
export function loginInBrowser(
  executable: string,
  signal: AbortSignal,
  issued: (code: string) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(Error('登录已取消'))
      return
    }
    const child = spawn(executable, browserArguments, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: cliEnvironment(process.env),
      windowsHide: true,
      shell: false,
      signal,
    })
    let text = ''
    let ready = false
    let networkFailure = false
    const timer = setTimeout(() => {
      if (!ready) child.kill()
    }, 35000)
    const collect = (chunk: Buffer) => {
      if (ready || signal.aborted) return
      text = (text + chunk.toString('utf8')).slice(-4096)
      if (
        /timeout|timed out|reset by peer|connection|network|dial tcp|TLS handshake|no such host|unexpected EOF/i.test(
          text,
        )
      )
        networkFailure = true
      const match = text.match(/one-time code:[ \t]*([A-Z0-9]{4}-[A-Z0-9]{4})\s/i)
      if (!match || !/https:\/\/github\.com\/login\/device\s/.test(text)) return
      ready = true
      text = ''
      clearTimeout(timer)
      issued(match[1].toUpperCase())
    }
    child.stderr.on('data', collect)
    child.stdout.on('data', collect)
    child.once('error', () => {
      clearTimeout(timer)
      reject(Error('GitHub 登录服务无法启动，请重新打开应用。'))
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      if (signal.aborted) reject(Error('登录已取消'))
      else if (ready && code === 0) resolve()
      else if (networkFailure) reject(Error('暂时连不上 GitHub，请检查网络后重新登录。'))
      else
        reject(Error(ready ? 'GitHub 授权未完成，请重新登录。' : '未取得 GitHub 验证码，请检查网络后重试。'))
    })
  })
}
