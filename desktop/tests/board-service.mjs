// Only the test process can provision the Java integration fixtures. They are served as
// a third-party workspace so no fixture data or service switch is shipped in the desktop.
import { spawn } from 'node:child_process'
import { randomBytes, randomUUID } from 'node:crypto'
import { createInterface } from 'node:readline'
import { join } from 'node:path'
import { jar } from '../scripts/paths.mjs'
import { temporaryDirectory } from '../scripts/temp.mjs'

export async function withBoardService(test) {
  const home = process.env.JAGENT_JAVA_HOME || process.env.JAVA_HOME
  const java = home ? join(home, 'bin', process.platform === 'win32' ? 'java.exe' : 'java') : 'java'
  const token = randomBytes(36).toString('base64url')
  const temp = temporaryDirectory('boards')
  const child = spawn(
    java,
    [
      '-Dstdout.encoding=UTF-8',
      '-jar',
      jar,
      'serve',
      '--managed',
      '--demo',
      '--port',
      '0',
      '--state',
      temp.path,
    ],
    {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'inherit'],
      env: Object.fromEntries(
        ['PATH', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'JAVA_HOME']
          .filter((key) => process.env[key])
          .map((key) => [key, process.env[key]]),
      ),
    },
  )
  const closed = new Promise((resolve) => child.once('close', resolve))
  child.stdin.on('error', () => {})
  child.stdin.write(token + '\n', 'ascii')
  try {
    const address = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Local Java fixture timed out')), 20000)
      child.once('error', reject)
      child.once('close', () => {
        clearTimeout(timer)
        reject(Error('Java fixture closed before binding'))
      })
      createInterface({ input: child.stdout }).on('line', (line) => {
        const match = /^JAgent API (http:\/\/127\.0\.0\.1:\d+\/v1)$/.exec(line)
        if (match) {
          clearTimeout(timer)
          resolve(new URL(match[1]))
        }
      })
    })
    const request = async (path, body) => {
      const res = await fetch(address.href + path, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        redirect: 'error',
        signal: AbortSignal.timeout(15000),
      })
      if (!res.ok) throw Error('Fixture setup ' + path + ' returned ' + res.status)
      return res.json()
    }
    const create = async (id, title, template = 'blank', preset) =>
      request('/boards', { id, title, template, preset })
    const command = async (id, type, input = {}) =>
      request('/boards/' + id + '/commands', {
        commandId: randomUUID(),
        expectedVersion: (await request('/boards/' + id)).board.version,
        type,
        input,
      })
    const bound = async (id, title, preset, goal) => {
      await create(id, title, 'blank', preset)
      const plan = await request('/plans', { boardId: id, goal })
      return command(id, 'assignTeam', { steps: plan.steps, start: true })
    }
    await test({ port: address.port, token, request, create, command, bound })
  } finally {
    child.stdin.end()
    const stop = setTimeout(() => child.kill(), 5000)
    await closed
    clearTimeout(stop)
    temp.close()
  }
}
