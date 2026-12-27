import { createHash, randomBytes } from 'node:crypto'
import { createServer, type ServerResponse } from 'node:http'

export const callbackPath = '/oauth/github/callback'

export function exchangeEndpoint(raw?: string) {
  if (!raw) return undefined
  try {
    const url = new URL(raw)
    if (url.username || url.password || url.search || url.hash || url.pathname !== '/github/oauth/exchange')
      return undefined
    if (url.protocol !== 'https:' && !(url.protocol === 'http:' && url.hostname === '127.0.0.1'))
      return undefined
    return url.href
  } catch {
    return undefined
  }
}

function answer(response: ServerResponse, status: number, message: string) {
  if (response.destroyed) return
  response.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Security-Policy':
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'Referrer-Policy': 'no-referrer',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Connection: 'close',
  })
  // The document is static. Never reflect callback parameters or credentials.
  response.end(`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>JAgent Desktop</title>
    <style>body{margin:0;display:grid;place-items:center;min-height:100vh;background:#111218;color:#f6f5fa;font:16px system-ui,sans-serif}main{max-width:30em;padding:36px}b{color:#b6a3ff}h1{font-size:26px}p{color:#babac8;line-height:1.6}</style>
    <main><b>JAgent Desktop</b><h1>${message}</h1><p>请回到 JAgent 查看登录状态。现在可以关闭这个页面。</p></main></html>`)
}

type Exchange = (fields: Record<string, string>) => Promise<unknown>
// The OAuth secret stays on the separate exchange service. Only this one-time
// loopback listener knows the PKCE verifier for this browser session.
export function authorizeWeb(
  clientId: string,
  signal: AbortSignal,
  open: (url: string) => Promise<void>,
  exchange: Exchange,
) {
  const state = randomBytes(32).toString('base64url')
  const verifier = randomBytes(48).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return new Promise<unknown>((resolve, reject) => {
    if (signal.aborted) {
      reject(Error('登录已取消'))
      return
    }
    let host = '',
      redirect = '',
      claimed = false,
      done = false
    const server = createServer(
      { maxHeaderSize: 8192, headersTimeout: 5000, requestTimeout: 10000 },
      async (req, res) => {
        const params = new URLSearchParams(req.url?.slice(callbackPath.length + 1))
        if (
          req.method !== 'GET' ||
          req.headers.host !== host ||
          !req.url?.startsWith(callbackPath + '?') ||
          params.getAll('state').length !== 1 ||
          params.get('state') !== state ||
          done ||
          claimed
        ) {
          answer(res, 400, '此回调与当前登录不匹配')
          return
        }
        if (params.has('error')) {
          answer(res, 403, '未完成 GitHub 授权')
          finish(Error('GitHub 授权已取消，请重新登录。'))
          return
        }
        const code = params.get('code')
        if (params.getAll('code').length !== 1 || !code || !/^[a-zA-Z0-9._~-]{1,512}$/.test(code)) {
          answer(res, 400, '授权信息不完整')
          return
        }
        claimed = true
        try {
          const who = await exchange({
            client_id: clientId,
            code,
            code_verifier: verifier,
            redirect_uri: redirect,
          })
          if (done || signal.aborted) return
          answer(res, 200, 'GitHub 授权成功')
          finish(undefined, who)
        } catch {
          answer(res, 502, '无法完成身份验证')
          finish(Error('GitHub 授权验证失败，请重新登录或联系应用维护者。'))
        }
      },
    )
    function finish(error?: Error, result?: unknown) {
      if (done) return
      done = true
      signal.removeEventListener('abort', abort)
      server.close()
      if (error) reject(error)
      else resolve(result)
    }
    function abort() {
      finish(Error('登录已取消或过期'))
      server.closeAllConnections()
    }
    signal.addEventListener('abort', abort, { once: true })
    server.on('error', () => finish(Error('无法启动本机登录回调，请重试。')))
    server.maxConnections = 12
    server.setTimeout(42000, (socket) => socket.destroy())
    server.listen({ host: '127.0.0.1', port: 0, exclusive: true, signal }, () => {
      if (done || signal.aborted) {
        server.close()
        return
      }
      const addr = server.address()
      if (!addr || typeof addr === 'string') {
        finish(Error('无法启动本机登录回调'))
        return
      }
      host = '127.0.0.1:' + addr.port
      redirect = 'http://' + host + callbackPath
      const url = new URL('https://github.com/login/oauth/authorize')
      url.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirect,
        state,
        code_challenge: challenge,
        code_challenge_method: 'S256',
        scope: '',
        prompt: 'select_account',
      }).toString()
      open(url.href).catch(() => finish(Error('无法打开系统浏览器，请检查默认浏览器设置后重试。')))
    })
  })
}
