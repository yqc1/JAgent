import { useCallback, useEffect, useRef, useState } from 'react'
import type { Runtime } from '../../shared/contracts'
import type { Page } from '../controller'
import {
  emptyVision,
  frameStats,
  initialTraining,
  visionBusy,
  type VisionCommands,
  type VisionDevice,
  type VisionFilter,
  type VisionJob,
  type VisionMark,
  type VisionPick,
  type VisionResult,
  type VisionSummary,
} from '../../shared/vision'
import { errorText } from '../ui'

export type VisionPage = 'data' | 'training' | 'check' | 'access'
export type Playback = { report: string; ms?: number; filter?: VisionFilter }
type Selected = {
  report: string
  filter: VisionFilter
  summary: Omit<VisionSummary, 'model' | 'session'>
}
type Chat = { session: string; weight?: string; video?: string; playback?: Playback; quote?: Selected }
type Target = { id: string; session?: string; kind: VisionJob['kind'] }

export function useVisionDesk(
  runtime: Runtime,
  session: string,
  go: (page: Page) => void,
  toast: (text: string, error?: boolean) => void,
) {
  const [library, setLibrary] = useState(emptyVision)
  const [failure, setFailure] = useState('')
  const [tab, setTab] = useState<VisionPage>('training')
  const [dataset, setDataset] = useState('')
  const [weight, setWeight] = useState('')
  const [video, setVideo] = useState('')
  const [playback, setPlayback] = useState<Playback>()
  const [config, setConfig] = useState(initialTraining)
  const [device, setDevice] = useState<VisionDevice>('cpu')
  const [sampling, setSampling] = useState<'dense' | 'second'>('dense')
  const [local, setLocal] = useState<Chat>({ session })
  const chat = local.session === session ? local : ({ session } as Chat)
  const [pending, setPending] = useState(false)
  const [chatJob, setChatJob] = useState<Target>()
  const current = useRef(session)
  const outstanding = useRef<Target | undefined>(undefined)
  const seq = useRef(0)
  const mounted = useRef(true)
  const call = useCallback(
    <K extends keyof VisionCommands>(op: K, input: VisionCommands[K][0]) =>
      window.jagent.vision(runtime.namespace, op, input),
    [runtime.namespace],
  )
  useEffect(() => {
    current.current = session
    setLocal((previous) => (previous.session === session ? previous : { session }))
  }, [session])
  const patchChat = useCallback(
    (patch: Partial<Omit<Chat, 'session'>>) => {
      setLocal((old) => (old.session === session ? { ...old, ...patch } : old))
    },
    [session],
  )
  const refresh = useCallback(async () => {
    if (!runtime.personal || !window.jagent.vision) return
    const n = ++seq.current
    try {
      const data = await call('library', undefined)
      if (!mounted.current || seq.current !== n) return
      setLibrary(data)
      const job = data.job
      const dest = outstanding.current
      if (!dest || !job || job.id !== dest.id || visionBusy(job)) return
      outstanding.current = undefined
      if (job.error) setFailure(job.error)
      if (job.status === 'failed') {
        setFailure(job.error || '视觉任务未完成')
        toast(job.error || '视觉任务未完成', true)
        return
      }
      if (job.status === 'cancelled') {
        toast('已停止视觉任务')
        return
      }
      const id = job.result
      if (dest.kind === 'python') {
        setDevice('cpu')
        setConfig((c) => ({ ...c, device: 'cpu' }))
        toast('本地视觉环境已就绪')
        return
      }
      if (!id) return
      const inSession = dest.session && current.current === dest.session
      if (dest.kind === 'video') {
        setVideo(id)
        if (inSession)
          setLocal((c) =>
            c.session === dest.session ? { ...c, video: id, playback: undefined, quote: undefined } : c,
          )
      } else if (dest.kind === 'weight' || dest.kind === 'train') {
        setWeight(id)
        if (inSession)
          setLocal((c) => (c.session === dest.session ? { ...c, weight: id, quote: undefined } : c))
        toast(dest.kind === 'train' ? '训练完成，已选中最佳权重，可以上传视频验证' : '检测权重已就绪')
      } else if (dest.kind === 'detect') {
        setPlayback({ report: id })
        if (inSession)
          setLocal((c) =>
            c.session === dest.session
              ? { ...c, video: undefined, playback: { report: id }, quote: undefined }
              : c,
          )
        else toast('检测已完成，可在视觉工作台查看')
      } else {
        setDataset(id)
        toast('数据集校验完成')
      }
    } catch (e) {
      if (mounted.current && seq.current === n) setFailure(errorText(e))
    }
  }, [call, runtime.personal, toast])
  useEffect(() => {
    mounted.current = true
    void refresh()
    return () => {
      mounted.current = false
      seq.current++
    }
  }, [refresh])
  useEffect(() => {
    if (!visionBusy(library.job) && !outstanding.current) return
    const timer = setInterval(() => void refresh(), 800)
    return () => clearInterval(timer)
  }, [library.job, refresh, pending])
  const busy = pending || visionBusy(library.job)
  const run = async (fn: () => Promise<VisionJob | null>, inChat = false) => {
    if (busy) return
    setFailure('')
    setPending(true)
    try {
      const job = await fn()
      if (!job || !mounted.current) return
      const dest = { id: job.id, kind: job.kind, session: inChat ? session : undefined }
      outstanding.current = dest
      setChatJob(dest)
      setLibrary((old) => ({ ...old, job }))
      await refresh()
    } catch (e) {
      setFailure(errorText(e))
      toast(errorText(e), true)
    } finally {
      setPending(false)
    }
  }
  const open = (page: VisionPage = tab, view?: Playback) => {
    if (view) {
      const match = library.reports.find((r) => r.id === view.report)
      if (match) {
        setWeight(match.weight)
        setVideo(match.video)
      }
      setPlayback(view)
    }
    setTab(page)
    go('vision')
  }
  const mutate = async (fn: () => Promise<unknown>) => {
    try {
      setFailure('')
      await fn()
      await refresh()
    } catch (e) {
      setFailure(errorText(e))
      toast(errorText(e), true)
    }
  }
  const remove = (id: string) =>
    mutate(async () => {
      if (!(await call('delete', id))) return
      const gone = (report?: string) =>
        report === id || library.reports.some((r) => r.id === report && (r.video === id || r.weight === id))
      if (dataset === id) setDataset('')
      if (video === id) setVideo('')
      if (weight === id) setWeight('')
      if (gone(playback?.report)) setPlayback(undefined)
      setLocal((c) => ({
        ...c,
        weight: c.weight === id ? undefined : c.weight,
        video: c.video === id ? undefined : c.video,
        playback: gone(c.playback?.report) ? undefined : c.playback,
        quote: gone(c.quote?.report) ? undefined : c.quote,
      }))
    })
  const selectedWeight = library.weights.find((w) => w.id === weight) ?? library.weights[0]
  const selectedDataset = library.datasets.find((d) => d.id === dataset) ?? library.datasets[0]
  const selectedVideo = library.videos.find((v) => v.id === video) ?? library.videos[0]
  const linked = library.weights.find((w) => w.id === chat.weight)
  const selected = (result: VisionResult, filter: VisionFilter): Selected => {
    const { points, peak } = frameStats(result.frames, filter)
    return {
      report: result.id,
      filter,
      summary: {
        id: result.id,
        weight: library.weights.find((w) => w.id === result.weight)!.digest.slice(0, 12),
        label: filter.label === -1 ? '全部类别' : result.names[filter.label],
        classId: filter.label,
        threshold: filter.threshold,
        minimum: filter.minimum,
        durationMs: result.durationMs,
        sampled: result.frames.length,
        peak,
        matches: points.length,
        points: points.slice(0, 64),
      },
    }
  }
  return {
    chat,
    patchChat,
    open,
    call,
    library,
    failure,
    setFailure,
    busy,
    pending,
    tab,
    setTab,
    refresh,
    dataset: selectedDataset,
    setDataset,
    weight: selectedWeight,
    setWeight,
    video: selectedVideo,
    setVideo,
    linked,
    playback,
    setPlayback,
    config,
    setConfig,
    sampling,
    setSampling,
    device,
    setDevice,
    chatJob: chatJob?.session === session && chatJob.id === library.job?.id ? library.job : undefined,
    pick: (kind: VisionPick, inChat = false) => run(() => call('pick', kind), inChat),
    train: () =>
      selectedDataset &&
      selectedWeight &&
      run(() =>
        call('train', {
          dataset: selectedDataset.id,
          weight: selectedWeight.id,
          config,
        }),
      ),
    detect: (inChat = false) => {
      const model = inChat ? linked : selectedWeight
      const media = inChat ? chat.video : selectedVideo?.id
      if (!model || !media) {
        toast('请先选择权重和视频', true)
        return
      }
      void run(() => call('detect', { weight: model.id, video: media, device, sampling }), inChat)
    },
    cancel: () => mutate(() => call('cancel', library.job!.id)),
    mark: (input: VisionMark | { report: string; ms: number; issue: 'clear' }) =>
      mutate(() => call('mark', input)),
    remove,
    attach: (id?: string) => {
      patchChat({ weight: id, quote: undefined })
      if (id) setWeight(id)
      go('chat')
      toast(id ? '已接入当前会话，仅用于后续检测' : '已移除本次会话的视觉模型')
    },
    quote: (result: VisionResult, filter: VisionFilter, ms: number, bring: boolean) => {
      const quote = selected(result, filter)
      patchChat({
        quote,
        ...(bring
          ? { weight: result.weight, video: undefined, playback: { report: result.id, filter, ms } }
          : {}),
      })
      go('chat')
      toast('已附上检测摘要，发送前可以查看或移除')
    },
    async authorize(model: string) {
      if (!chat.quote) return undefined
      const { report, filter, summary } = chat.quote
      const grant = await call('prepare', { report, filter, session, model })
      for (const field of Object.keys(summary) as Array<keyof typeof summary>)
        if (JSON.stringify(grant.summary[field]) !== JSON.stringify(summary[field]))
          throw Error('检测结果已变化，请重新引用')
      if (current.current !== session || !mounted.current) throw Error('会话已经切换，请重新引用')
      return { namespace: runtime.namespace, ticket: grant.ticket }
    },
  }
}
