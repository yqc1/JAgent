import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { serviceEnvironment } from './service-environment.ts'
import type { VisionProgress } from '../shared/vision.ts'

/** Error messages safe for IPC. Other errors (paths, dependency logs) stay out of chat. */
export class VisionError extends Error {}

export function ensure(ok: unknown, message: string): asserts ok {
  if (!ok) throw new VisionError(message)
}

function terminate(proc: ChildProcess) {
  const pid = proc.pid
  if (!pid || proc.exitCode !== null || proc.signalCode !== null) return
  if (process.platform === 'win32') {
    // A Windows virtualenv may have a launcher between us and the interpreter.
    const exe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe')
    execFile(exe, ['/PID', String(pid), '/T', '/F'], { windowsHide: true, timeout: 10_000 }, (error) => {
      if (error && proc.exitCode === null) proc.kill()
    })
  } else {
    try {
      process.kill(-pid, 'SIGKILL')
    } catch {
      proc.kill()
    }
  }
}

export function workerEnvironment(root: string) {
  const env = serviceEnvironment(process.env, {})
  // A work directory or repository must never be searched for DLLs or external commands.
  if (process.platform === 'win32') {
    const win = process.env.SystemRoot || 'C:\\Windows'
    for (const name in env) if (/^path$/i.test(name)) delete env[name]
    env.PATH = [join(win, 'System32'), win].join(';')
  } else env.PATH = '/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin'
  return {
    ...env,
    HOME: root,
    USERPROFILE: root,
    APPDATA: root,
    LOCALAPPDATA: root,
    TEMP: root,
    TMP: root,
    TMPDIR: root,
  }
}

/** One bounded line per progress update. Child stderr may contain sensitive paths or model output. */
export async function runVisionWorker(
  python: string,
  script: string,
  root: string,
  job: { op: string; [key: string]: unknown },
  signal: AbortSignal,
  update: (next: VisionProgress) => void,
) {
  signal.throwIfAborted()
  const proc = spawn(python, ['-I', '-B', '-X', 'utf8', script], {
    windowsHide: true,
    shell: false,
    cwd: root,
    env: workerEnvironment(root),
    detached: process.platform !== 'win32',
    stdio: ['pipe', 'pipe', 'ignore'],
  })
  let ready = false,
    failure = '',
    bytes = 0,
    stopped = false
  const stop = () => {
    if (!stopped) {
      stopped = true
      terminate(proc)
    }
  }
  const timer = setTimeout(
    () => {
      failure = '视觉任务超时，请减少数据量或检查本机环境'
      stop()
    },
    job.op === 'train' ? 24 * 3600_000 : job.op === 'detect' ? 3600_000 : 15 * 60_000,
  )
  signal.addEventListener('abort', stop, { once: true })
  try {
    const lines = createInterface({ input: proc.stdout })
    proc.stdout.on('data', (buf) => {
      bytes += buf.length
      if (bytes > 1024 * 1024) {
        failure = '视觉任务状态超限'
        stop()
      }
    })
    lines.on('line', (line) => {
      try {
        const value = JSON.parse(line)
        if (value.ready === true) ready = true
        else if (typeof value.error === 'string') failure = value.error.slice(0, 150)
        else if (
          ['trainSet', 'valSet', 'train', 'detect'].includes(value.phase) &&
          Number.isSafeInteger(value.done) &&
          Number.isSafeInteger(value.total)
        ) {
          update({
            phase: value.phase,
            done: value.done,
            total: value.total,
            metrics: value.metrics || undefined,
          })
        }
      } catch {
        failure = '无法读取视觉环境的任务状态'
        stop()
      }
    })
    proc.stdin.on('error', () => {
      failure = '无法写入视觉任务'
    })
    const code = await new Promise<number | null>((resolve, reject) => {
      proc.once('error', () => reject(new VisionError('无法启动所选 Python，请重新配置视觉环境')))
      proc.once('close', resolve)
      proc.stdin.end(JSON.stringify(job), 'utf8')
    })
    signal.throwIfAborted()
    ensure(code === 0 && ready && !failure, failure || '视觉环境异常退出，请检查 Python 版本或可用内存')
  } finally {
    signal.removeEventListener('abort', stop)
    clearTimeout(timer)
  }
}
