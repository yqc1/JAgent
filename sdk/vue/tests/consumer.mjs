import { existsSync, mkdtempSync, realpathSync, rmSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, dirname, basename } from 'node:path'
import { makeStarter, pack, run, npm, root } from '../scripts/starter.mjs'
import assert from 'node:assert/strict'

const parent = realpathSync(tmpdir())
const scratch = mkdtempSync(join(parent, 'jagent-vue-host-'))
try {
  const tgz = process.env.JAGENT_CONSUMER_TGZ ? resolve(process.env.JAGENT_CONSUMER_TGZ) : pack(scratch)
  const host = join(scratch, 'portal')
  makeStarter(host, tgz)
  npm(host, 'install', '--prefer-offline', '--ignore-scripts', '--no-fund', '--no-audit')
  const packed = join(host, 'node_modules/@jagent/vue')
  assert.ok(existsSync(join(packed, 'dist/index.js')))
  assert.ok(!existsSync(join(packed, 'node_modules/vue')))
  assert.ok(!existsSync(join(packed, 'src')))
  assert.ok(existsSync(join(packed, 'style.css.d.ts')))
  writeFileSync(
    join(host, 'example', 'KnowledgeReviewPanel.vue'),
    readFileSync(join(packed, 'example', 'KnowledgeReviewPanel.vue')),
  )
  const compiler = JSON.parse(readFileSync(join(host, 'tsconfig.json'), 'utf8')).compilerOptions
  assert.deepEqual(compiler.types, [])
  assert.equal(compiler.noUncheckedSideEffectImports, true)
  assert.ok(!existsSync(join(host, 'node_modules/react')))
  for (const word of ['electron', 'DEEPSEEK_API_KEY', 'JAGENT_TOKEN', 'node:fs']) {
    assert.ok(!readFileSync(join(packed, 'dist/index.js'), 'utf8').includes(word))
  }
  // Keep the small widget snippets copyable against the actual installed declarations.
  const readme = readFileSync(join(packed, 'README.md'), 'utf8')
  const docs = readme.split('## 接入一张业务单据')[0]
  const examples = Array.from(docs.matchAll(/`{3}vue\r?\n([\s\S]*?)`{3}/g))
  assert.equal(examples.length, 2)
  for (const [index, block] of examples.entries())
    writeFileSync(join(host, 'example', 'WidgetExample' + index + '.vue'), block[1])
  const mount = docs.match(/`{3}ts\r?\n([\s\S]*?)`{3}/)
  assert.ok(mount)
  writeFileSync(
    join(host, 'example', 'mount-widget.ts'),
    mount[1] + '\nbot.update({badge:1})\nbot.unmount()\n',
  )
  const employee = readme
    .split('## 让已授权的员工处理一次任务')[1]
    ?.split('## 注入已有网关')[0]
    .match(/\x60{3}vue\r?\n([\s\S]*?)\x60{3}/)
  assert.ok(employee)
  writeFileSync(join(host, 'example', 'EmployeeExample.vue'), employee[1])
  // No vite/client or wildcard module declaration. Check the standalone public imports too.
  writeFileSync(
    join(host, 'example', 'StrictImport.ts'),
    "import '@jagent/vue/style.css'\nexport { JAgentTeamReview, JAgentWidget, mountJAgentWidget, createKnowledgeClient, JAgentKnowledgeReview, JAgentKnowledgeCitation, useKnowledgeReview } from '@jagent/vue'\n",
  )
  npm(host, 'run', 'build')
  console.log(
    'PASS · clean external Vue project, strict declaration checking, packaged ESM and production build',
  )
  const env = {
    ...process.env,
    JAGENT_DEMO_DIR: join(host, 'demo-dist'),
    JAGENT_PACKED_DIST: join(packed, 'dist'),
  }
  run(root, ['tests/browser.mjs'], env)
  run(root, ['tests/global-check.mjs'], env)
  run(root, ['tests/panel-refresh.mjs'], env)
  run(root, ['tests/flow.mjs'], env)
  run(root, ['tests/broadcast.mjs'], env)
  run(root, ['tests/messages.mjs'], env)
  run(root, ['tests/widget.mjs'], env)
  run(root, ['tests/recovery.mjs'], env)
  run(root, ['tests/stock.mjs'], env)
  run(root, ['tests/agui-widget.mjs'], env)
} finally {
  const path = realpathSync(scratch)
  if (dirname(path) !== parent || !basename(path).startsWith('jagent-vue-host-'))
    throw Error('Unexpected test path')
  rmSync(path, { recursive: true, force: true, maxRetries: 4, retryDelay: 250 })
}
