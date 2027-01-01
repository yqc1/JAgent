// Single-user development bridge, only for the in-memory TravelDesk example.
import { existsSync, createReadStream, readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { join, delimiter, resolve, extname } from 'node:path'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { createServer, request } from 'node:http'
import { once } from 'node:events'
import { createInterface } from 'node:readline'

const root = fileURLToPath(new URL('../', import.meta.url))
const repo = resolve(root, '../..')
const local = '127.0.0.1'
const prefix = '/api/jagent'
const java = process.platform === 'win32' ? 'java.exe' : 'java'
const envKeys = [
  'SystemRoot',
  'SYSTEMROOT',
  'WINDIR',
  'TEMP',
  'TMP',
  'PATH',
  'Path',
  'HOME',
  'LANG',
  'JAVA_HOME',
  'USERPROFILE',
]
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
}
const id = '[a-zA-Z0-9_-]{1,64}'
const read = new RegExp(
  '^/(?:health|workers|session-summaries|(?:sessions|panels)(?:/' +
    id +
    ')?|(?:boards|runs)(?:/' +
    id +
    '(?:/events|/tasks/' +
    id +
    '/impact)?)?)$',
)
const write = new RegExp(
  '^/(?:plans|runs|boards|boards/' +
    id +
    '/commands|sessions/' +
    id +
    '/fork|panels/' +
    id +
    '/actions/' +
    id +
    '|runs/' +
    id +
    '/(?:cancel|approvals/' +
    id +
    '))$',
)
function deny(res, status) {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify({ error: 'Request not available' }))
}
export function allowed(method, path) {
  return method === 'GET' ? read.test(path) : method === 'POST' && write.test(path)
}

