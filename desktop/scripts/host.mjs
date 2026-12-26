import { build } from 'esbuild'

await build({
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
