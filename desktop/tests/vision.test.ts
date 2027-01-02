import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkTraining,
  initialTraining,
  frameIndex,
  frameStats,
  visionTime,
  type VisionFrame,
} from '../shared/vision.ts'
import { workerEnvironment } from '../host/vision-process.ts'
import { validNames } from '../host/vision-storage.ts'

test('training validates each parameter before launching a Python process', () => {
  assert.deepEqual(checkTraining(initialTraining), initialTraining)
  for (const patch of [
    { epochs: 0 },
    { size: 650 },
    { batch: 129 },
    { lr: NaN },
    { freeze: -1 },
    { device: 'other' },
  ]) {
    assert.throws(() => checkTraining({ ...initialTraining, ...patch } as typeof initialTraining))
  }
})

test('sample count never adds detections from different frames', () => {
  // Boundary values for the inclusive confidence filter.
  const frames: VisionFrame[] = [
    {
      ms: 3360,
      boxes: [
        [2, 0.8, 0, 0, 1, 1],
        [2, 0.5, 1, 1, 2, 2],
      ],
    },
    {
      ms: 3440,
      boxes: [
        [2, 0.891, 0, 0, 1, 1],
        [2, 0.686, 1, 1, 2, 2],
      ],
    },
  ]
  const filter = { label: 2, minimum: 2, threshold: 50 }
  assert.equal(frameStats(frames, filter).points.length, 2)
  assert.deepEqual(frameStats(frames, { ...filter, threshold: 60 }), {
    peak: 2,
    points: [{ ms: 3440, count: 2 }],
  })
  assert.equal(frameStats(frames, { ...filter, label: 1 }).peak, 0)
  assert.equal(frameIndex(frames, 3439), 0)
  assert.equal(frameIndex(frames, 3440), 1)
  assert.equal(visionTime(3440), '00:03.440')
})

test('only simple distinct labels are eligible for summaries and the worker uses a dedicated home', () => {
  assert.ok(validNames(['车辆', 'traffic light']))
  for (const names of [['car', 'car'], ['car\nfoo'], [], ['/tmp/path']])
    assert.equal(validNames(names), false)
  const env = workerEnvironment('local-job')
  assert.equal(env.HOME, 'local-job')
  assert.equal(env.TMP, 'local-job')
  assert.ok(!Object.keys(env).some((k) => /TOKEN|SECRET|API_KEY|PYTHONPATH/i.test(k)))
})
