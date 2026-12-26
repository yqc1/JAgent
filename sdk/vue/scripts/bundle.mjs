import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  writeFileSync,
  readFileSync,
} from 'node:fs'
import { basename, join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { copySources, makeStarter, includeRuntime, pack, pkg, repo, root, checksum } from './starter.mjs'

const label = 'JAgent-Vue3-' + pkg.version
const dist = join(repo, 'dist')
mkdirSync(dist, { recursive: true })
const release = join(dist, label)
const output =
  existsSync(release) && readdirSync(release).length ? mkdtempSync(join(dist, label + '-')) : release
const archive = pack(output)
const app = join(output, label)
makeStarter(app, archive)
includeRuntime(app)
copySources(join(root, 'demo-dist'), join(app, 'demo-dist'))
copyFileSync(join(root, 'README.md'), join(app, 'SDK.md'))
const instructions = readFileSync(join(root, 'scripts/START.md'), 'utf8')
  .replaceAll('](../example/', '](example/')
  .replace('](../README.md)', '](SDK.md)')
  .replace(
    '](../../../jagent-server/src/main/java/dev/jagent/server/PurchaseRequests.java)',
    '](PurchaseRequests.java)',
  )
  .replace(
    '](../../../jagent-examples/src/main/java/dev/jagent/examples/TravelDesk.java)',
    '](TravelDesk.java)',
  )
writeFileSync(join(app, 'README.md'), instructions)
const launch = ['@echo off', 'setlocal', 'cd /d "%~dp0"', 'node scripts\\demo.mjs', 'if errorlevel 1 pause']
writeFileSync(join(app, 'start-demo.cmd'), launch.join('\r\n') + '\r\n')
if (!readFileSync(join(app, 'SDK.md'), 'utf8').includes('@jagent/vue')) throw Error('Missing SDK README')
const windows = process.platform === 'win32'
const bundle = join(output, label + (windows ? '.zip' : '.tar.gz'))
execFileSync(windows ? 'tar.exe' : 'tar', [windows ? '-acf' : '-czf', bundle, label], {
  cwd: output,
  windowsHide: true,
  timeout: 60000,
})
for (const path of [archive, bundle]) console.log(basename(path), checksum(path))
console.log('Verified build inputs in', output)
