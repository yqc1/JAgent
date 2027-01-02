import { basename, extname, isAbsolute, join, resolve } from 'node:path'
import { copyFile, mkdir, readFile, realpath, rename } from 'node:fs/promises'
import { constants } from 'node:fs'
import {
  checkTraining,
  frameStats,
  visionBusy,
  type VisionCommands,
  type VisionJob,
  type VisionPick,
  type VisionSummary,
  type VisionLibrary,
  type VisionVideo,
  type VisionWeight,
  type VisionReport,
  type TrainScore,
} from '../shared/vision.ts'
import { ensure, runVisionWorker, VisionError } from './vision-process.ts'
import {
  fileInfo,
  findItem,
  isId,
  MiB,
  readBounded,
  uid,
  validatedResult,
  validNames,
  VisionStorage,
} from './vision-storage.ts'

type Input<K extends keyof VisionCommands> = VisionCommands[K][0]
export type VisionDialogs = {
  choose: (kind: VisionPick) => Promise<string | undefined>
  confirm: (title: string, detail: string, accept: string) => Promise<boolean>
}
type Task = {
  id: string
  root: string
  signal: AbortSignal
  run: (op: string, parameters?: Record<string, unknown>, python?: string) => Promise<unknown>
  publish: (id: string, source: string, name?: string) => Promise<void>
  commit: (edit: (library: VisionLibrary) => void) => Promise<void>
}
type Options = {
  home: string
  namespace: string
  script: string
  dialogs: VisionDialogs
}
const mediaLimit = 64 * MiB
const weightLimit = 512 * MiB

function title(path: string) {
  return basename(path)
    .replace(/[\p{C}]/gu, '')
    .slice(0, 96)
}
function errorMessage(e: unknown) {
  if (e instanceof VisionError) return e.message
  if ((e as NodeJS.ErrnoException)?.code === 'ENOSPC') return '磁盘可用空间不足'
  return '无法完成视觉操作，请检查文件、权限和本机环境'
}
function scores(values: TrainScore[], length: number) {
  ensure(
    Array.isArray(values) &&
      values.length === length &&
      values.every(
        (row) =>
          row &&
          ['map50', 'map', 'precision', 'recall', 'loss'].every((k) => {
            const v = row[k as keyof TrainScore]
            return v === null || Number.isFinite(v)
          }),
      ),
    '验证记录无效',
  )
  return values
}
/** Sole authority for files and processes. IDs are resolved inside one signed-in profile and workspace. */
export class VisionHost {
  private readonly store: VisionStorage
  private readonly options: Options
  private active?: AbortController
  private job?: VisionJob
  private finished?: Promise<void>
  private committing = false
  private choosing = false
  private readonly tickets = new Map<string, VisionSummary>()

