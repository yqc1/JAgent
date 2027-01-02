import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'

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

// Ship only the two reviewed worker sources. Never copy a local Python environment, models or user data.
await mkdir('dist/host/vision', { recursive: true })
for (const file of ['worker.py', 'dataset.py']) {
  await copyFile('vision/' + file, 'dist/host/vision/' + file)
}
