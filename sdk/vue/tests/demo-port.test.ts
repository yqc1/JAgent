import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { listenForBrowser, startDemo } from '../scripts/demo.mjs'

test('the launcher reports a blocked port on one line with a way back to automatic selection', () => {
  const cmd = fileURLToPath(new URL('../scripts/demo.mjs', import.meta.url))
  const child = spawnSync(process.execPath, [cmd], {
    env: { SystemRoot: process.env.SystemRoot, JAGENT_DEMO_PORT: '6668' },
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000,
  })
  assert.equal(child.status, 1)
  assert.equal(child.stdout, '')
  assert.match(child.stderr.trim(), /^差旅管理示例启动失败。.*6668.*JAGENT_DEMO_PORT.*0.*$/)
})

// Use a deterministic allocator: no host port configuration, Java or browser required.
class Listener extends EventEmitter {
  assigned = 0
  attempts: number[] = []
  released: number[] = []
  next: number[] = []
  listen(port: number, address: string) {
    assert.equal(this.assigned, 0, 'previous listener must be closed before retry')
    assert.equal(address, '127.0.0.1')
    this.attempts.push(port)
    this.assigned = this.next.shift() ?? (port || 6668)
    queueMicrotask(() => this.emit('listening'))
  }
  address() {
    return { port: this.assigned }
  }
  close(done: () => void) {
    queueMicrotask(() => {
      this.assigned = 0
      done()
    })
  }
  closeAllConnections() {
    this.released.push(this.assigned)
  }
}
test('a restricted OS port is released and retried on loopback without closing the chosen listener', async () => {
  const server = new Listener()
  server.next = [6668, 6669, 10080, 52614]
  assert.equal(await listenForBrowser(server, 0), 'http://127.0.0.1:52614')
  assert.deepEqual(server.attempts, [0, 0, 0, 0])
  assert.deepEqual(server.released, [6668, 6669, 10080])
  assert.equal(server.assigned, 52614)
})
test('repeated assignments have a bound and never leave an unusable listener open', async () => {
  const server = new Listener()
  await assert.rejects(listenForBrowser(server), /JAGENT_DEMO_PORT/)
  assert.equal(server.assigned, 0)
  assert.equal(server.attempts.length, 12)
  assert.deepEqual(server.released, Array(12).fill(6668))
})
test('invalid and blocked choices fail before loading the demo. Fixed valid ports are respected', async () => {
  for (const port of [-1, 0.5, 65536, NaN, 22, 6000, 6668, 6697, 10080]) {
    await assert.rejects(startDemo({ port, dir: 'missing-demo' }), /JAGENT_DEMO_PORT/)
  }
  const server = new Listener()
  assert.equal(await listenForBrowser(server, 8080), 'http://127.0.0.1:8080')
  assert.deepEqual(server.attempts, [8080])
  assert.equal(await listenForBrowser(new Listener(), 80), 'http://127.0.0.1')
})
test('an occupied explicit port stays an error with a recovery hint and no random fallback', async () => {
  const server = new Listener()
  server.listen = (port) => {
    server.attempts.push(port)
    queueMicrotask(() => server.emit('error', Object.assign(Error('occupied'), { code: 'EADDRINUSE' })))
  }
  await assert.rejects(listenForBrowser(server, 8080), {
    code: 'EADDRINUSE',
    message: /8080.*JAGENT_DEMO_PORT/,
  })
  assert.deepEqual(server.attempts, [8080])
})