  constructor(options: Options) {
    this.options = options
    this.store = new VisionStorage(options.home, options.namespace)
  }
  get busy() {
    return this.choosing || !!this.active || visionBusy(this.job)
  }
  async close() {
    this.store.invalidate()
    this.tickets.clear()
    this.active?.abort()
    await this.finished
  }
  async invoke<K extends keyof VisionCommands>(op: K, value: Input<K>): Promise<VisionCommands[K][1]> {
    try {
      this.store.check()
      const data = await this.handle(op, value)
      this.store.check()
      return data as VisionCommands[K][1]
    } catch (e) {
      throw new Error(errorMessage(e))
    }
  }
  private async handle(op: keyof VisionCommands, input: unknown) {
    const db = await this.store.get()
    switch (op) {
      case 'library': {
        const { interpreter: _private, ...library } = db
        return structuredClone({ ...library, job: this.job })
      }
      case 'report':
        return this.store.report(input as string)
      case 'media': {
        const video = findItem(db.videos, input as string)
        const path = this.videoPath(video)
        const info = await fileInfo(path, mediaLimit)
        ensure(info.digest === video.digest, '本机视频已经改变，请重新导入')
        return new Uint8Array(await readFile(path))
      }
      case 'prepare':
        return this.prepare(input as Input<'prepare'>)
      case 'mark': {
        const { report, ms, issue } = input as Input<'mark'>
        ensure(
          ['missed', 'extra', 'clear'].includes(issue) &&
            (await this.store.report(report)).frames.some((f) => f.ms === ms),
          '请选择有效的采样帧',
        )
        return this.store.change((draft) => {
          findItem(draft.reports, report)
          draft.marks = draft.marks.filter((m) => m.report !== report || m.ms !== ms)
          if (issue !== 'clear') draft.marks.unshift({ report, ms, issue })
        })
      }
      case 'cancel':
        ensure(
          this.active && !this.committing && this.job && this.job.id === input,
          '任务已结束或正在保存成果',
        )
        this.job.status = 'stopping'
        this.active.abort()
        return
      case 'train':
      case 'detect':
      case 'delete':
      case 'pick':
        ensure(!this.busy, '请先等待或停止当前视觉任务')
        this.choosing = true
        try {
          if (op === 'pick') return await this.pick(input as VisionPick)
          if (op === 'delete') return await this.remove(input as string)
          ensure(db.interpreter && db.engine, '请先配置 Python 视觉环境')
          if (op === 'train') return await this.train(input as Input<'train'>)
          return await this.detect(input as Input<'detect'>)
        } finally {
          this.choosing = false
        }
      default:
        throw new VisionError('不支持该视觉操作')
    }
  }
  private videoPath(video: VisionVideo) {
    ensure(['mp4', 'mov', 'webm'].includes(video.extension), '不支持的视频类型')
    return join(this.store.path(video.id), 'video.' + video.extension)
  }
  private weightPath(weight: VisionWeight) {
    return join(this.store.path(weight.id), 'model.pt')
  }
  private launch(kind: VisionJob['kind'], work: (task: Task) => Promise<string | undefined>) {
    this.store.check()
    const controller = new AbortController()
    this.active = controller
    const id = uid()
    const job: VisionJob = { kind, id, status: 'running', phase: 'prepare', done: 0, total: 0 }
    this.job = job
    const root = this.store.temporary(id)
    const destinations: string[] = []
    let saved = false
    const signal = controller.signal
    const check = () => {
      this.store.check()
      signal.throwIfAborted()
    }
    const task: Task = {
      id,
      root,
      signal,
      run: async (op, params = {}, initial) => {
        const db = await this.store.get()
        const python = initial ?? db.interpreter
        ensure(python && isAbsolute(python), '请先配置 Python 环境')
        if (!initial) {
          const info = await fileInfo(await realpath(python), 128 * MiB)
          ensure(info.digest === db.engine?.digest, 'Python 环境已改变，请重新选择并确认')
        }
        check()
        await runVisionWorker(python, this.options.script, root, { ...params, op }, signal, (progress) =>
          Object.assign(job, progress),
        )
        check()
        return readBounded(join(root, 'result.json'), 12 * MiB)
      },
      publish: async (key, source, name) => {
        check()
        const target = this.store.path(key)
        await mkdir(target, { mode: 0o700 })
        destinations.push(target)
        await rename(source, join(target, name ?? basename(source)))
      },
      commit: async (edit) => {
        check()
        this.committing = true
        await this.store.change(edit)
        saved = true
      },
    }
    const perform = async () => {
      let outcome: VisionJob['status'] = 'completed'
      try {
        await mkdir(root, { mode: 0o700 })
        check()
        job.result = await work(task)
      } catch (e) {
        outcome = signal.aborted ? 'cancelled' : 'failed'
        if (!signal.aborted) job.error = errorMessage(e)
      } finally {
        this.committing = true
        for (const path of saved ? [root] : [...destinations, root])
          await this.store.discard(path).catch(() => {
            job.error = '临时文件清理失败，请检查权限和可用空间'
          })
        job.status = outcome
        if (this.active === controller) this.active = undefined
        this.committing = false
      }
    }
    this.finished = perform()
    return { ...job }
  }
  private async pick(kind: VisionPick) {
    ensure(['python', 'weight', 'zip', 'directory', 'video'].includes(kind), '请选择有效的导入类型')
    const db = await this.store.get()
    if (kind !== 'python' && kind !== 'video') ensure(db.engine, '请先配置 Python 视觉环境')
    const selected = await this.options.dialogs.choose(kind)
    if (!selected) return null
    this.store.check()
    ensure(isAbsolute(selected), '请选择本机文件')
    const file = resolve(selected)
    const name = title(file)
    const ext = extname(file).toLowerCase()
    if (kind === 'python') {
      ensure(/^python(?:3(?:\.\d+)?)?(?:\.exe)?$/i.test(basename(file)), '请选择 Python 解释器本身')
      const interpreter = file
      const info = await fileInfo(await realpath(interpreter), 128 * MiB)
      if (
        !(await this.options.dialogs.confirm(
          '信任并检查这个 Python 环境？',
          [file, '将运行所选环境及其已安装的库。请仅选择你信任的本机环境。', 'SHA-256 ' + info.digest].join(
            '\n\n',
          ),
          '信任并检查',
        ))
      )
        return null
      this.store.check()
      ensure(
        (await fileInfo(await realpath(interpreter), 128 * MiB)).digest === info.digest,
        '解释器已改变，请重新选择',
      )
      return this.launch(kind, async (task) => {
        const result = (await task.run('probe', {}, interpreter)) as {
          python: string
          torch: string
          version: string
          cuda: boolean
        }
        ensure(
          [result.python, result.version, result.torch].every(
            (x) => typeof x === 'string' && x.length <= 64,
          ) && typeof result.cuda === 'boolean',
          '无法识别 Python 视觉环境',
        )
        await task.commit((draft) =>
          Object.assign(draft, {
            interpreter,
            engine: {
              python: result.python,
              version: result.version,
              torch: result.torch,
              cuda: result.cuda,
              digest: info.digest,
            },
          }),
        )
        return undefined
      })
    }
    if (kind === 'zip' || kind === 'directory') {
      if (kind === 'zip') ensure(ext === '.zip', '请选择 ZIP 文件')
      return this.launch(kind, async (task) => {
        const value = (await task.run('dataset', { source: file })) as Omit<
          VisionLibrary['datasets'][number],
          'name' | 'id' | 'created'
        >
        ensure(
          validNames(value.names) &&
            /^[a-f0-9]{64}$/.test(value.digest) &&
            [value.train, value.val, value.boxes, value.empty, value.missing].every(
              (n) => Number.isSafeInteger(n) && n >= 0,
            ) &&
            value.train &&
            value.val &&
            value.boxes,
          '数据集校验未通过',
        )
        await task.publish(task.id, join(task.root, 'data'))
        await task.commit((draft) =>
          draft.datasets.unshift({
            id: task.id,
            created: Date.now(),
            name,
            names: value.names,
            train: value.train,
            val: value.val,
            boxes: value.boxes,
            empty: value.empty,
            missing: value.missing,
            digest: value.digest,
          }),
        )
        return task.id
      })
    }
    if (kind === 'video') {
      ensure(['.mp4', '.mov', '.webm'].includes(ext), '视频需为 MP4、MOV 或 WebM')
      return this.launch(kind, async (task) => {
        const info = await fileInfo(file, mediaLimit)
        const existing = db.videos.find((v) => v.digest === info.digest)
        if (existing) return existing.id
        const dest = join(task.root, 'video' + ext)
        await copyFile(file, dest, constants.COPYFILE_EXCL)
        ensure((await fileInfo(dest, mediaLimit)).digest === info.digest, '视频已变化，请重新选择')
        await task.publish(task.id, dest)
        await task.commit((draft) =>
          draft.videos.unshift({
            ...info,
            id: task.id,
            created: Date.now(),
            name,
            extension: ext.slice(1) as VisionVideo['extension'],
          }),
        )
        return task.id
      })
    }
    ensure(ext === '.pt', '请选择受信任的 .pt 检测权重')
    const info = await fileInfo(file, weightLimit)
    if (
      !(await this.options.dialogs.confirm(
        '确认信任此 PyTorch 权重？',
        [
          file,
          '加载 .pt 可能执行代码，独立进程并非沙箱。请核对来源和指纹。确认后此工作区可在检测或训练时重新加载该副本。',
          'SHA-256 ' + info.digest,
        ].join('\n\n'),
        '信任并导入',
      ))
    )
      return null
    return this.launch('weight', async (task) => {
      const dest = join(task.root, 'model.pt')
      await copyFile(file, dest, constants.COPYFILE_EXCL)
      ensure((await fileInfo(dest, weightLimit)).digest === info.digest, '权重已变化，请重新选择')
      const result = (await task.run('weight', { weight: dest, digest: info.digest })) as { names: string[] }
      ensure(validNames(result.names), '权重缺少可用的检测类别')
      await task.publish(task.id, dest)
      await task.commit((draft) =>
        draft.weights.unshift({
          id: task.id,
          created: Date.now(),
          name,
          ...info,
          classes: result.names.length,
        }),
      )
      return task.id
    })
  }
  private async train(input: Input<'train'>) {
    const db = await this.store.get()
    const dataset = findItem(db.datasets, input.dataset)
    const base = findItem(db.weights, input.weight)
    let cfg
    try {
      cfg = checkTraining(input.config)
    } catch (e) {
      throw new VisionError(e instanceof Error ? e.message : '训练参数无效')
    }
    const config = cfg
    ensure(config.device === 'cpu' || db.engine?.cuda, '此环境不可用 CUDA，请选择 CPU')
    if (
      !(await this.options.dialogs.confirm(
        '开始本地训练？',
        [
          dataset.name +
            ' · ' +
            dataset.digest.slice(0, 12) +
            ' · 训练 ' +
            dataset.train +
            ' / 验证 ' +
            dataset.val,
          (dataset.missing ? dataset.missing + ' 张图片缺少标签，将视为背景。请确认没有遗漏。\n' : '') +
            base.name +
            ' · ' +
            base.digest.slice(0, 12),
          [
            config.device,
            config.epochs + ' 轮',
            '输入 ' + config.size,
            '批量 ' + config.batch,
            'AdamW ' + config.lr,
            '冻结 ' + config.freeze + ' 层',
          ].join(' · '),
          '将加载受信任的权重，并占用本机算力和磁盘。训练完成后保存独立版本，不会替换会话模型。',
        ].join('\n\n'),
        '开始训练',
      ))
    )
      return null
    return this.launch('train', async (task) => {
      const data = (await task.run('train', {
        config,
        weight: this.weightPath(base),
        digest: base.digest,
        data: join(this.store.path(dataset.id), 'data'),
        dataDigest: dataset.digest,
      })) as { metrics: TrainScore[] }
      const metrics = scores(data.metrics, config.epochs)
      const created = Date.now()
      const weights: VisionWeight[] = []
      for (const tag of ['best', 'last'] as const) {
        const source = join(task.root, tag + '.pt')
        const info = await fileInfo(source, weightLimit)
        const id = uid()
        await task.publish(id, source, 'model.pt')
        weights.push({
          id,
          created,
          ...info,
          training: task.id,
          tag,
          classes: dataset.names.length,
          name: dataset.name.slice(0, 48) + ' · ' + tag + '.pt',
        })
      }
      await task.commit((draft) => {
        draft.weights.unshift(...weights)
        draft.trainings.unshift({
          id: task.id,
          created,
          weight: base.id,
          dataset: dataset.id,
          config,
          metrics,
        })
      })
      return weights[0].id
    })
  }
  private async detect(input: Input<'detect'>) {
    const db = await this.store.get()
    const video = findItem(db.videos, input.video)
    const weight = findItem(db.weights, input.weight)
    const { sampling, device } = input
    ensure(device === 'cpu' || (device === 'cuda:0' && db.engine?.cuda), '设备不可用，请选择 CPU')
    ensure(sampling === 'dense' || sampling === 'second', '请选择采样方式')
    return this.launch('detect', async (task) => {
      const media = this.videoPath(video)
      ensure((await fileInfo(media, mediaLimit)).digest === video.digest, '视频已修改，请重新导入')
      const result = (await task.run('detect', {
        media,
        sampling,
        device,
        weight: this.weightPath(weight),
        digest: weight.digest,
      })) as import('../shared/vision.ts').VisionResult
      const meta: VisionReport = {
        id: task.id,
        created: Date.now(),
        video: video.id,
        weight: weight.id,
        width: result.width,
        height: result.height,
        fps: result.fps,
        durationMs: result.durationMs,
        stride: result.stride,
        samples: result.frames.length,
        device,
      }
      validatedResult(meta, result)
      await task.publish(task.id, join(task.root, 'result.json'))
      await task.commit((draft) => draft.reports.unshift(meta))
      return task.id
    })
  }

