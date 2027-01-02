import { useDesk } from '../controller'
import { Button, IB, Icon, Select } from '../ui'
import { version } from './Detection'
import { visionBusy, type TrainScore, type VisionJob } from '../../shared/vision'

export function score(n?: number | null) {
  return n == null ? '—' : (n * 100).toFixed(1) + '%'
}
export function Metrics({ value }: { value: TrainScore }) {
  return (
    <div className="vs-scores">
      {Object.entries({
        'mAP50–95': score(value.map),
        mAP50: score(value.map50),
        精确率: score(value.precision),
        召回率: score(value.recall),
        框损失: value.loss?.toFixed(3) ?? '—',
      }).map(([key, v]) => (
        <div key={key}>
          <small>{key}</small>
          <strong>{v}</strong>
        </div>
      ))}
    </div>
  )
}

const phaseNames = {
  prepare: '准备本地环境',
  trainSet: '校验训练集',
  valSet: '校验验证集',
  train: '训练模型',
  detect: '分析视频',
}
const kinds = {
  python: '环境检查',
  weight: '权重导入',
  zip: '数据集导入',
  directory: '数据集导入',
  train: '训练',
  video: '视频导入',
  detect: '目标检测',
}

export function JobStatus({ job }: { job?: VisionJob }) {
  const { vision: v } = useDesk()
  if (!job || !visionBusy(job)) return null
  const stopping = job.status === 'stopping'
  return (
    <div className="vs-running">
      <div className="vs-row">
        <span className="vs-ring">
          <Icon name="focus" />
        </span>
        <b role="status">
          {stopping
            ? '正在安全停止'
            : job.phase === 'prepare'
              ? kinds[job.kind] + ' · 正在准备'
              : phaseNames[job.phase]}
        </b>
        <small>{job.total ? job.done + ' / ' + job.total + (job.phase === 'train' ? ' 轮' : '') : ''}</small>
        <span className="grow" />
        <Button className="small ghost" icon="stop" disabled={stopping} onClick={() => void v.cancel()}>
          停止任务
        </Button>
      </div>
      <progress aria-label="视觉任务进度" max={job.total || 1} value={job.total ? job.done : undefined} />
      {job.metrics && <Metrics value={job.metrics} />}
    </div>
  )
}

export function VisionSetup({ inChat = false }: { inChat?: boolean }) {
  const { vision: v } = useDesk()
  const env = v.library.engine
  return (
    <div className="vs-setup">
      <div className="vs-row">
        <span className="vs-symbol">
          <Icon name="terminal" size={20} />
        </span>
        <div className="vs-fill">
          <b>{env ? '本机视觉环境' : '连接本机 Python 环境'}</b>
          <small>
            {env
              ? 'Python ' +
                env.python +
                ' · Ultralytics ' +
                env.version +
                ' · ' +
                (env.cuda ? 'CUDA 可用' : 'CPU')
              : '准备好 PyTorch、Ultralytics 和 OpenCV 后，选择该环境的 Python 解释器。'}
          </small>
        </div>
        <Button
          className={env ? 'small ghost' : 'primary small'}
          onClick={() => void v.pick('python', inChat)}
          disabled={v.busy}
        >
          {env ? '更换环境' : '选择 Python'}
        </Button>
      </div>
      {!env && (
        <details>
          <summary>如何准备环境</summary>
          <p>使用自己信任的 Python 3.11 至 3.13 虚拟环境。确认第三方许可后在该环境安装依赖。</p>
          <code>python -m pip install ultralytics torch torchvision opencv-python pyyaml pillow</code>
          <p>Windows 选择虚拟环境中的 Scripts\\python.exe。JAgent 不会自动安装依赖或下载模型。</p>
        </details>
      )}
    </div>
  )
}

export function WeightList({ inChat = false, close }: { inChat?: boolean; close?: () => void }) {
  const { vision: v } = useDesk()
  const selected = inChat ? v.linked : v.weight
  return (
    <>
      <div className="vs-row">
        <b>本机权重</b>
        <span className="grow" />
        <Button
          className="small tonal"
          icon="fileUp"
          disabled={!v.library.engine || v.busy}
          onClick={() => void v.pick('weight', inChat)}
        >
          导入 .pt
        </Button>
      </div>
      {!v.library.weights.length ? (
        <div className="vs-blank">
          <Icon name="cube" size={23} />
          <b>选择已有的 YOLO 检测权重</b>
          <small>首次加载会核对指纹。仅导入你信任的 .pt，最大 512 MiB。</small>
        </div>
      ) : (
        <div className="vs-weights box-scroll">
          {v.library.weights.map((w) => (
            <div className="vs-row" key={w.id}>
              <button
                className="vs-option"
                type="button"
                aria-pressed={w.id === selected?.id}
                onClick={() => {
                  if (inChat) {
                    v.attach(w.id)
                    close?.()
                  } else v.setWeight(w.id)
                }}
              >
                <Icon name={w.id === selected?.id ? 'done' : 'cube'} size={18} />
                <span className="vs-fill">
                  <b className="clip" title={version(w)}>
                    {version(w)}
                  </b>
                  <small>
                    {w.classes} 类 · {(w.bytes / 1048576).toFixed(1)} MiB ·{' '}
                    {w.training ? '本机训练' : '本地导入'}
                  </small>
                </span>
                {w.id === v.linked?.id && <small>已接入</small>}
              </button>
              {!inChat && (
                <IB
                  label={'删除权重 ' + version(w)}
                  disabled={v.busy}
                  icon="remove"
                  onClick={() => void v.remove(w.id)}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </>
  )
}

export function DetectionOptions() {
  const { vision: v } = useDesk()
  return (
    <div className="vs-row vs-predict-options">
      <Select
        label="检测采样"
        value={v.sampling}
        change={v.setSampling}
        disabled={v.busy}
        items={[
          ['dense', '尽量逐帧'],
          ['second', '约每秒一帧'],
        ]}
      />
      {v.library.engine?.cuda && (
        <Select
          label="推理设备"
          value={v.device}
          change={v.setDevice}
          disabled={v.busy}
          items={[
            ['cpu', 'CPU'],
            ['cuda:0', 'CUDA 0'],
          ]}
        />
      )}
      <small>上限 1,800 帧 · 采集阈值 0.10</small>
    </div>
  )
}
