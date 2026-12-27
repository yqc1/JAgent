import { build } from 'esbuild'

const githubId = process.env.JAGENT_BUILD_GITHUB_CLIENT_ID ?? ''
if (githubId && !/^[a-zA-Z0-9]{16,32}$/.test(githubId))
  throw Error('Expected a public GitHub OAuth client ID')
await build({
  define: { BUILD_GITHUB_CLIENT_ID: JSON.stringify(githubId) },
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
