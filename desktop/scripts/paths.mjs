import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { existsSync, mkdirSync, readdirSync, copyFileSync, mkdtempSync } from 'node:fs'
import { join, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const project = dirname(desktop)
export const jar = join(project, 'jagent-server', 'target', 'jagent-server-0.12.0-all.jar')
export const require = createRequire(import.meta.url)

export function copyTree(source, target, skip = () => false) {
  mkdirSync(target, { recursive: true })
  for (const node of readdirSync(source, { withFileTypes: true })) {
    if (skip(node.name)) continue
    const file = join(source, node.name)
    const destination = join(target, node.name)
    if (node.isDirectory()) copyTree(file, destination)
    else if (node.isFile()) copyFileSync(file, destination)
    else throw Error('Unsupported runtime entry ' + node.name)
  }
}

function versionCheck(executable) {
  const check = spawnSync(executable, ['--version'], {
    stdio: 'pipe',
    windowsHide: true,
    timeout: 12000,
    encoding: 'utf8',
  })
  return check
}

export function resolveElectron() {
  const installed = require('electron')
  if (process.platform !== 'win32') return installed
  // With a cached runtime and npm ci --ignore-scripts Electron falls back to an extensionless path.
  const executable = !existsSync(installed) && existsSync(installed + '.exe') ? installed + '.exe' : installed
  const test = versionCheck(executable)
  if (test.status === 0) return executable
  // Some Windows volumes fail before Electron can initialize. Try the standard per-user application location.
  if (test.status >>> 0 !== 0x80000003 || !process.env.LOCALAPPDATA)
    throw Error('Electron startup check failed (' + (test.error?.message ?? test.status) + ')')
  const base = join(process.env.LOCALAPPDATA, 'JAgent', 'runtime-cache')
  const version = require('electron/package.json').version
  mkdirSync(base, { recursive: true })
  const ready = join(base, version + '-' + process.arch, 'electron.exe')
  if (existsSync(ready) && versionCheck(ready).stdout?.trim() === 'v' + version) return ready
  const target = existsSync(dirname(ready)) ? mkdtempSync(join(base, version + '-')) : dirname(ready)
  copyTree(dirname(executable), target)
  const local = join(target, 'electron.exe')
  if (versionCheck(local).stdout?.trim() !== 'v' + version)
    throw Error('无法初始化 Electron。请核对应用文件完整性和系统兼容性。')
  console.log('Electron runtime ready in the per-user application directory.')
  return local
}
