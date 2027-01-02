import { useEffect, useMemo, useRef, useState } from 'react'
import {
  frameIndex,
  frameStats,
  initialFilter,
  visibleBoxes,
  visionTime,
  type VisionFilter,
  type VisionResult,
  type VisionVideo,
  type VisionWeight,
} from '../../shared/vision'
import { useDesk } from '../controller'
import { Button, errorText, IB, Icon, Select, vars } from '../ui'
import type { Playback } from './desk'

export const version = (w: VisionWeight) => w.name + ' · ' + w.digest.slice(0, 8)
export const shortWeight = (w: VisionWeight) => w.name.replace(/\.pt$/i, '') + ' · ' + w.digest.slice(0, 6)

function useLocalMedia(video: VisionVideo) {
  const {
    vision: { call },
  } = useDesk()
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let disposed = false,
      src = ''
    setError('')
    setUrl('')
    void call('media', video.id)
      .then((bytes) => {
        if (disposed) return
        src = URL.createObjectURL(
          new Blob([bytes as Uint8Array<ArrayBuffer>], {
            type: video.extension === 'webm' ? 'video/webm' : 'video/mp4',
          }),
        )
        setUrl(src)
      })
      .catch((e) => {
        if (!disposed) setError(errorText(e))
      })
    return () => {
      disposed = true
      if (src) URL.revokeObjectURL(src)
    }
  }, [call, video.id, video.extension])
  return { url, error, setError }
}

export function Detection({
  view,
  historyClose,
  chat = false,
  locked = false,
}: {
  view: Playback
  historyClose?: () => void
  chat?: boolean
  locked?: boolean
}) {
  const {
    vision: { library, call },
  } = useDesk()
  const [result, setResult] = useState<VisionResult>()
  const [failure, setFailure] = useState('')
  const record = library.reports.find((r) => r.id === view.report)
  const weight = library.weights.find((w) => w.id === record?.weight)
  const video = library.videos.find((v) => v.id === record?.video)
  useEffect(() => {
    let gone = false
    setFailure('')
    void call('report', view.report)
      .then((data) => {
        if (!gone) setResult(data)
      })
      .catch((e) => {
        if (!gone) setFailure(errorText(e))
      })
    return () => {
      gone = true
    }
  }, [call, view.report])
  if (!record || !video || !weight || failure)
    return (
      <div className="vs-info" role="status">
        {failure || '本机检测记录已移除'}
      </div>
    )
  if (!result || result.id !== record.id)
    return (
      <div className="vs-info" role="status">
        读取本机检测记录…
      </div>
    )
  return <Player key={result.id} {...{ view, chat, video, weight, result, locked, historyClose }} />
}

