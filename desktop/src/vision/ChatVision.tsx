import { useState } from 'react'
import { visionBusy, visionTime } from '../../shared/vision'
import { useDesk } from '../controller'
import { Button, Hit, IB, Icon, Modal } from '../ui'
import { Detection, shortWeight, version } from './Detection'
import { DetectionOptions, JobStatus, VisionSetup, WeightList } from './Controls'

export function VisionPicker({ disabled }: { disabled: boolean }) {
  const { vision: v } = useDesk()
  const [show, setShow] = useState(false)
  const close = () => setShow(false)
  return (
    <>
      <Hit
        icon="focus"
        size={16}
        className="vs-pill"
        aria-pressed={!!v.linked}
        title={v.linked ? version(v.linked) + ' · 仅当前会话' : '接入 YOLO 视觉模型'}
        aria-label="会话视觉模型"
        aria-haspopup="dialog"
        disabled={disabled}
        onClick={() => setShow(true)}
      >
        <span className="clip">{v.linked ? shortWeight(v.linked) : 'YOLO'}</span>
        <Icon name="down" size={12} />
      </Hit>
      {v.linked && (
        <IB
          label="添加检测视频"
          icon="play"
          disabled={disabled || v.busy}
          onClick={() => void v.pick('video', true)}
        />
      )}
      {show && (
        <Modal title="会话视觉模型" icon="focus" close={close} className="vs-dialog">
          <div className="vs-body box-scroll">
            <p>YOLO 在本机检测，对话模型负责回答问题。选择权重后，只对当前会话的后续检测生效。</p>
            <VisionSetup inChat />
            <WeightList inChat close={close} />
            <JobStatus job={v.library.job} />
            {v.failure && (
              <p role="alert" className="vs-error">
                {v.failure}
              </p>
            )}
            {v.linked && (
              <Button
                icon="fileUp"
                className="primary"
                disabled={v.busy}
                onClick={() => {
                  close()
                  void v.pick('video', true)
                }}
              >
                添加本机视频
              </Button>
            )}
          </div>
          <div className="dialog-foot vs-row">
            <Button
              icon="tune"
              className="ghost"
              onClick={() => {
                close()
                v.open('training')
              }}
            >
              打开视觉工作台
            </Button>
            <span className="grow" />
            {v.linked && (
              <Button
                className="ghost"
                onClick={() => {
                  v.attach()
                  close()
                }}
              >
                移除接入
              </Button>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}

export function LocalDetection({ locked }: { locked: boolean }) {
  const { vision: v } = useDesk()
  const media = v.library.videos.find((item) => item.id === v.chat.video)
  if (visionBusy(v.chatJob)) return <JobStatus job={v.chatJob} />
  return (
    <>
      {media && (
        <section className="vs-stage">
          <div className="vs-row">
            <span className="vs-symbol">
              <Icon name="play" size={20} />
            </span>
            <div className="vs-fill">
              <b className="clip">{media.name}</b>
              <small>
                {(media.bytes / 1048576).toFixed(1)} MiB · {v.linked ? version(v.linked) : '请选择检测权重'}
              </small>
            </div>
            <Button
              className="primary small"
              icon="focus"
              disabled={!v.linked || v.busy || locked}
              onClick={() => v.detect(true)}
            >
              本地检测
            </Button>
            <IB label="移除视频附件" icon="close" onClick={() => v.patchChat({ video: undefined })} />
          </div>
          <DetectionOptions />
          <small>仅用于本地检测。原视频不会随消息发送，检测后可引用结果。</small>
        </section>
      )}
      {v.chatJob?.status === 'failed' && v.failure && (
        <div role="alert" className="vs-error">
          {v.failure}
        </div>
      )}
      {v.chat.playback && <Detection view={v.chat.playback} chat locked={locked} />}
    </>
  )
}

export function VisionQuote({ model, locked }: { model: string; locked: boolean }) {
  const { vision: v } = useDesk()
  const [show, setShow] = useState(false)
  if (!v.chat.quote) return null
  const { summary: s } = v.chat.quote
  return (
    <div className="vs-quote">
      <Icon name="focus" />
      <div className="vs-fill">
        <b className="clip">
          本轮引用 · {s.label} · {s.matches} 帧 · {s.weight}
        </b>
        <small>仅向 {model} 发送以下摘要和问题，保留在会话历史中。</small>
      </div>
      <Button className="ghost small" onClick={() => setShow(true)}>
        查看摘要
      </Button>
      <IB
        label="移除检测引用"
        icon="close"
        disabled={locked}
        onClick={() => v.patchChat({ quote: undefined })}
      />
      {show && (
        <Modal icon="shield" title="本轮共享范围" close={() => setShow(false)} className="vs-dialog">
          <div className="vs-body box-scroll">
            <strong>主 Agent · {model}</strong>
            <p>当前问题和下列统计会进入对话模型。原视频、路径、图像、权重文件及其他会话内容不发送。</p>
            <div className="vs-info">
              权重指纹 {s.weight} · {s.label} · 置信度 ≥ {(s.threshold / 100).toFixed(2)} · 同帧至少{' '}
              {s.minimum} 个
            </div>
            <p>
              时长 {visionTime(s.durationMs)}，采样 {s.sampled} 帧。匹配 {s.matches} 帧，单帧最多 {s.peak}{' '}
              个。
            </p>
            {s.matches > 64 && <small>仅列出最早的 64 个匹配时刻，已保留总匹配帧数。</small>}
            <div className="vs-times">
              {s.points.map((p) => (
                <span key={p.ms}>
                  {visionTime(p.ms)} · {p.count} 个
                </span>
              ))}
            </div>
            <p>本轮关闭其他工具和员工派工。调整播放器筛选后，需要重新引用才会更新这份摘要。</p>
          </div>
        </Modal>
      )}
    </div>
  )
}

export function VisionHistory({ references, locked }: { references?: string[]; locked: boolean }) {
  const { vision: v } = useDesk()
  const [open, setOpen] = useState(false)
  const ref = references?.find((r) => /^vision:[a-f0-9]{32}:(-1|\d{1,3}):[1-9]\d:([1-9]\d?|100)$/.test(r))
  if (!ref) return null
  const [, key, k, t, n] = ref.split(':')
  const filter = { label: Number(k), threshold: Number(t), minimum: Number(n) }
  const record = v.library.reports.find((r) => r.id === key)
  const weight = v.library.weights.find((w) => w.id === record?.weight)
  return (
    <>
      <div className="vs-history">
        <Icon name="focus" size={15} />
        <span className="clip">
          YOLO · {weight ? shortWeight(weight) : '本机记录不可用'} · ≥ {t}% · 同帧至少 {n} 个
        </span>
        {record && (
          <Button className="ghost small" aria-expanded={open} onClick={() => setOpen(!open)}>
            {open ? '收起检测' : '查看检测'}
          </Button>
        )}
      </div>
      {open && record && (
        <Detection
          key={ref}
          view={{ report: key, filter }}
          chat
          locked={locked}
          historyClose={() => setOpen(false)}
        />
      )}
    </>
  )
}