  private async prepare(input: Input<'prepare'>) {
    const { report, session, model, filter } = input
    const key = /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,127}$/
    ensure(
      typeof session === 'string' && key.test(session) && typeof model === 'string' && key.test(model),
      '请先选择会话和对话模型',
    )
    const { threshold, minimum, label } = filter
    const result = await this.store.report(report)
    ensure(
      Number.isInteger(threshold) &&
        threshold >= 10 &&
        threshold <= 99 &&
        Number.isInteger(minimum) &&
        minimum > 0 &&
        minimum <= 100 &&
        Number.isInteger(label) &&
        label >= -1 &&
        label < result.names.length,
      '无效的检测条件',
    )
    const db = await this.store.get()
    findItem(db.reports, report)
    const weight = findItem(db.weights, result.weight)
    const { peak, points } = frameStats(result.frames, filter)
    const summary: VisionSummary = {
      id: report,
      model,
      session,
      weight: weight.digest.slice(0, 12),
      label: label === -1 ? '全部类别' : result.names[label],
      classId: label,
      threshold,
      minimum,
      durationMs: result.durationMs,
      sampled: result.frames.length,
      peak,
      matches: points.length,
      points: points.slice(0, 64),
    }
    const ticket = uid()
    for (const [id, value] of this.tickets) if (value.session === session) this.tickets.delete(id)
    if (this.tickets.size >= 64) this.tickets.clear()
    this.tickets.set(ticket, summary)
    return { ticket, summary: structuredClone(summary) }
  }

  /** A renderer cannot supply raw detections, a filename or an alternative model to /runs. */
  claim(namespace: string, ticket: string, session: string, model?: string) {
    this.store.check()
    const summary = this.tickets.get(ticket)
    ensure(
      namespace === this.options.namespace &&
        isId(ticket) &&
        summary &&
        summary.session === session &&
        summary.model === model,
      '检测引用已变化，请重新选择结果',
    )
    this.tickets.delete(ticket)
    return summary
  }

  private async remove(id: string) {
    const db = await this.store.get()
    const entry = findItem([...db.datasets, ...db.weights, ...db.videos, ...db.reports], id)
    const reports = db.reports.filter((r) => r.id === id || r.video === id || r.weight === id)
    const ids = new Set([id, ...reports.map((r) => r.id)])
    if (
      !(await this.options.dialogs.confirm(
        '删除工作台中的本机副本？',
        [
          ('name' in entry ? entry.name : '本次检测') + ' · ' + id.slice(0, 8),
          '同时删除相关检测记录 ' +
            reports.length +
            ' 条和对应的复核标记。原始文件、已发送的摘要与聊天记录保留。',
        ].join('\n\n'),
        '确认删除',
      ))
    )
      return false
    this.store.check()
    await this.store.change((draft) => {
      draft.weights = draft.weights.filter((w) => w.id !== id)
      draft.datasets = draft.datasets.filter((d) => d.id !== id)
      draft.videos = draft.videos.filter((v) => v.id !== id)
      draft.reports = draft.reports.filter((r) => !ids.has(r.id))
      draft.marks = draft.marks.filter((m) => !ids.has(m.report))
      draft.trainings = draft.trainings.filter((t) => draft.weights.some((w) => w.training === t.id))
    })
    for (const [ticket, summary] of this.tickets) if (ids.has(summary.id)) this.tickets.delete(ticket)
    for (const key of ids) await this.store.discard(this.store.path(key))
    return true
  }
}
