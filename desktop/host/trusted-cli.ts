import { app } from 'electron'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import pin from '../github-cli.json'
import { findCli } from './cli-login'

function bundledCli() {
  if (!app.isPackaged || process.platform !== 'win32') return
  const exe = join(process.resourcesPath, 'github-cli', 'gh.exe')
  try {
    if (createHash('sha256').update(readFileSync(exe)).digest('hex') === pin.binarySha256) return exe
  } catch {
    // The platform may have quarantined the optional helper.
  }
}

// The renderer, a workspace and a repository manifest cannot supply an executable.
export const trustedGitHubCli = bundledCli() ?? findCli()
