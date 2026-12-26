import { randomBytes } from 'node:crypto'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { existsSync } from 'node:fs'
import { project, jar } from './paths.mjs'
import { temporaryDirectory } from './temp.mjs'

// Start the same standalone Java class a business developer can run in an IDE.
// The client only receives an address and a per-launch credential.
export async function withExpenseService(use) {
  if (!existsSync(jar)) throw Error('Build jagent-server first.')
  const home = process.env.JAGENT_JAVA_HOME || process.env.JAVA_HOME
  const java = home ? join(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java'
  const source = join(project, 'jagent-examples/src/main/java/dev/jagent/examples/ExpenseWorkspace.java')
  const token = randomBytes(32).toString('base64url')
  const data = temporaryDirectory('expense')
  const child = spawn(java, ['-cp', jar, source, '0'], {
    env: { ...process.env, JAGENT_TOKEN: token },
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  })
  child.stdin.on('error', () => {})
  const closed = new Promise((resolve) => child.once('close', resolve))
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Example service timed out')), 30000)
      const lines = createInterface({ input: child.stdout })
      lines.on('line', (line) => {
        const match = /^JAGENT_DESKTOP_PORT=(\d+)$/.exec(line)
        if (match) {
          clearTimeout(timer)
          resolve(match[1])
        }
      })
      child.once('error', reject)
      child.once('close', () => {
        clearTimeout(timer)
        reject(Error('Could not start ExpenseWorkspace with Java 21'))
      })
    })
    const env = { ...process.env, JAGENT_DESKTOP_PORT: port, JAGENT_TOKEN: token, JAGENT_DATA_DIR: data.path }
    delete env.JAGENT_CONFIG
    delete env.ELECTRON_RUN_AS_NODE
    await use(env)
  } finally {
    child.stdin.end()
    const stop = setTimeout(() => child.kill(), 5000)
    await closed
    clearTimeout(stop)
    data.close()
  }
}
