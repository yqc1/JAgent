// The fixture host is bundled separately. The production main entry always requires a real GitHub login.
import { build } from 'esbuild'
import { join } from 'node:path'
import { desktop } from '../scripts/paths.mjs'

const outdir = join(desktop, 'dist', 'fixtures')
await build({
  absWorkingDir: desktop,
  entryPoints: ['host/main.ts', 'host/preload.ts'],
  platform: 'node',
  target: 'node22',
  bundle: true,
  external: ['electron'],
  outdir,
  outExtension: { '.js': '.cjs' },
  format: 'cjs',
  plugins: [
    {
      name: 'isolated-desktop-tests',
      setup(builder) {
        builder.onLoad({ filter: /[\\/]host[\\/]login-policy\.ts$/ }, () => ({
          loader: 'ts',
          resolveDir: join(desktop, 'host'),
          contents: `
          import { GitHubIdentity } from './identity'
          import { tmpdir } from 'node:os'
          import { isAbsolute,relative } from 'node:path'
          import { realpathSync } from 'node:fs'
          const root=process.env.JAGENT_DATA_DIR
          const location=root ? relative(realpathSync(tmpdir()),root) : ''
          if(!location || isAbsolute(location) || !/^jagent-[a-z]/i.test(location)) throw Error('Tests require an isolated temporary project')
          const id=Number(process.env.JAGENT_FIXTURE_ID)
          export const loginRequired=!!id
          export const identity = new GitHubIdentity('', 'test-cli',fetch,async()=>({login:'developer-'+id,id}))
        `,
        }))
      },
    },
  ],
})
export const fixtureApp = join(outdir, 'main.cjs')
