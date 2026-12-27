import { app } from 'electron'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { readFileSync } from 'node:fs'
import pin from '../github-cli.json'
import { GitHubIdentity } from './identity'
import { findCli } from './cli-login'
declare const BUILD_GITHUB_CLIENT_ID: string
declare const BUILD_GITHUB_EXCHANGE_URL: string

function bundledCli() {
  if (!app.isPackaged || process.platform !== 'win32') return
  const exe = join(process.resourcesPath, 'github-cli', 'gh.exe')
  try {
    if (createHash('sha256').update(readFileSync(exe)).digest('hex') === pin.binarySha256) return exe
  } catch {
    /* Keep device login available when a security product quarantines the optional helper. */
  }
  return undefined
}
export const loginRequired: boolean = true
const configuredId = process.env.JAGENT_GITHUB_CLIENT_ID
const exchange =
  process.env.JAGENT_GITHUB_EXCHANGE_URL ?? (configuredId ? undefined : BUILD_GITHUB_EXCHANGE_URL)
export const identity = new GitHubIdentity(
  configuredId ?? BUILD_GITHUB_CLIENT_ID,
  bundledCli() ?? findCli(),
  fetch,
  undefined,
  Date.now,
  { exchange },
)
