import { build } from 'esbuild'

const githubId = process.env.JAGENT_BUILD_GITHUB_CLIENT_ID ?? ''
if (githubId && !/^[a-zA-Z0-9]{16,32}$/.test(githubId))
  throw Error('Expected a public GitHub OAuth client ID')
const exchange = process.env.JAGENT_BUILD_GITHUB_EXCHANGE_URL ?? ''
if (exchange && (!githubId || !/^https:\/\/[a-z0-9.-]+(?::\d+)?\/github\/oauth\/exchange$/i.test(exchange)))
  throw Error('Expected public client ID and HTTPS GitHub exchange endpoint')
await build({
  define: {
    BUILD_GITHUB_CLIENT_ID: JSON.stringify(githubId),
    BUILD_GITHUB_EXCHANGE_URL: JSON.stringify(exchange),
  },
  entryPoints: ['host/main.ts', 'host/preload.ts'],
  platform: 'node',
  target: 'node22',
  bundle: true,
  external: ['electron'],
  outdir: 'dist/host',
  outExtension: { '.js': '.cjs' },
  format: 'cjs',
  logLevel: 'info',
})
