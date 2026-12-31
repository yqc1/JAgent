import { execFileSync } from 'node:child_process'
import { join, delimiter } from 'node:path'
import { mkdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { root, repo, pkg } from './starter.mjs'

// The dataset only comes from ReviewTour's synthetic in-memory fixture. There is no
// user-supplied workspace, model provider, token or file path in the recording interface.
const classpath = [
  'jagent-examples/target/jagent-examples-' + pkg.version + '.jar',
  'jagent-server/target/jagent-server-' + pkg.version + '-all.jar',
]
  .map((x) => join(repo, x))
  .join(delimiter)
const env = Object.fromEntries(
  ['SystemRoot', 'WINDIR', 'JAVA_HOME', 'PATH', 'Path', 'LANG', 'TEMP', 'TMP']
    .filter((k) => process.env[k])
    .map((k) => [k, process.env[k]]),
)
const trace = JSON.parse(
  execFileSync(
    'java',
    ['-Dstdout.encoding=UTF-8', '-cp', classpath, 'dev.jagent.examples.ReviewTour', '--json'],
    {
      windowsHide: true,
      timeout: 45000,
      encoding: 'utf8',
      maxBuffer: 4000000,
      env,
    },
  ),
)
// Independent runs finish in either order. Use task-local artifact labels consistently.
// Strip opaque IDs, timestamps, logs, historical prompts and unrelated payloads.
function snapshot(view) {
  const b = view.board
  if (
    !(
      (b.id === 'trip' && b.preset === 'evidence-review') ||
      (b.id === 'stock' && b.preset === 'stock-review')
    ) ||
    b.tasks.length !== 3
  )
    throw Error('Unexpected tour data')
  const files = b.files.map((f) => ({
    ...f,
    text: '',
    at: 0,
    id: f.by.id + '-v' + f.version,
  }))
  const resolveFile = (id) => (id ? files[b.files.findIndex((f) => f.id === id)].id : null)
  const tasks = b.tasks.map((t) => ({
    ...t,
    run: null,
    output: resolveFile(t.output),
    decision: null,
    pendingQuestion: t.pendingQuestion ? { ...t.pendingQuestion, expiresAt: 0, choices: [] } : null,
  }))
  const messages = b.messages
    .filter((m) => ['message', 'question', 'reply', 'return', 'pass'].includes(m.kind))
    .map((m) => ({ ...m, at: 0, file: resolveFile(m.file) }))
  return {
    board: {
      id: b.id,
      title: b.title,
      version: b.version,
      template: b.template,
      preset: b.preset,
      updated: 0,
      data: {},
      tasks,
      messages,
      files,
      events: [],
      history: [],
      sequence: b.sequence,
    },
    projections: { review: view.projections.review },
    variables: {},
  }
}
const result = { waiting: snapshot(trace['0-direct'].waiting), branches: [] }
for (const choice of [0, 1]) {
  const base = trace[choice + '-direct']
  const branch = {
    report: snapshot(base.report),
    approved: snapshot(base.approved),
    rework: {},
  }
  for (const id of ['T-01', 'T-02', 'T-03']) {
    const selected = trace[choice + '-' + id]
    const impact = selected.impact
    const stable = (d) => ({ ...d, file: d.task + '-v' + d.version })
    if (selected.runs !== 3 + impact.rerun.length) throw Error('Unexpected invocation count')
    branch.rework[id] = {
      impact: {
        ...impact,
        expectedVersion: branch.report.board.version,
        rerun: impact.rerun.map(stable),
        retained: impact.retained.map(stable),
      },
      rerun: snapshot(selected.rerun),
      approved: snapshot(selected.approved),
    }
  }
  result.branches.push(branch)
}
const stock = trace.stock
if (
  stock.proof.executions !== 5 ||
  stock.proof.after !== '94' ||
  !stock.stale.projections.review.staleTasks.includes('T-02')
)
  throw Error('Stock trace incomplete')
const stableStock = (d) => ({ ...d, file: d.task + '-v' + d.version })
result.stock = {
  report: snapshot(stock.report),
  stale: snapshot(stock.stale),
  impact: {
    ...stock.impact,
    rerun: stock.impact.rerun.map(stableStock),
    retained: stock.impact.retained.map(stableStock),
  },
  rerun: snapshot(stock.rerun),
  approved: snapshot(stock.approved),
}
writeFileSync(join(root, 'tour/recording.gen.json'), JSON.stringify(result))
const site = join(root, 'tour/public/site')
mkdirSync(site, { recursive: true })
copyFileSync(join(root, 'node_modules/vue/LICENSE'), join(site, 'vue-license.txt'))
copyFileSync(join(root, 'LICENSE'), join(site, 'license.txt'))
console.log('Verified 9 Java traces · 8 travel reviews and a supplier delay affecting 2 of 3 tasks')

for (const name of [
  'desktop-auto-live',
  'desktop-auto-side',
  'desktop-auto-result',
  'desktop-hiring',
  'desktop-web-handoff',
  'desktop-start',
  'desktop-session-access',
]) {
  copyFileSync(join(repo, 'docs/images/' + name + '.png'), join(site, name + '.png'))
}
copyFileSync(join(repo, 'docs/images/desktop-motion.webm'), join(site, 'desktop-motion.webm'))
copyFileSync(join(repo, 'desktop/assets/brand-64.png'), join(site, 'brand.png'))