function javaPath() {
  const homes = [process.env.JAVA_HOME]
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA)
      homes.push(
        ...['0.12.0', '0.11.0', '0.10.0', '0.9.0', '0.8.1', '0.8.0', '0.6.0'].map((v) =>
          join(process.env.LOCALAPPDATA, 'JAgent', 'Desktop', v, 'JAgent', 'resources', 'runtime'),
        ),
        join(process.env.LOCALAPPDATA, 'JAgent', 'Desktop', '0.5.1', 'JAgent', 'resources', 'runtime'),
        join(process.env.LOCALAPPDATA, 'JAgent', 'Desktop', '0.5.0', 'JAgent', 'resources', 'runtime'),
        join(process.env.LOCALAPPDATA, 'JAgent', 'Desktop', '0.2.0', 'JAgent', 'resources', 'runtime'),
        join(process.env.LOCALAPPDATA, 'JAgent', 'Desktop', '0.1.4', 'JAgent', 'resources', 'runtime'),
      )
    if (process.env.USERPROFILE) homes.push(join(process.env.USERPROFILE, '.jdks', '21'))
  }
  for (const home of homes) {
    if (!home) continue
    const release = join(home, 'release'),
      executable = join(home, 'bin', java)
    if (!existsSync(executable) || !existsSync(release)) continue
    const version = /^JAVA_VERSION="(\d+)/m.exec(readFileSync(release, 'utf8'))
    if (version && Number(version[1]) >= 21) return executable
  }
  return java
}
async function startJava() {
  const classes = existsSync(join(root, 'lib', 'examples.jar'))
    ? [join(root, 'lib', 'examples.jar'), join(root, 'lib', 'server.jar')]
    : [
        resolve(repo, 'jagent-examples/target/jagent-examples-0.12.0.jar'),
        resolve(repo, 'jagent-server/target/jagent-server-0.12.0-all.jar'),
      ]
  if (!classes.every((file) => existsSync(file)))
    throw Error('请先在仓库根目录执行 mvn package，生成 Java 示例和服务。')
  const token = randomBytes(32).toString('hex')
  const env = Object.fromEntries(envKeys.filter((k) => process.env[k]).map((k) => [k, process.env[k]]))
  env.JAGENT_TOKEN = token
  const executable = javaPath()
  const child = spawn(
    executable,
    ['-XX:ActiveProcessorCount=2', '-cp', classes.join(delimiter), 'dev.jagent.examples.TravelDesk'],
    {
      env,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  const lines = createInterface({ input: child.stdout })
  child.stdin.on('error', () => {})
  child.stderr.resume()
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return
    const exit = once(child, 'exit').catch(() => {})
    child.stdin.end()
    const timeout = setTimeout(() => child.kill(), 3500)
    try {
      await exit
    } finally {
      clearTimeout(timeout)
    }
  }
  try {
    const port = await new Promise((ok, fail) => {
      const timer = setTimeout(() => fail(Error('Java 服务启动超时')), 20000)
      const failed = () => {
        clearTimeout(timer)
        fail(Error('Java 服务未启动，请检查 JDK 21 及示例构建产物。'))
      }
      child.once('error', failed)
      child.once('exit', failed)
      lines.on('line', (line) => {
        const m = /^JAGENT_DESKTOP_PORT=(\d+)$/.exec(line)
        if (m) {
          clearTimeout(timer)
          child.off('exit', failed)
          ok(Number(m[1]))
        }
      })
    })
    return { port, token, stop }
  } catch (e) {
    if (child.pid) await stop()
    throw e
  }
}
function proxy(req, res, backend, path) {
  if (!allowed(req.method, path)) return deny(res, 404)
  const headers = { Authorization: 'Bearer ' + backend.token }
  if (req.method === 'POST') {
    if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) return deny(res, 415)
    if (Number(req.headers['content-length']) > 524288) return deny(res, 413)
    headers['Content-Type'] = 'application/json'
  }
  const last = req.headers['last-event-id']
  if (last !== undefined) {
    if (!/^\d{1,16}$/.test(last)) return deny(res, 400)
    headers['Last-Event-ID'] = last
  }
  const upstream = request(
    {
      host: local,
      port: backend.port,
      path: '/v1' + path,
      method: req.method,
      headers,
    },
    (response) => {
      res.writeHead(response.statusCode ?? 502, {
        'Content-Type': response.headers['content-type'] ?? 'application/json',
        'X-Accel-Buffering': 'no',
      })
      res.flushHeaders()
      response.on('error', () => res.destroy())
      response.pipe(res)
    },
  )
  upstream.on('error', () => {
    if (!res.headersSent && !res.destroyed) deny(res, 502)
    else res.destroy()
  })
  res.on('close', () => upstream.destroy())
  req.on('error', () => upstream.destroy())
  req.pipe(upstream)
}
// https://fetch.spec.whatwg.org/#port-blocking
// 0 requests OS allocation. The address actually assigned still needs a browser check.
const blockedPorts = new Set([
  1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53, 69, 77, 79, 87, 95, 101, 102, 103, 104,
  109, 110, 111, 113, 115, 117, 119, 123, 135, 137, 139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515,
  526, 530, 531, 532, 540, 548, 554, 556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049,
  3659, 4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697, 10080,
])
function checkPort(port) {
  if (!Number.isInteger(port) || port < 0 || port > 65535)
    throw Error('JAGENT_DEMO_PORT 需要填写 0 到 65535 的整数，填 0 可自动选择端口。')
  if (blockedPorts.has(port))
    throw Error(`浏览器不允许访问端口 ${port}。请更换 JAGENT_DEMO_PORT 或设为 0 自动选择端口。`)
}
async function closeGateway(server) {
  const closed = new Promise((done) => server.close(done))
  server.closeAllConnections()
  await closed
}
export async function listenForBrowser(server, port = 0) {
  checkPort(port)
  // Keep the actual listener open once accepted. A separate free-port check would race other apps.
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      server.listen(port, local)
      await once(server, 'listening')
    } catch (e) {
      if (port && e.code === 'EADDRINUSE')
        throw Object.assign(
          Error(`端口 ${port} 已被占用。请更换 JAGENT_DEMO_PORT 或设为 0 自动选择端口。`, { cause: e }),
          { code: e.code },
        )
      throw e
    }
    const assigned = server.address().port
    if (!blockedPorts.has(assigned)) return new URL(`http://${local}:${assigned}`).origin
    await closeGateway(server)
  }
  throw Error('未能分配浏览器可用的端口，请通过 JAGENT_DEMO_PORT 指定其他端口。')
}
export async function startDemo({ port = 0, dir = join(root, 'demo-dist') } = {}) {
  checkPort(port)
  if (!existsSync(join(dir, 'index.html'))) throw Error('请先运行 npm run build:demo')
  const backend = await startJava()
  let origin = ''
  const server = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    )
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    const path = req.url ?? ''
    if ('http://' + req.headers.host !== origin || (req.headers.origin && req.headers.origin !== origin))
      return deny(res, 403)
    if (path.startsWith(prefix + '/')) {
      if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site']))
        return deny(res, 403)
      if (req.method === 'POST' && req.headers.origin !== origin) return deny(res, 403)
      return proxy(req, res, backend, path.slice(prefix.length))
    }
    if (req.method !== 'GET' || !/^\/(?:index\.html|assets\/[a-zA-Z0-9_-]+\.(?:css|js|svg|png))?$/.test(path))
      return deny(res, 404)
    const file = join(dir, path === '/' ? 'index.html' : path.slice(1))
    if (!existsSync(file)) return deny(res, 404)
    res.writeHead(200, { 'Content-Type': contentTypes[extname(file)] })
    createReadStream(file)
      .on('error', () => res.destroy())
      .pipe(res)
  })
  try {
    origin = await listenForBrowser(server, port)
    return {
      origin,
      async close() {
        await Promise.all([closeGateway(server), backend.stop()])
      },
    }
  } catch (e) {
    await backend.stop()
    throw e
  }
}
async function launch() {
  const port = Number(process.env.JAGENT_DEMO_PORT ?? 0)
  const demo = await startDemo({ port })
  console.log('差旅管理示例已启动，浏览器访问 ' + demo.origin + ' ，按 Ctrl+C 停止。')
  let closing = false
  const exit = async () => {
    if (!closing) {
      closing = true
      await demo.close()
    }
  }
  process.on('SIGINT', exit)
  process.on('SIGTERM', exit)
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await launch().catch((error) => {
    console.error('差旅管理示例启动失败。' + error.message)
    process.exitCode = 1
  })
}
