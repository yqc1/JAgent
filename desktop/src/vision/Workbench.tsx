import { useState } from 'react'
import { useDesk } from '../controller'
import { Button, IB, Icon, Options, Select } from '../ui'
import { checkTraining, visionTime, type TrainingConfig } from '../../shared/vision'
import { Detection, version, shortWeight } from './Detection'
import { DetectionOptions, JobStatus, Metrics, VisionSetup, WeightList } from './Controls'
import type { VisionPage } from './desk'

const pages: [VisionPage, string, string][] = [
  ['data', '数据集', 'folder'],
  ['training', '训练与权重', 'tune'],
  ['check', '视频验证', 'play'],
  ['access', '接入 JAgent', 'link'],
]
function stamp(created: number) {
  return new Date(created).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export function VisionWorkbench() {
  const { vision: v, go } = useDesk()
  return (
    <div className="vs-root">
      <div className="vs-body box-scroll" key={v.tab}>
        <div className="vs-content">
          <div className="vs-top vs-row">
            <div className="vs-brand">
              <Icon name="focus" size={30} stroke={1.4} />
              <i />
            </div>
            <div className="vs-fill">
              <h1>视觉工作台</h1>
              <small>YOLO 目标检测 · 仅在本机运行</small>
            </div>
            <Button icon="msg" className="ghost" onClick={() => go('chat')}>
              返回会话
            </Button>
            {v.tab !== 'access' && (
              <Button icon="link" className="primary" disabled={!v.weight} onClick={() => v.setTab('access')}>
                接入当前会话
              </Button>
            )}
          </div>
          <Options label="视觉工作台分区" className="vs-tabs" items={pages} value={v.tab} change={v.setTab} />
          <JobStatus job={v.library.job} />
          {v.failure && (
            <div role="alert" className="vs-row vs-error">
              <Icon name="triangle" />
              <span className="vs-fill">{v.failure}</span>
              <Button
                className="small ghost"
                onClick={() => {
                  v.setFailure('')
                  void v.refresh()
                }}
              >
                重新读取
              </Button>
            </div>
          )}
          {!v.library.engine && <VisionSetup />}
          {v.tab === 'data' ? (
            <Datasets />
          ) : v.tab === 'training' ? (
            <Training />
          ) : v.tab === 'check' ? (
            <Validation />
          ) : (
            <Access />
          )}
        </div>
      </div>
    </div>
  )
}

function Datasets() {
  const { vision: v } = useDesk()
  const { datasets, marks, videos, reports } = v.library
  return (
    <div className="vs-grid">
      <div className="vs-stack">
        <section className="vs-card">
          <h2>导入检测数据集</h2>
          <p>选择 YOLO 检测目录或 ZIP。校验后保存独立版本，原文件保持不变。</p>
          <div className="vs-drop">
            <Icon name="upload" size={27} />
            <strong>带上 data.yaml、图片和边界框标注</strong>
            <small>JPG、PNG 及 TXT · 展开后最多 2 GiB</small>
            <div className="vs-row">
              <Button
                className="primary"
                disabled={v.busy || !v.library.engine}
                onClick={() => void v.pick('directory')}
              >
                选择目录
              </Button>
              <Button
                className="ghost"
                disabled={v.busy || !v.library.engine}
                onClick={() => void v.pick('zip')}
              >
                选择 ZIP
              </Button>
            </div>
          </div>
          <details>
            <summary>目录结构和检查规则</summary>
            <pre>{'data.yaml\nimages/train/   images/val/\nlabels/train/   labels/val/'}</pre>
            <p>
              在 data.yaml 中声明相对路径 train、val 和类别 names。也支持 train/images 和 valid/images
              布局。每行标注按类别编号、中心点和宽高排列，坐标归一化。缺少标注文件的图片按背景处理，请在训练前核实。
            </p>
          </details>
        </section>
        {datasets.length > 0 && (
          <section className="vs-card">
            <div className="vs-row">
              <h2>本机版本</h2>
              <span className="grow" />
              <Button icon="right" className="tonal small" onClick={() => v.setTab('training')}>
                配置训练
              </Button>
            </div>
            {datasets.map((d) => (
              <div className="vs-row" key={d.id}>
                <button
                  type="button"
                  className="vs-option"
                  onClick={() => v.setDataset(d.id)}
                  aria-pressed={d.id === v.dataset?.id}
                >
                  <Icon name={d.id === v.dataset?.id ? 'done' : 'folder'} />
                  <span className="vs-fill">
                    <b className="clip">
                      {d.name} · {d.digest.slice(0, 8)}
                    </b>
                    <small>
                      训练 {d.train} 张 · 验证 {d.val} 张 · {d.names.length} 类 · {d.boxes} 个框
                    </small>
                    <small>
                      背景 {d.empty} 张，其中 {d.missing} 张无标注文件
                    </small>
                  </span>
                </button>
                <IB
                  icon="remove"
                  label={'删除数据集 ' + d.name}
                  disabled={v.busy}
                  onClick={() => void v.remove(d.id)}
                />
              </div>
            ))}
            {v.dataset && (
              <details>
                <summary>类别清单 · {v.dataset.names.length}</summary>
                <p>{v.dataset.names.join(' · ')}</p>
              </details>
            )}
          </section>
        )}
      </div>
      <section className="vs-card">
        <div className="vs-row">
          <h2>待复核帧</h2>
          <small>{marks.length} 条</small>
        </div>
        <p>查看被标记的时刻。复核标记不自动加入训练集。</p>
        {!marks.length && (
          <div className="vs-blank">
            <Icon name="flag" size={24} />
            <b>还没有标记的画面</b>
            <Button className="ghost small" onClick={() => v.setTab('check')}>
              去验证视频
            </Button>
          </div>
        )}
        {marks.map((m) => {
          const record = reports.find((r) => r.id === m.report)
          const file = videos.find((f) => f.id === record?.video)
          return (
            <div className="vs-row" key={m.report + m.ms}>
              <button
                type="button"
                className="vs-option"
                onClick={() => v.open('check', { report: m.report, ms: m.ms })}
              >
                <Icon name="flag" />
                <span className="vs-fill">
                  <b>
                    {visionTime(m.ms)} · {m.issue === 'missed' ? '漏检' : '误检'}
                  </b>
                  <small className="clip">{file?.name}</small>
                </span>
                <Icon name="right" />
              </button>
              <IB
                label={'取消标记 ' + visionTime(m.ms)}
                icon="close"
                onClick={() => void v.mark({ ...m, issue: 'clear' })}
              />
            </div>
          )
        })}
      </section>
    </div>
  )
}

function Training() {
  const { vision: v } = useDesk()
  const { library, config, setConfig } = v
  const [selected, setSelected] = useState('')
  const training = library.trainings.find((r) => r.id === selected) ?? library.trainings[0]
  const number = (
    key: Exclude<keyof TrainingConfig, 'device'>,
    label: string,
    min: number,
    max: number,
    step: number | 'any' = 1,
  ) => (
    <label>
      {label}
      <input
        aria-label={label}
        type="number"
        required
        min={min}
        max={max}
        step={step}
        value={Number.isNaN(config[key]) ? '' : config[key]}
        onChange={(e) => setConfig({ ...config, [key]: e.target.valueAsNumber })}
      />
    </label>
  )
  return (
    <div className="vs-grid">
      <div className="vs-stack">
        <section className="vs-card">
          <h2>微调目标检测模型</h2>
          <p>从已有权重开始训练。训练完成后可分别验证最佳权重和最近权重。</p>
          <div className="vs-pair">
            <label>数据集版本</label>
            {v.dataset ? (
              <Select
                label="训练数据集"
                items={library.datasets.map((d) => [d.id, d.name + ' · ' + d.digest.slice(0, 8)])}
                value={v.dataset.id}
                change={v.setDataset}
              />
            ) : (
              <Button icon="folderPlus" className="small tonal" onClick={() => v.setTab('data')}>
                导入数据集
              </Button>
            )}
          </div>
          {v.dataset && (
            <small>
              训练 {v.dataset.train} 张 · 验证 {v.dataset.val} 张 · {v.dataset.boxes} 个标注框
            </small>
          )}
          <div className="vs-pair">
            <label>基础权重</label>
            <WeightChoice />
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              try {
                checkTraining(config)
                setSelected('')
                void v.train()
              } catch (e) {
                v.setFailure((e as Error).message)
              }
            }}
          >
            <div className="vs-params">
              {number('epochs', '训练轮数', 1, 1000)}
              {number('size', '输入尺寸', 128, 1536, 32)}
              {number('batch', '批量大小', 1, 128)}
              <div>
                训练设备
                <Select
                  label="训练设备"
                  value={config.device}
                  change={(device) => setConfig({ ...config, device })}
                  items={[
                    ['cpu', 'CPU'],
                    ['cuda:0', library.engine?.cuda ? 'CUDA 0' : 'CUDA 不可用', !library.engine?.cuda],
                  ]}
                />
              </div>
            </div>
            <details>
              <summary>高级参数 · AdamW</summary>
              <div className="vs-params">
                {number('lr', '初始学习率', 0.000001, 1, 'any')}
                {number('freeze', '冻结前 N 层', 0, 100)}
              </div>
              <small>冻结层保留原参数。0 表示不额外冻结，不能冻结全部层。</small>
            </details>
            <Button
              type="submit"
              className="primary vs-wide"
              icon="play"
              disabled={!library.engine || !v.dataset || !v.weight || v.busy}
            >
              核对训练计划
            </Button>
          </form>
        </section>
        {training && (
          <section className="vs-card">
            <div className="vs-row">
              <h2>训练记录</h2>
              <span className="grow" />
              {library.trainings.length > 1 && (
                <Select
                  label="训练记录"
                  items={library.trainings.map((t) => [t.id, stamp(t.created) + ' · ' + t.id.slice(0, 6)])}
                  value={training.id}
                  change={setSelected}
                />
              )}
            </div>
            <p>
              {stamp(training.created)} · {training.config.epochs} 轮 · 输入 {training.config.size} · 批量{' '}
              {training.config.batch} · {training.config.device}
            </p>
            <small>最后一轮验证指标</small>
            <Metrics value={training.metrics.at(-1)!} />
            <details>
              <summary>逐轮指标和训练来源</summary>
              <p>
                训练集 {library.datasets.find((d) => d.id === training.dataset)?.name ?? '已移除'} · 权重{' '}
                {library.weights.find((w) => w.id === training.weight)?.name ?? '已移除'}
              </p>
              <small>
                AdamW · 学习率 {training.config.lr} · 冻结 {training.config.freeze} 层
              </small>
              <div className="vs-results box-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>轮次</th>
                      <th>mAP50</th>
                      <th>mAP50–95</th>
                      <th>框损失</th>
                    </tr>
                  </thead>
                  <tbody>
                    {training.metrics.map((m, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td>{m.map50?.toFixed(3) ?? '—'}</td>
                        <td>{m.map?.toFixed(3) ?? '—'}</td>
                        <td>{m.loss?.toFixed(3) ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
            <div className="vs-row">
              {library.weights
                .filter((w) => w.training === training.id)
                .map((w) => (
                  <Button
                    key={w.id}
                    className="small tonal"
                    icon="play"
                    onClick={() => {
                      v.setWeight(w.id)
                      v.setTab('check')
                    }}
                  >
                    验证 {w.tag}.pt
                  </Button>
                ))}
            </div>
          </section>
        )}
      </div>
      <div className="vs-stack">
        {library.engine && <VisionSetup />}
        <section className="vs-card">
          <WeightList />
          <Button
            className="tonal vs-wide"
            icon="play"
            disabled={!v.weight}
            onClick={() => v.setTab('check')}
          >
            用此权重验证视频
          </Button>
        </section>
        <div className="vs-info">
          训练会创建新版本。验证视频时调整置信度，只影响结果筛选，模型参数保持不变。
        </div>
      </div>
    </div>
  )
}

function WeightChoice() {
  const { vision: v } = useDesk()
  return v.weight ? (
    <Select
      label="检测权重"
      value={v.weight.id}
      change={v.setWeight}
      items={v.library.weights.map((w) => [w.id, version(w)])}
    />
  ) : (
    <Button
      className="small ghost"
      icon="fileUp"
      disabled={!v.library.engine || v.busy}
      onClick={() => void v.pick('weight')}
    >
      选择权重
    </Button>
  )
}

function Validation() {
  const { vision: v } = useDesk()
  const view = v.playback ?? (v.library.reports[0] && { report: v.library.reports[0].id })
  return (
    <div className="vs-stack">
      <section className="vs-card">
        <div className="vs-row">
          <h2>本机视频</h2>
          <span className="grow" />
          <WeightChoice />
          <Button
            className="tonal small"
            icon="fileUp"
            disabled={v.busy}
            onClick={() => void v.pick('video')}
          >
            上传视频
          </Button>
        </div>
        {v.video ? (
          <div className="vs-row">
            <Select
              label="验证视频"
              className="vs-fill"
              items={v.library.videos.map((m) => [m.id, m.name + ' · ' + m.digest.slice(0, 6)])}
              value={v.video.id}
              change={v.setVideo}
            />
            <IB
              label="删除本机视频"
              icon="remove"
              disabled={v.busy}
              onClick={() => void v.remove(v.video!.id)}
            />
            <Button
              className="primary"
              icon="focus"
              disabled={v.busy || !v.weight || !v.library.engine}
              onClick={() => v.detect()}
            >
              本地检测
            </Button>
          </div>
        ) : (
          <div className="vs-drop">
            <Icon name="play" size={26} />
            <b>添加一段视频，检查权重效果</b>
            <small>MP4、MOV 或 WebM · 最多 64 MiB、1 小时、4K</small>
            <Button
              className="primary small"
              icon="folder"
              disabled={v.busy}
              onClick={() => void v.pick('video')}
            >
              选择本机视频
            </Button>
          </div>
        )}
        <DetectionOptions />
        <small>在此工作区保存本机副本。可对同一视频重复检测，再在结果卡中切换记录对比。</small>
      </section>
      {view && <Detection view={view} />}
      {v.library.reports.length > 0 && (
        <section className="vs-card">
          <h2>检测记录</h2>
          {v.library.reports.map((r) => {
            const model = v.library.weights.find((w) => w.id === r.weight)
            return (
              <div className="vs-row" key={r.id}>
                <button
                  className="vs-option"
                  type="button"
                  aria-pressed={view?.report === r.id}
                  onClick={() => v.open('check', { report: r.id })}
                >
                  <Icon name="play" />
                  <span className="vs-fill">
                    <b className="clip">{v.library.videos.find((x) => x.id === r.video)?.name}</b>
                    <small>
                      {model && shortWeight(model)} · {r.samples} 帧 · {stamp(r.created)}
                    </small>
                  </span>
                  <Icon name="right" />
                </button>
                <IB
                  label={'删除检测记录 ' + stamp(r.created)}
                  icon="remove"
                  disabled={v.busy}
                  onClick={() => void v.remove(r.id)}
                />
              </div>
            )
          })}
        </section>
      )}
    </div>
  )
}

function Access() {
  const { vision: v, session, sessionTitle } = useDesk()
  return (
    <div className="vs-grid">
      <section className="vs-card">
        <h2>接入主 Agent</h2>
        <p>当前会话 · {session ? sessionTitle(session) : '新会话'}</p>
        <div className="vs-pair">
          <label>后续检测</label>
          <WeightChoice />
        </div>
        <p>{v.linked ? '当前已接入 ' + version(v.linked) : '本次会话还没有接入视觉模型。'}</p>
        <Button icon="link" className="primary" disabled={!v.weight} onClick={() => v.attach(v.weight!.id)}>
          仅接入模型并返回会话
        </Button>
        {v.linked && (
          <Button className="ghost" onClick={() => v.attach()}>
            移除接入
          </Button>
        )}
        <small>原有消息和历史检测保留。要同时带回一份结果，请从视频验证中选择。</small>
      </section>
      <section className="vs-card">
        <h2>当前会话的共享范围</h2>
        <p>视频和检测框保留在本机。引用结果后，发送时仅与本轮对话模型共享问题和筛选摘要。</p>
        <p>本轮由主 Agent 独立处理，无法调用文件、终端和员工。新会话和重启后需要重新接入。</p>
        <Button className="tonal" icon="play" onClick={() => v.setTab('check')}>
          查看并带回检测结果
        </Button>
      </section>
    </div>
  )
}
