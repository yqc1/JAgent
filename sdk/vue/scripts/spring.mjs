// Stage a self-contained JAgent dependency set. Third-party npm and Maven modules still come
// from their normal registries. Only include explicit starter sources and checked packages.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { join, basename } from 'node:path'
import { execFileSync } from 'node:child_process'
import { pkg, repo, pack, copySources, checksum } from './starter.mjs'

const dist = join(repo, 'dist')
const name = 'JAgent-Spring-Vue-' + pkg.version
const base = join(repo, 'examples/spring-vue')
const maven = join(dist, 'jagent-maven-' + pkg.version + '.zip')
if (!existsSync(maven)) throw Error('Run java scripts/StageMaven.java first')
const root = mkdtempSync(join(dist, 'spring-consumer-'))
const project = join(root, name)
const web = join(project, 'web')
mkdirSync(web, { recursive: true })
for (const path of ['LICENSE', 'mvnw', 'mvnw.cmd']) copyFileSync(join(repo, path), join(project, path))
copySources(join(repo, '.mvn/wrapper'), join(project, '.mvn/wrapper'))
copySources(join(base, 'src'), join(project, 'src'))
copySources(join(base, 'web/src'), join(web, 'src'))
for (const path of ['index.html', 'tsconfig.json', 'vite.config.mjs'])
  copyFileSync(join(base, 'web', path), join(web, path))
copyFileSync(join(base, 'README.md'), join(project, 'README.md'))
const archive = process.env.JAGENT_CONSUMER_TGZ || pack(root)
if (basename(archive) !== 'jagent-vue-' + pkg.version + '.tgz') throw Error('Unexpected package name')
copyFileSync(archive, join(web, basename(archive)))
const npm = JSON.parse(readFileSync(join(base, 'web/package.json'), 'utf8'))
npm.dependencies['@jagent/vue'] = 'file:./' + basename(archive)
writeFileSync(join(web, 'package.json'), JSON.stringify(npm, null, 2) + '\n')
const pom = readFileSync(join(base, 'pom.xml'), 'utf8')
if (!pom.includes('<jagent.version>' + pkg.version + '</jagent.version>'))
  throw Error('Incorrect starter version')
writeFileSync(
  join(project, 'pom.xml'),
  pom.replace('https://yqc1.github.io/JAgent/maven/', 'file:${project.basedir}/maven/'),
)
const options = { windowsHide: true, stdio: 'inherit', timeout: 60000 }
const repository = join(project, 'maven')
mkdirSync(repository, { recursive: true })
execFileSync('jar', ['xf', maven], { ...options, cwd: repository })
const file = join(root, name + '.zip')
execFileSync('jar', ['--create', '--no-manifest', '--file', file, name], { ...options, cwd: root })
console.log(basename(file), checksum(file))
writeFileSync(join(dist, 'spring-consumer.txt'), project)
console.log('Prepared isolated starter in', project)
