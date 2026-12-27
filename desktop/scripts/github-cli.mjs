import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { temporaryDirectory } from './temp.mjs'
import { require } from './paths.mjs'

const pin = require('../github-cli.json')
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')

// Bundle the unmodified upstream executable and its license. No download at first sign-in.
export async function installGitHubCli(resources, jar, checked) {
  const dir = temporaryDirectory('cli-package')
  try {
    const file = 'gh_' + pin.version + '_windows_amd64.zip'
    const url = 'https://github.com/cli/cli/releases/download/v' + pin.version + '/' + file
    let bytes
    if (process.env.JAGENT_GH_ARCHIVE) bytes = readFileSync(process.env.JAGENT_GH_ARCHIVE)
    else {
      const response = await fetch(url, { signal: AbortSignal.timeout(120000) })
      if (!response.ok || !response.url.startsWith('https://'))
        throw Error('Cannot download official GitHub CLI')
      bytes = Buffer.from(await response.arrayBuffer())
    }
    if (sha(bytes) !== pin.archiveSha256) throw Error('GitHub CLI archive checksum mismatch')
    const archive = join(dir.path, file)
    writeFileSync(archive, bytes)
    checked(jar, ['--extract', '--file', archive, 'LICENSE', 'bin/gh.exe'], dir.path)
    const exe = readFileSync(join(dir.path, 'bin', 'gh.exe'))
    const license = readFileSync(join(dir.path, 'LICENSE'))
    if (sha(exe) !== pin.binarySha256 || sha(license) !== pin.licenseSha256)
      throw Error('GitHub CLI file verification failed')
    const target = join(resources, 'github-cli')
    mkdirSync(target)
    writeFileSync(join(target, 'gh.exe'), exe)
    writeFileSync(join(target, 'LICENSE'), license)
    console.log('Verified official GitHub CLI ' + pin.version)
  } finally {
    dir.close()
  }
}
