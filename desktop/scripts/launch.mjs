import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { desktop, resolveElectron } from './paths.mjs'
import { withExpenseService } from './expense.mjs'

async function launch(env) {
  const flags = ['--verify-desktop', '--local-model'].filter((flag) => process.argv.includes(flag))
  const app = spawn(resolveElectron(), [desktop, ...flags], { stdio: 'inherit', windowsHide: true, env })
  const [code] = await once(app, 'exit')
  process.exitCode = code ?? 1
}

if (process.argv.includes('--expense')) await withExpenseService(launch)
else await launch(process.env)
