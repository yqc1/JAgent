// The fixture host is bundled separately. The production main entry always requires a real GitHub login.
import { build } from 'esbuild'
import { copyFile, mkdir } from 'node:fs/promises'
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
          const fixture=process.env.JAGENT_FIXTURE_LOGIN
          const web=fixture==='web'
          const transport=async (url,init)=>{
            if(url==='https://exchange.example/github/oauth/exchange'&&init.body.get('code')==='approved')
              return Response.json({access_token:'fixture-only',scope:'',token_type:'bearer'})
            if(url==='https://api.github.com/user'&&init.headers.Authorization==='Bearer fixture-only')
              return Response.json({login:'developer-'+id,id})
            throw Error('Unexpected test request')
          }
          const startCli=async(_file,signal,issued)=>{
            if(!fixture)throw Error('No test login')
            issued('ABCD-1234')
            await new Promise((resolve,reject)=>{
              signal.addEventListener('abort',()=>reject(Error('cancel')),{once:true})
              approve=resolve
            })
          }
          let approve
          class FakeBrowser extends GitHubIdentity{
            run(action){
              return super.run(action,async(url)=>{
                if(url==='https://github.com/login/device'){
                  if(fixture==='code')approve()
                  return
                }
                const origin=new URL(url)
                if(origin.origin!=='https://github.com'||origin.pathname!=='/login/oauth/authorize')throw Error('Invalid website')
                const callback=new URL(origin.searchParams.get('redirect_uri'))
                if(callback.hostname!=='127.0.0.1')throw Error('Invalid callback')
                callback.searchParams.set('state',origin.searchParams.get('state'))
                callback.searchParams.set('code','approved')
                const response=await fetch(callback,{redirect:'error'})
                if(response.status!==200)throw Error('Callback failed')
              },code=>{if(code!=='ABCD-1234')throw Error('Unexpected clipboard data')})
            }
          }
          export const identity = new FakeBrowser(web?'JAgentFixtureOnly01':'', 'test-cli',transport,async()=>({login:'developer-'+id,id}),Date.now,{startCli,exchange:web?'https://exchange.example/github/oauth/exchange':undefined})
        `,
        }))
      },
    },
  ],
})
await mkdir(join(outdir, 'vision'), { recursive: true })
for (const name of ['worker.py', 'dataset.py'])
  await copyFile(join(desktop, 'vision', name), join(outdir, 'vision', name))
export const fixtureApp = join(outdir, 'main.cjs')
