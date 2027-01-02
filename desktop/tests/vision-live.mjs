// Opt-in end-to-end worker test with a real local interpreter, trusted weights and annotated dataset.
import { VisionHost } from '../host/vision.ts'
import { strict as assert } from 'node:assert'
import { mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { resolve, join, dirname } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const [python, weight, data, extra] = process.argv.slice(2)
if (!python || !weight || !data)
  throw Error('Supply trusted Python, a YOLO detection .pt and a labelled dataset folder/ZIP')
const home = await mkdtemp(join(tmpdir(), 'jagent-vision-'))
const inputs = {
  python: resolve(python),
  weight: resolve(weight),
  directory: resolve(data),
  zip: resolve(data),
  video: join(desktop, '../design/reviews/vision-parking.webm'),
}
const namespace = 'vision-test'
const options = {
  home,
  namespace,
  script: join(desktop, 'vision/worker.py'),
  dialogs: { choose: async (k) => inputs[k], confirm: async () => true },
}
const host = new VisionHost(options)
async function wait(job, expected = 'completed') {
  assert.ok(job)
  const deadline = Date.now() + 6 * 60_000
  while (host.busy && Date.now() < deadline) await delay(120)
  const status = await host.invoke('library')
  assert.equal(status.job.id, job.id)
  assert.equal(status.job.status, expected, status.job.error ?? job.kind + ' timed out')
  assert.equal(status.job.error, undefined)
  console.log(job.kind, expected)
  return status.job.result
}

try {
  await wait(await host.invoke('pick', 'python'))
  const dataset = await wait(
    await host.invoke('pick', (await stat(data)).isDirectory() ? 'directory' : 'zip'),
  )
  const video = await wait(await host.invoke('pick', 'video'))
  const original = await wait(await host.invoke('pick', 'weight'))
  const config = { device: 'cpu', epochs: 1, size: 160, batch: 2, lr: 0.001, freeze: 0 }
  const start = () => host.invoke('train', { dataset, weight: original, config })
  const cancelled = await start()
  await assert.rejects(start())
  await delay(1000)
  await host.invoke('cancel', cancelled.id)
  await wait(cancelled, 'cancelled')
  assert.equal((await host.invoke('library')).trainings.length, 0)
  const best = await wait(await start())
  const lib = await host.invoke('library')
  assert.equal(lib.weights.length, 3)
  assert.equal(lib.weights[0].tag, 'best')
  assert.equal(lib.weights[1].tag, 'last')
  assert.equal(lib.trainings[0].metrics.length, 1)
  assert.ok(lib.trainings[0].metrics[0].map !== null)
  assert.ok(!JSON.stringify(lib).includes(home))
  console.log('real labels', lib.datasets[0].boxes, 'epoch 1', lib.trainings[0].metrics[0])
  const detect = async (w) =>
    wait(await host.invoke('detect', { weight: w, video, device: 'cpu', sampling: 'dense' }))
  const finished = await detect(best)
  assert.equal((await host.invoke('report', finished)).frames.length, 75)
  if (extra) inputs.weight = resolve(extra)
  const weightId = extra ? await wait(await host.invoke('pick', 'weight')) : original
  const report = await detect(weightId)
  const result = await host.invoke('report', report)
  assert.equal(result.frames.length, 75)
  const filter = { label: result.names.indexOf('car'), threshold: 50, minimum: 2 }
  const req = { report, filter, session: 'inspect', model: 'review' }
  const { ticket, summary } = await host.invoke('prepare', req)
  console.log('same-frame points', summary.points)
  if (summary.weight === '85a76fe86dd8') {
    assert.deepEqual(summary.points, [
      { ms: 3360, count: 2 },
      { ms: 3440, count: 2 },
    ])
  }
  assert.throws(() => host.claim(namespace, ticket, 'other', 'review'))
  assert.throws(() => host.claim(namespace, ticket, 'inspect', 'other'))
  assert.throws(() => host.claim('other', ticket, 'inspect', 'review'))
  assert.deepEqual(host.claim(namespace, ticket, 'inspect', 'review'), summary)
  assert.throws(() => host.claim(namespace, ticket, 'inspect', 'review'))
  await host.invoke('mark', { report, ms: result.frames[0].ms, issue: 'missed' })
  const pending = await host.invoke('prepare', req)
  await host.close()
  const restored = new VisionHost(options)
  assert.throws(() => restored.claim(namespace, pending.ticket, 'inspect', 'review'))
  assert.equal((await restored.invoke('library')).marks.length, 1)
  assert.equal((await restored.invoke('report', report)).samples, 75)
  const other = new VisionHost({ ...options, namespace: 'other' })
  assert.equal((await other.invoke('library')).reports.length, 0)
  await assert.rejects(other.invoke('media', video))
  await other.close()
  await restored.invoke('delete', video)
  assert.equal((await restored.invoke('library')).marks.length, 0)
  await assert.rejects(restored.invoke('report', report))
  await restored.close()
  console.log('VISION_LIVE_OK')
} finally {
  await host.close()
  if (dirname(resolve(home)) === resolve(tmpdir()) && home.startsWith(join(tmpdir(), 'jagent-vision-')))
    await rm(home, { recursive: true, force: true, maxRetries: 3 })
}
