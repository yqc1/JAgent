import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { emptyVision, type VisionLibrary, type VisionResult, type VisionReport } from '../shared/vision.ts'
import { ensure, VisionError } from './vision-process.ts'

export function uid() {
  return randomUUID().replaceAll('-', '')
}
export const isId = (id: unknown): id is string => typeof id === 'string' && /^[0-9a-f]{32}$/.test(id)
export const MiB = 1024 * 1024

export async function fileInfo(path: string, limit: number) {
  const stat = await lstat(path)
  ensure(stat.isFile() && stat.size > 0 && stat.size <= limit, '文件为空、不是普通文件或超出大小限制')
  const hash = createHash('sha256')
  for await (const bytes of createReadStream(path)) hash.update(bytes)
  return { bytes: stat.size, digest: hash.digest('hex') }
}
export async function readBounded(file: string, limit: number) {
  const stat = await lstat(file)
  ensure(stat.isFile() && stat.size <= limit, '文件损坏或过大')
  return JSON.parse(await readFile(file, 'utf8'))
}
export function findItem<T extends { id: string }>(list: T[], id: string) {
  const item = isId(id) && list.find((entry) => entry.id === id)
  ensure(item, '资源已移除，请重新选择')
  return item
}
export function validNames(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.length <= 512 &&
    value.every((v) => typeof v === 'string' && /^[\p{L}\p{N} _-]{1,48}$/u.test(v)) &&
    value.length === new Set(value).size
  )
}
export function validatedResult(
  meta: VisionReport,
  payload: Pick<VisionResult, 'names' | 'frames'>,
): VisionResult {
  const { frames, names } = payload
  ensure(
    validNames(names) &&
      Array.isArray(frames) &&
      frames.length > 0 &&
      frames.length <= 1800 &&
      frames.length === meta.samples &&
      Number.isInteger(meta.durationMs) &&
      meta.durationMs > 0 &&
      meta.durationMs <= 3600_000 &&
      Number.isInteger(meta.width) &&
      Number.isInteger(meta.height) &&
      meta.width > 0 &&
      meta.height > 0 &&
      meta.width * meta.height <= 4096 * 2160 &&
      Number.isFinite(meta.fps) &&
      meta.fps >= 1 &&
      meta.fps <= 240 &&
      Number.isInteger(meta.stride) &&
      meta.stride >= 1,
    '无效的检测记录',
  )
  let last = -1
  for (const { ms, boxes } of frames) {
    ensure(
      Number.isInteger(ms) &&
        ms > last &&
        ms <= meta.durationMs &&
        Array.isArray(boxes) &&
        boxes.length <= 100,
      '视频采样时间或检测数量错误',
    )
    last = ms
    for (const box of boxes) {
      const [k, p, l, t, r, b] = box
      ensure(
        Array.isArray(box) &&
          box.length === 6 &&
          [k, l, t, r, b].every(Number.isInteger) &&
          k >= 0 &&
          k < names.length &&
          Number.isFinite(p) &&
          p >= 0.1 &&
          p <= 1 &&
          l >= 0 &&
          r >= l &&
          r <= meta.width &&
          t >= 0 &&
          b >= t &&
          b <= meta.height,
        '无效的检测框',
      )
    }
  }
  return { ...meta, frames, names }
}

type Stored = Omit<VisionLibrary, 'job'> & { interpreter?: string }
export class VisionStorage {
  readonly root: string
  private content?: Stored
  private reading?: Promise<Stored>
  private closed = false
  private changes = Promise.resolve()

  constructor(home: string, namespace: string) {
    this.root = join(resolve(home), 'vision', createHash('sha256').update(namespace).digest('hex'))
  }
  invalidate() {
    this.closed = true
  }
  check() {
    ensure(!this.closed, '此视觉工作区已关闭')
  }
  path(id: string) {
    ensure(isId(id), '无效的资源编号')
    return join(this.root, id)
  }
  temporary(id: string) {
    ensure(isId(id), '无效的任务编号')
    return join(this.root, 'job-' + id)
  }
  async discard(path: string) {
    ensure(
      dirname(resolve(path)) === this.root && /^(job-)?[0-9a-f]{32}$/.test(path.slice(this.root.length + 1)),
      '只允许清理工作台管理的资源',
    )
    const meta = await lstat(path).catch(() => undefined)
    if (!meta) return
    ensure(
      meta.isDirectory() &&
        !meta.isSymbolicLink() &&
        dirname(await realpath(path)) === (await realpath(this.root)),
      '工作台目录已改变，无法自动清理',
    )
    await rm(path, { recursive: true, force: true, maxRetries: 3 })
  }
  private async load(): Promise<Stored> {
    await mkdir(this.root, { recursive: true, mode: 0o700 })
    try {
      const stored = await readBounded(join(this.root, 'library.json'), 12 * MiB)
      ensure(
        stored &&
          typeof stored === 'object' &&
          ['datasets', 'weights', 'videos', 'trainings', 'reports', 'marks'].every((k) =>
            Array.isArray(stored[k]),
          ),
        '视觉索引格式无效',
      )
      return stored
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return emptyVision()
      throw new VisionError('无法读取本机视觉索引，已保留原始文件')
    }
  }
  async get() {
    this.check()
    if (!this.content) this.content = await (this.reading ??= this.load())
    this.check()
    return this.content
  }
  async change(edit: (draft: Stored) => void) {
    const action = this.changes.then(async () => {
      const draft = structuredClone(await this.get())
      edit(draft)
      const content = JSON.stringify(draft)
      ensure(Buffer.byteLength(content) <= 12 * MiB, '视觉索引已满，请移除不需要的记录')
      const temp = join(this.root, uid() + '.tmp')
      try {
        await writeFile(temp, content, { flag: 'wx', mode: 0o600 })
        this.check()
        await rename(temp, join(this.root, 'library.json'))
        this.content = draft
      } finally {
        await rm(temp, { force: true }).catch(() => {})
      }
    })
    this.changes = action.catch(() => {})
    return action
  }
  async report(id: string) {
    const meta = findItem((await this.get()).reports, id)
    const value = await readBounded(join(this.path(id), 'result.json'), 12 * MiB)
    return validatedResult(meta, value)
  }
}
