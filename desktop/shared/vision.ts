/** Desktop-local handles. Only a frozen VisionSummary crosses the Java boundary. */
export type VisionDevice = 'cpu' | 'cuda:0'
export type VisionPick = 'python' | 'weight' | 'directory' | 'zip' | 'video'
export type VisionEngine = {
  python: string
  version: string
  torch: string
  cuda: boolean
  digest: string
}
export type TrainingConfig = {
  device: VisionDevice
  epochs: number
  size: number
  batch: number
  lr: number
  freeze: number
}
export type TrainScore = {
  map50: number | null
  map: number | null
  precision: number | null
  recall: number | null
  loss: number | null
}
interface Item {
  id: string
  name: string
  created: number
  digest: string
}
export interface VisionDataset extends Item {
  names: string[]
  train: number
  val: number
  boxes: number
  empty: number
  missing: number
}
export interface VisionWeight extends Item {
  bytes: number
  classes: number
  training?: string
  tag?: 'best' | 'last'
}
export interface VisionVideo extends Item {
  bytes: number
  extension: 'mp4' | 'mov' | 'webm'
}
export type VisionTraining = {
  id: string
  created: number
  dataset: string
  weight: string
  config: TrainingConfig
  metrics: TrainScore[]
}
export type VisionBox = [
  label: number,
  score: number,
  left: number,
  top: number,
  right: number,
  bottom: number,
]
export type VisionFrame = { ms: number; boxes: VisionBox[] }
export type VisionReport = {
  id: string
  created: number
  video: string
  weight: string
  durationMs: number
  width: number
  height: number
  fps: number
  stride: number
  samples: number
  device: VisionDevice
}
export type VisionResult = VisionReport & { names: string[]; frames: VisionFrame[] }
export type VisionMark = { report: string; ms: number; issue: 'missed' | 'extra' }
export type VisionFilter = { label: number; threshold: number; minimum: number }
export type VisionSummary = {
  id: string
  session: string
  model: string
  weight: string
  label: string
  classId: number
  threshold: number
  minimum: number
  durationMs: number
  sampled: number
  peak: number
  matches: number
  points: { ms: number; count: number }[]
}
export type VisionProgress = {
  phase: 'prepare' | 'trainSet' | 'valSet' | 'detect' | 'train'
  done: number
  total: number
  metrics?: TrainScore
}
export type VisionJob = VisionProgress & {
  id: string
  kind: VisionPick | 'train' | 'detect'
  status: 'running' | 'stopping' | 'cancelled' | 'failed' | 'completed'
  error?: string
  result?: string
}
export type VisionLibrary = {
  engine?: VisionEngine
  weights: VisionWeight[]
  datasets: VisionDataset[]
  videos: VisionVideo[]
  trainings: VisionTraining[]
  reports: VisionReport[]
  marks: VisionMark[]
  job?: VisionJob
}
export type VisionCitation = { ticket: string; summary: VisionSummary }
export type VisionCommands = {
  library: [undefined, VisionLibrary]
  pick: [VisionPick, VisionJob | null]
  train: [{ dataset: string; weight: string; config: TrainingConfig }, VisionJob | null]
  detect: [{ weight: string; video: string; device: VisionDevice; sampling: 'dense' | 'second' }, VisionJob]
  cancel: [string, void]
  report: [string, VisionResult]
  media: [string, Uint8Array]
  mark: [VisionMark | { report: string; ms: number; issue: 'clear' }, void]
  delete: [string, boolean]
  prepare: [{ report: string; filter: VisionFilter; session: string; model: string }, VisionCitation]
}
export type VisionInvoke = <K extends keyof VisionCommands>(
  namespace: string,
  operation: K,
  input: VisionCommands[K][0],
) => Promise<VisionCommands[K][1]>

export function emptyVision(): VisionLibrary {
  return { weights: [], datasets: [], videos: [], trainings: [], reports: [], marks: [] }
}
export const initialTraining: TrainingConfig = {
  epochs: 30,
  size: 640,
  batch: 4,
  lr: 0.001,
  freeze: 0,
  device: 'cpu',
}
export const initialFilter: VisionFilter = { label: -1, threshold: 50, minimum: 1 }
export const visionBusy = (job?: VisionJob) => job?.status === 'running' || job?.status === 'stopping'
export function checkTraining(config: TrainingConfig) {
  const { device, epochs, size, batch, lr, freeze } = config
  if (device !== 'cpu' && device !== 'cuda:0') throw Error('设备无效')
  if (!Number.isInteger(epochs) || epochs < 1 || epochs > 1000) throw Error('训练轮数应为 1 到 1000')
  if (!Number.isInteger(size) || size < 128 || size > 1536 || size % 32)
    throw Error('尺寸应为 128 到 1536 间的 32 倍数')
  if (!Number.isInteger(batch) || batch < 1 || batch > 128) throw Error('批量大小应为 1 到 128')
  if (!Number.isFinite(lr) || lr < 0.000001 || lr > 1) throw Error('学习率应在 0.000001 到 1 之间')
  if (!Number.isInteger(freeze) || freeze < 0 || freeze > 100) throw Error('冻结层数应为 0 到 100')
  return { device, epochs, size, batch, lr, freeze }
}

export function visibleBoxes(frame: VisionFrame, { threshold, label }: VisionFilter) {
  return frame.boxes.filter(([k, score]) => (label === -1 || k === label) && score >= threshold / 100)
}

/** No interpolation or tracking. Never add counts across frames as if they were distinct objects. */
export function frameStats(frames: VisionFrame[], filter: VisionFilter) {
  let peak = 0
  const points = []
  for (const frame of frames) {
    const count = visibleBoxes(frame, filter).length
    peak = Math.max(count, peak)
    if (count >= filter.minimum) points.push({ ms: frame.ms, count })
  }
  return { peak, points }
}
export function visionTime(ms: number) {
  const sec = Math.floor(ms / 1000)
  return (
    String(Math.floor(sec / 60)).padStart(2, '0') +
    ':' +
    String(sec % 60).padStart(2, '0') +
    '.' +
    String(Math.round(ms % 1000)).padStart(3, '0')
  )
}

/** Use the nearest sampled frame for locating a click. Playback must not paint stale boxes between samples. */
export function frameIndex(frames: VisionFrame[], ms: number) {
  let lo = 0,
    hi = frames.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >>> 1
    if (frames[mid].ms <= ms) lo = mid
    else hi = mid - 1
  }
  return lo
}