function Player({
  view,
  historyClose,
  chat,
  result,
  weight,
  video,
  locked,
}: {
  view: Playback
  historyClose?: () => void
  chat: boolean
  result: VisionResult
  weight: VisionWeight
  video: VisionVideo
  locked: boolean
}) {
  const { vision, knowledge, toast } = useDesk()
  const player = useRef<HTMLVideoElement>(null)
  const { url, error, setError } = useLocalMedia(video)
  const [playing, setPlaying] = useState(false)
  const [raw, setRaw] = useState(false)
  const [ms, setMs] = useState(view.ms ?? 0)
  const [filter, setFilter] = useState<VisionFilter>(view.filter ?? initialFilter)
  const [page, setPage] = useState(0)
  const { frames, names } = result
  const index = frameIndex(frames, ms)
  const frame = frames[index]
  const boxes = visibleBoxes(frame, filter)
  const stats = useMemo(() => frameStats(frames, filter), [frames, filter])
  const pageSize = 6
  const pages = Math.ceil(stats.points.length / pageSize)
  const matches = stats.points.slice(page * pageSize, page * pageSize + pageSize)
  const atFrame = ms >= frame.ms && (result.stride === 1 || ms - frame.ms < 900 / result.fps)
  const mark = vision.library.marks.find((m) => m.report === result.id && m.ms === frame.ms)
  const versions = vision.library.reports.filter((r) => r.video === video.id)
  const color = (i: number) => 'var(--vs-box-' + (i % 4) + ')'
  const edit = (patch: Partial<VisionFilter>) => {
    setPage(0)
    setFilter((prev) => ({ ...prev, ...patch }))
  }
  const jump = (target: number) => {
    const node = player.current
    if (node) {
      node.pause()
      if (node.readyState > 0) node.currentTime = target / 1000 + 0.0005
    }
    setMs(target)
  }
  useEffect(() => {
    const target = view.ms ?? frameStats(frames, view.filter ?? initialFilter).points[0]?.ms ?? frames[0].ms
    jump(target)
  }, [frames, view.ms, view.filter?.label, view.filter?.threshold, view.filter?.minimum])
  useEffect(() => {
    const el = player.current
    if (!el || !playing) return
    let id = 0
    const step: VideoFrameRequestCallback = (_time, meta) => {
      setMs(Math.round(meta.mediaTime * 1000))
      if (!el.paused) id = el.requestVideoFrameCallback(step)
    }
    if (el.requestVideoFrameCallback) id = el.requestVideoFrameCallback(step)
    return () => {
      if (id) el.cancelVideoFrameCallback(id)
    }
  }, [playing])
  function compare(report: string) {
    if (chat) vision.patchChat({ playback: { report, ms: frame.ms, filter: { ...filter, label: -1 } } })
    else vision.open('check', { report, ms: frame.ms, filter: { ...filter, label: -1 } })
    if (filter.label !== -1) toast('已切换检测记录，请按新权重重新选择类别')
  }
  function flag(issue: 'missed' | 'extra') {
    jump(frame.ms)
    void vision.mark({ report: result.id, ms: frame.ms, issue: mark?.issue === issue ? 'clear' : issue })
  }
  return (
    <section className="vs-result" aria-label="YOLO 本机检测结果">
      <div className="vs-head vs-row">
        <span className="vs-symbol">
          <Icon name="focus" size={19} />
        </span>
        <b className="clip vs-name" title={version(weight)}>
          {shortWeight(weight)}
        </b>
        <small className="vs-local">
          <i />
          本机检测
        </small>
        <span className="grow" />
        {!historyClose && versions.length > 1 && (
          <Select
            label="同一视频的检测记录"
            className="vs-compare"
            value={result.id}
            caption="切换对比"
            change={compare}
            items={versions.map((r) => {
              const w = vision.library.weights.find((v) => v.id === r.weight)
              return [
                r.id,
                (w ? shortWeight(w) : '已删除') +
                  ' · ' +
                  r.samples +
                  ' 帧 · ' +
                  new Date(r.created).toLocaleTimeString(),
              ] as const
            })}
          />
        )}
        {chat && (
          <IB
            label="在视觉工作台打开"
            icon="expand"
            onClick={() => vision.open('check', { report: result.id, ms: frame.ms, filter })}
          />
        )}
        {chat && (
          <IB
            label="收起本机检测结果"
            icon="close"
            onClick={historyClose ?? (() => vision.patchChat({ playback: undefined }))}
          />
        )}
      </div>
      <div className="vs-media">
        <div className="vs-picture">
          <div
            className="vs-screen"
            style={{
              aspectRatio: result.width + '/' + result.height,
              width: 'min(100%, calc(min(480px, 55vh) * ' + result.width / result.height + '))',
            }}
          >
            <video
              src={url || undefined}
              ref={player}
              playsInline
              muted
              preload="metadata"
              aria-label={video.name}
              onLoadedMetadata={() => jump(ms)}
              onPlay={() => setPlaying(true)}
              onPause={() => setPlaying(false)}
              onTimeUpdate={(e) => {
                if (!('requestVideoFrameCallback' in HTMLVideoElement.prototype))
                  setMs(Math.round(e.currentTarget.currentTime * 1000))
              }}
              onError={() => {
                if (url) setError('无法播放，请转为 H.264 MP4 或 VP9 WebM 后重试')
              }}
              onEnded={() => jump(0)}
            />
            {error ? (
              <span role="alert">{error}</span>
            ) : !url ? (
              <span>正在读取本机视频…</span>
            ) : (
              !raw &&
              atFrame &&
              boxes.map(([k, score, x, y, x1, y1], i) => (
                <div
                  className={'vs-box' + (y < result.height * 0.1 ? ' below' : '')}
                  key={i}
                  style={vars({
                    '--box': color(i),
                    left: (x / result.width) * 100 + '%',
                    top: (y / result.height) * 100 + '%',
                    width: ((x1 - x) / result.width) * 100 + '%',
                    height: ((y1 - y) / result.height) * 100 + '%',
                  })}
                >
                  {i < 10 && (
                    <span style={x > result.width * 0.7 ? { right: 0, left: 'auto' } : {}}>
                      {names[k]} {(score * 100).toFixed(1)}%
                    </span>
                  )}
                </div>
              ))
            )}
            <span className="vs-stamp">
              {atFrame ? '采样 ' + (index + 1) + ' / ' + frames.length : '非采样画面'}
            </span>
          </div>
          <div className="vs-controls">
            <IB
              label={playing ? '暂停视频' : '播放视频'}
              icon={playing ? 'pause' : 'play'}
              disabled={!url || !!error}
              onClick={() =>
                playing
                  ? player.current?.pause()
                  : void player.current?.play().catch(() => setError('播放失败，请检查编码'))
              }
            />
            <time>{visionTime(ms)}</time>
            <div className="vs-seek">
              <div aria-hidden="true">
                {stats.points.slice(0, 300).map((point) => (
                  <i key={point.ms} style={{ left: (100 * point.ms) / result.durationMs + '%' }} />
                ))}
              </div>
              <input
                type="range"
                min="0"
                max={frames.length - 1}
                value={index}
                aria-label="按采样帧定位"
                onChange={(e) => jump(frames[e.target.valueAsNumber].ms)}
              />
            </div>
            <time>{visionTime(result.durationMs).slice(0, 5)}</time>
            <IB label="对照原画" icon="eye" aria-pressed={raw} onClick={() => setRaw((v) => !v)} />
          </div>
          <div className="vs-info-row">
            <small className="clip" title={video.name}>
              {video.name}
            </small>
            <small>
              {result.stride === 1 ? '逐帧' : '每 ' + result.stride + ' 帧采样'} · {result.samples} 帧
            </small>
          </div>
        </div>
        <div className="vs-stats">
          <div className="vs-row">
            <b>当前帧</b>
            <span className="grow" />
            <small>{atFrame ? boxes.length + ' 个框' : '未采样'}</small>
          </div>
          <div className="vs-list">
            {atFrame &&
              boxes.map(([k, p], i) => (
                <div key={i} className="vs-rank" style={vars({ '--box': color(i) })}>
                  <span className="clip" title={names[k]}>
                    {names[k]}
                  </span>
                  <div>
                    <i style={{ width: p * 100 + '%' }} />
                  </div>
                  <output>{(p * 100).toFixed(1)}%</output>
                </div>
              ))}
            {(!atFrame || !boxes.length) && (
              <small>{atFrame ? '未检出符合条件的目标' : '在时间轴上选择采样帧查看'}</small>
            )}
          </div>
          <div className="vs-filter">
            <Select
              label="检测类别"
              value={String(filter.label)}
              change={(id) => edit({ label: Number(id) })}
              items={[['-1', '全部类别'], ...names.map((name, i) => [String(i), name] as const)]}
            />
            <label>
              至少
              <input
                aria-label="同帧至少几个目标"
                type="number"
                min={1}
                max={100}
                value={filter.minimum}
                onChange={(e) =>
                  edit({ minimum: Math.min(100, Math.max(1, Math.floor(e.target.valueAsNumber) || 1)) })
                }
              />
              个
            </label>
          </div>
          <label className="vs-threshold">
            <span>
              置信度阈值 <output>{(filter.threshold / 100).toFixed(2)}</output>
            </span>
            <input
              aria-label="置信度阈值"
              type="range"
              min="10"
              max="99"
              value={filter.threshold}
              onChange={(e) => edit({ threshold: e.target.valueAsNumber })}
            />
          </label>
          <div className="vs-row">
            <b>匹配时刻</b>
            <span className="grow" />
            <small aria-live="polite">
              {stats.points.length} 帧 · 峰值 {stats.peak} 个
            </small>
          </div>
          <div className="vs-times">
            {matches.map((hit) => (
              <button
                type="button"
                key={hit.ms}
                aria-pressed={hit.ms === frame.ms && atFrame}
                onClick={() => jump(hit.ms)}
                title={'本帧 ' + hit.count + ' 个'}
              >
                {visionTime(hit.ms)}
              </button>
            ))}
            {!matches.length && <small>没有符合当前筛选的帧</small>}
          </div>
          {pages > 1 && (
            <div className="vs-row vs-pages">
              <IB
                icon="left"
                label="上一组时刻"
                disabled={page === 0}
                onClick={() => setPage((p) => p - 1)}
              />
              <small>
                {page + 1} / {pages}
              </small>
              <IB
                icon="right"
                label="下一组时刻"
                disabled={page === pages - 1}
                onClick={() => setPage((p) => p + 1)}
              />
            </div>
          )}
          <small>单帧计数，未跨帧去重。未检出不代表不存在。</small>
        </div>
      </div>
      <div className="vs-foot vs-row">
        <Button
          className="ghost small"
          icon="flag"
          aria-pressed={mark?.issue === 'missed'}
          disabled={!atFrame}
          onClick={() => flag('missed')}
        >
          标记漏检
        </Button>
        <Button
          className="ghost small"
          aria-pressed={mark?.issue === 'extra'}
          disabled={!atFrame}
          onClick={() => flag('extra')}
        >
          标记误检
        </Button>
        <span className="grow" />
        <Button
          icon="reply"
          className="tonal small"
          disabled={locked || !!knowledge.attachment}
          title={knowledge.attachment ? '请先移除知识库引用' : '将会附上筛选后的统计，发送之前可复查'}
          onClick={() => vision.quote(result, filter, frame.ms, !chat)}
        >
          {chat ? '引用检测结果' : '带回此结果并接入会话'}
        </Button>
      </div>
    </section>
  )
}
