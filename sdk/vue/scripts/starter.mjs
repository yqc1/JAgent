import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { resolve, join, basename, dirname } from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'

export const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
export const repo = resolve(root, '../..')
export const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
export function run(cwd, args, env = process.env) {
  execFileSync(process.execPath, args, { cwd, env, stdio: 'inherit', timeout: 240000, windowsHide: true })
}
export function npm(cwd, ...args) {
  if (!process.env.npm_execpath) throw Error('Run via npm run')
  run(cwd, [process.env.npm_execpath, ...args])
}
export function checksum(file) {
  const sha = createHash('sha256').update(readFileSync(file)).digest('hex')
  writeFileSync(file + '.sha256', sha + '  ' + basename(file) + '\n')
  return sha
}
export function pack(dir) {
  mkdirSync(dir, { recursive: true })
  const file = join(dir, 'jagent-vue-' + pkg.version + '.tgz')
  if (existsSync(file)) throw Error('Destination archive already exists. Choose a clean output folder.')
  npm(root, 'pack', '--ignore-scripts', '--silent', '--pack-destination', dir)
  if (!existsSync(file)) throw Error('Package missing')
  return file
}
export function copySources(from, to) {
  mkdirSync(to, { recursive: true })
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const src = join(from, entry.name)
    const dst = join(to, entry.name)
    if (entry.isDirectory()) copySources(src, dst)
    else if (entry.isFile()) copyFileSync(src, dst)
    else throw Error('Unexpected source entry')
  }
}
function json(path, data) {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
}
export function makeStarter(dir, archive) {
  mkdirSync(dir, { recursive: true })
  copyFileSync(archive, join(dir, basename(archive)))
  copySources(join(root, 'example'), join(dir, 'example'))
  for (const file of ['index.html', 'LICENSE']) copyFileSync(join(root, file), join(dir, file))
  mkdirSync(join(dir, 'scripts'), { recursive: true })
  copyFileSync(join(root, 'scripts', 'demo.mjs'), join(dir, 'scripts', 'demo.mjs'))
  const dev = pkg.devDependencies
  json(join(dir, 'package.json'), {
    name: 'jagent-travel-example',
    private: true,
    type: 'module',
    version: pkg.version,
    scripts: { build: 'vue-tsc --noEmit && vite build', demo: 'node scripts/demo.mjs' },
    dependencies: { vue: dev.vue, '@jagent/vue': 'file:./' + basename(archive) },
    devDependencies: Object.fromEntries(
      ['@vitejs/plugin-vue', 'typescript', 'vite', 'vue-tsc'].map((k) => [k, dev[k]]),
    ),
  })
  json(join(dir, 'tsconfig.json'), {
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      lib: ['ES2023', 'DOM', 'DOM.Iterable'],
      strict: true,
      noEmit: true,
      noUnusedLocals: true,
      noUncheckedSideEffectImports: true,
      types: [],
    },
    include: ['example/**/*.ts', 'example/**/*.vue'],
  })
  writeFileSync(
    join(dir, 'vite.config.mjs'),
    "import vue from '@vitejs/plugin-vue'\nexport default {plugins:[vue()],base:'./',build:{outDir:'demo-dist'}}\n",
  )
}
export function includeRuntime(dir) {
  const lib = join(dir, 'lib')
  mkdirSync(lib, { recursive: true })
  copyFileSync(join(repo, 'jagent-server/target/jagent-server-0.12.0-all.jar'), join(lib, 'server.jar'))
  copyFileSync(join(repo, 'jagent-examples/target/jagent-examples-0.12.0.jar'), join(lib, 'examples.jar'))
  copyFileSync(
    join(repo, 'jagent-examples/src/main/java/dev/jagent/examples/TravelDesk.java'),
    join(dir, 'TravelDesk.java'),
  )
  copyFileSync(
    join(repo, 'jagent-server/src/main/java/dev/jagent/server/PurchaseRequests.java'),
    join(dir, 'PurchaseRequests.java'),
  )
  for (const name of ['EvidenceReview', 'ReviewTour', 'StockReview']) {
    copyFileSync(
      join(
        repo,
        name === 'ReviewTour'
          ? 'jagent-examples/src/main/java/dev/jagent/examples/'
          : 'jagent-server/src/main/java/dev/jagent/server/samples/',
        name + '.java',
      ),
      join(dir, name + '.java'),
    )
  }
  const notices = join(dir, 'third-party')
  mkdirSync(notices, { recursive: true })
  for (const name of readdirSync(join(repo, 'third-party')).filter(
    (f) => f.startsWith('jackson-') || f.startsWith('sqlite-jdbc-'),
  )) {
    copyFileSync(join(repo, 'third-party', name), join(notices, name))
  }
  copyFileSync(join(root, 'node_modules/vue/LICENSE'), join(notices, 'vue-LICENSE.txt'))
}
