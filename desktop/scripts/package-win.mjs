import {
  existsSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  readdirSync,
  mkdtempSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { homedir } from 'node:os'
import { temporaryDirectory } from './temp.mjs'
import { installGitHubCli } from './github-cli.mjs'
import { NtExecutable, NtExecutableResource, Resource, Data } from 'resedit'
import { desktop, project, jar, copyTree, require, resolveElectron } from './paths.mjs'

if (process.platform !== 'win32' || process.arch !== 'x64')
  throw Error('Build Windows x64 releases on Windows x64.')
if (!existsSync(jar)) throw Error('Build jagent-server first.')
const pkg = require('../package.json')
const root = join(project, 'dist')
mkdirSync(root, { recursive: true })
const id = `JAgent-Desktop-${pkg.version}-windows-x64-portable`
const output = existsSync(join(root, id)) ? mkdtempSync(join(root, id + '-')) : join(root, id)
mkdirSync(output, { recursive: true })
const image = join(output, 'JAgent')
const resources = join(image, 'resources')
const app = join(resources, 'app')
const bundled = join(image, 'JAgent.exe')
const electron = resolveElectron()
if (
  readFileSync(join(dirname(electron), 'version'), 'utf8').trim() !== require('electron/package.json').version
)
  throw Error('Electron runtime does not match the locked package version.')
const runtime = join(resources, 'runtime')

function checked(file, args, cwd = project, timeout = 240000, variables = {}) {
  const p = spawnSync(file, args, {
    cwd,
    env: { ...process.env, ...variables },
    timeout,
    windowsHide: true,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  if (p.error || p.status !== 0)
    throw Error(file + ' failed (' + (p.error?.message ?? p.status) + ') ' + p.stderr?.slice(-1000))
  return p.stdout
}

function executable() {
  const exe = NtExecutable.from(readFileSync(electron), { ignoreCert: true })
  const res = NtExecutableResource.from(exe)
  const icons = [16, 24, 32, 48, 64, 128, 256].map(
    (size) =>
      new Data.RawIconItem(readFileSync(join(desktop, 'assets', `brand-${size}.png`)), size, size, 32),
  )
  const group = Resource.IconGroupEntry.fromEntries(res.entries)[0]
  Resource.IconGroupEntry.replaceIconsForResource(res.entries, group?.id ?? 1, group?.lang ?? 1033, icons)
  for (const info of Resource.VersionInfo.fromEntries(res.entries)) {
    for (const lang of info.getAllLanguagesForStringValues()) {
      info.setStringValues(lang, {
        ProductName: 'JAgent',
        FileDescription: 'JAgent Desktop',
        OriginalFilename: 'JAgent.exe',
        InternalName: 'JAgent',
        CompanyName: 'JAgent contributors',
        LegalCopyright: 'JAgent contributors and Electron authors',
      })
    }
    info.setProductVersion(pkg.version)
    info.setFileVersion(pkg.version)
    info.outputToResourceEntries(res.entries)
  }
  res.outputResource(exe)
  writeFileSync(bundled, new Uint8Array(exe.generate()))
}

function notices() {
  const lock = require('../package-lock.json')
  const docs = []
  for (const [path, record] of Object.entries(lock.packages)) {
    if (!path || record.dev) continue
    const dir = join(desktop, path)
    const license = readdirSync(dir).find((name) => /^licen[cs]e(\.(txt|md))?$/i.test(name))
    const name = path.split('node_modules/').at(-1)
    if (!license) throw Error('Missing license for ' + name)
    docs.push(name + ' ' + record.version + '\n' + readFileSync(join(dir, license), 'utf8'))
  }
  writeFileSync(join(image, 'THIRD-PARTY-UI.txt'), docs.join('\n\n' + '-'.repeat(68) + '\n\n'))
  copyTree(
    join(project, 'third-party'),
    join(image, 'third-party'),
    (name) => name.startsWith('flatlaf') || name.startsWith('rsyntaxtextarea'),
  )
}

console.log('Preparing Electron and application resources…')
copyTree(dirname(electron), image, (name) => name === 'default_app.asar' || name === 'electron.exe')
mkdirSync(app, { recursive: true })
executable()
writeFileSync(
  join(app, 'package.json'),
  JSON.stringify(
    { name: pkg.name, productName: pkg.productName, main: pkg.main, version: pkg.version },
    null,
    2,
  ),
)
// Explicitly ship the production host and the renderer, never the separately bundled test harness.
for (const folder of ['host', 'view']) copyTree(join(desktop, 'dist', folder), join(app, 'dist', folder))
copyFileSync(jar, join(resources, 'jagent.jar'))
copyFileSync(join(project, 'LICENSE'), join(image, 'LICENSE-JAgent.txt'))
copyFileSync(join(project, 'SECURITY.md'), join(image, 'SECURITY.md'))
const portableReadme = readFileSync(join(desktop, 'README.md'), 'utf8')
  .replaceAll('](../docs/knowledge.md)', '](docs/knowledge.md)')
  .replaceAll('](../docs/', '](https://github.com/yqc1/JAgent/blob/v' + pkg.version + '/docs/')
writeFileSync(join(image, 'README.md'), portableReadme)
// Keep the guide offline. Source-only references are paths in the source tree, outside the ZIP.
const knowledgeGuide = readFileSync(join(project, 'docs', 'knowledge.md'), 'utf8').replace(
  /\[([^\]]+)\]\(\.\.\/([^)#]+)(?:#[^)]*)?\)/g,
  '$1（源码 `$2`）',
)
mkdirSync(join(image, 'docs'), { recursive: true })
writeFileSync(join(image, 'docs', 'knowledge.md'), knowledgeGuide)
notices()

console.log('Creating the Java runtime…')
const homes = [process.env.JAGENT_JAVA_HOME, process.env.JAVA_HOME, join(homedir(), '.jdks', '21')]
const home = homes.find((path) => path && existsSync(join(path, 'bin', 'jlink.exe')))
const jlink = home ? join(home, 'bin', 'jlink.exe') : 'jlink.exe'
const modules = [
  'java.base',
  'java.net.http',
  'jdk.httpserver',
  'jdk.crypto.ec',
  'jdk.charsets',
  'jdk.localedata',
  'java.naming',
  'java.logging',
  'java.management',
  'java.sql',
  'jdk.unsupported',
]
checked(jlink, [
  '--add-modules',
  modules.join(','),
  '--include-locales=en,zh',
  '--strip-debug',
  '--no-header-files',
  '--no-man-pages',
  '--compress=2',
  '--output',
  runtime,
])
const help = checked(join(runtime, 'bin', 'java.exe'), ['-jar', join(resources, 'jagent.jar'), '--help'])
if (!help.includes('JAgent') || !help.includes('--config')) throw Error('Bundled Java CLI did not start.')

const archive = join(output, id + '.zip')
console.log('Creating portable archive…')
// Windows tar can write filenames using the current ANSI code page. The JDK ZIP writer marks UTF-8.
const jarTool = home ? join(home, 'bin', 'jar.exe') : 'jar.exe'
await installGitHubCli(resources, jarTool, checked)
checked(jarTool, ['--create', '--no-manifest', '--file', archive, '-C', output, 'JAgent'])
const entries = new Set(
  checked(jarTool, ['-J-Dstdout.encoding=UTF-8', '--list', '--file', archive]).split(/\r?\n/),
)
if ([...entries].some((name) => name.startsWith('JAgent/resources/daily/')))
  throw Error('Personal workspaces must start without sample files.')
const verifyFiles = [
  'resources/jagent.jar',
  'resources/app/dist/host/main.cjs',
  'README.md',
  'docs/knowledge.md',
]
for (const name of verifyFiles) if (!entries.has('JAgent/' + name)) throw Error('Missing ZIP entry: ' + name)
const digest = createHash('sha256').update(readFileSync(archive)).digest('hex')
writeFileSync(archive + '.sha256', digest + '  ' + id + '.zip\n')
const unpack = temporaryDirectory('release')
try {
  // Some Windows tar builds skip UTF-8 entries that are outside the active ANSI code page.
  // Use the Windows ZIP reader, independently of the JDK writer. Pass the path as data.
  const powerShell = join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0')
  checked(
    join(powerShell, 'powershell.exe'),
    [
      '-NoProfile',
      '-NonInteractive',
      '-WindowStyle',
      'Hidden',
      '-Command',
      "$ProgressPreference = 'SilentlyContinue'; Expand-Archive -LiteralPath $env:JAGENT_VERIFY_ZIP -DestinationPath . -ErrorAction Stop",
    ],
    unpack.path,
    240000,
    // Do not load PowerShell 7 modules into the Windows PowerShell 5.1 process.
    { PSModulePath: join(powerShell, 'Modules'), JAGENT_VERIFY_ZIP: archive },
  )
  for (const name of verifyFiles) {
    const actual = readFileSync(join(unpack.path, 'JAgent', name))
    if (!actual.equals(readFileSync(join(image, name)))) throw Error('Changed release file: ' + name)
  }
  const packaged = join(unpack.path, 'JAgent')
  const server = join(packaged, 'resources', 'jagent.jar')
  const compiler = home ? join(home, 'bin', 'javac.exe') : 'javac.exe'
  checked(
    compiler,
    [
      '-encoding',
      'UTF-8',
      '--release',
      '21',
      '-cp',
      server,
      '-d',
      unpack.path,
      join(desktop, 'tests', 'PortableKnowledgeCheck.java'),
    ],
    unpack.path,
  )
  const localKnowledge = checked(
    join(packaged, 'resources', 'runtime', 'bin', 'java.exe'),
    ['-cp', [server, unpack.path].join(';'), 'PortableKnowledgeCheck', unpack.path, packaged],
    unpack.path,
  )
  if (!localKnowledge.includes('JAGENT_KNOWLEDGE_READY'))
    throw Error('Packaged SQLite, FTS5 or Wiki verification failed.')
  console.log('Packaged runtime verified: SQLite, Chinese search and Wiki rollback')
  const test = join(unpack.path, 'JAgent', 'JAgent.exe')
  const smoke = checked(test, ['--verify-desktop'], unpack.path, 40000)
  if (!smoke.includes('JAGENT_DESKTOP_READY'))
    throw Error('UI startup self-test failed: ' + smoke.slice(-400))
} finally {
  unpack.close()
}
console.log('Portable archive verified: ' + archive + '\nSHA-256 ' + digest)
