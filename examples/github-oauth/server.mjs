// Run separately from the desktop process, behind a TLS reverse proxy.
// The reverse proxy should rate-limit this route and disable request/response body logging.
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const tokenEndpoint = 'https://github.com/login/oauth/access_token'

export function createExchange({ clientId, secret, transport = fetch }) {
  if (!/^[A-Za-z0-9]{16,32}$/.test(clientId || '') || !secret)
    throw Error('Set the GitHub app ID and secret in the exchange service environment.')
  const server = createServer(
    { maxHeaderSize: 8192, requestTimeout: 10000, headersTimeout: 6000 },
    async (req, res) => {
      const reply = (status, data = { error: 'authorization_failed' }) => {
        if (res.destroyed) return
        res.writeHead(status, {
          'Cache-Control': 'no-store',
          'Content-Type': 'application/json',
          'X-Content-Type-Options': 'nosniff',
          Connection: 'close',
        })
        res.end(JSON.stringify(data))
      }
      if (
        req.method !== 'POST' ||
        req.url !== '/github/oauth/exchange' ||
        req.headers.origin ||
        req.headers['content-type']?.split(';')[0] !== 'application/x-www-form-urlencoded'
      )
        return reply(400)
      try {
        let body = ''
        for await (const chunk of req) {
          body += chunk
          if (body.length > 4096) return reply(413)
        }
        const fields = new URLSearchParams(body)
        const code = fields.get('code')
        const verifier = fields.get('code_verifier')
        const redirect = fields.get('redirect_uri')
        const port = redirect?.match(/^http:\/\/127\.0\.0\.1:([1-9]\d{3,4})\/oauth\/github\/callback$/)?.[1]
        if (
          fields.size !== 4 ||
          fields.get('client_id') !== clientId ||
          !port ||
          Number(port) < 1024 ||
          Number(port) > 65535 ||
          !code ||
          !/^[A-Za-z0-9._~-]{1,512}$/.test(code) ||
          !verifier ||
          !/^[A-Za-z0-9_-]{64}$/.test(verifier)
        )
          return reply(400)
        const response = await transport(tokenEndpoint, {
          method: 'POST',
          redirect: 'error',
          credentials: 'omit',
          cache: 'no-store',
          headers: { Accept: 'application/json', 'User-Agent': 'JAgent-GitHub-Exchange' },
          body: new URLSearchParams({
            client_id: clientId,
            client_secret: secret,
            code,
            code_verifier: verifier,
            redirect_uri: redirect,
          }),
          signal: AbortSignal.timeout(13000),
        })
        if (!response.ok) return reply(502)
        const token = await response.json()
        if (
          token.scope !== '' ||
          token.token_type?.toLowerCase() !== 'bearer' ||
          !token.access_token ||
          typeof token.access_token !== 'string'
        )
          return reply(403)
        reply(200, { access_token: token.access_token, token_type: 'bearer', scope: '' })
      } catch {
        reply(502)
      }
    },
  )
  server.setTimeout(20000, (socket) => socket.destroy())
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT || 8897)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid port')
  createExchange({
    clientId: process.env.JAGENT_GITHUB_CLIENT_ID,
    secret: process.env.JAGENT_OAUTH_SECRET,
  }).listen(port, '127.0.0.1', () => console.log('GitHub exchange ready on 127.0.0.1:' + port))
}
