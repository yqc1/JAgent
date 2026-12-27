import { Icon } from './ui'
import type { AutoStep, StepStatus } from './auto-team'

const statuses: Record<StepStatus, [string, string]> = {
  waiting: ['等待中', 'clock'],
  running: ['进行中', 'waveform'],
  done: ['已完成', 'check'],
  failed: ['未完成', 'triangle'],
  skipped: ['已跳过', 'minus'],
  stopped: ['已停止', 'stop'],
}

function StepLine({ step, tasks }: { step: AutoStep; tasks: AutoStep[] }) {
  const names = step.after.map((id) => tasks.find((s) => s.id === id)?.title ?? id.slice(1)).join('、')
  const [state, icon] = statuses[step.status]
  return (
    <>
      <span className="auto-dot">
        <Icon name={icon} size={14} />
      </span>
      <span className="auto-title">
        <span className="auto-number">{step.id.slice(1)}.</span> {step.title}
      </span>
      {!!step.after.length && (
        <small className="auto-after" title={names}>
          <Icon name="branch" size={12} />
          <span className="clip">
            {step.status === 'waiting' ? '等待' : '依据'} {names}
          </span>
        </small>
      )}
      <small>{step.status === 'waiting' && !step.after.length ? '就绪' : state}</small>
    </>
  )
}

export function AutoProgress({
  tasks,
  live = false,
  interrupted = false,
}: {
  tasks: AutoStep[]
  live?: boolean
  interrupted?: boolean
}) {
  if (!tasks.length) return null
  const done = tasks.filter((s) => s.status === 'done').length
  const incomplete = tasks.some((s) => ['failed', 'skipped', 'stopped'].includes(s.status))
  const label = interrupted
    ? '本轮未完成'
    : incomplete
      ? tasks.some((t) => t.status === 'stopped')
        ? '已停止'
        : '部分任务未完成'
      : done === tasks.length
        ? live
          ? '主 Agent 正在汇总'
          : '主 Agent 已汇总'
        : tasks.filter((t) => t.status === 'running').length > 1
          ? '并行处理中'
          : '正在处理'
  return (
    <details className="auto-progress" open={live}>
      <summary>
        <Icon name="flow" size={17} />
        <b>自动协作</b>
        <span aria-live="polite">{label}</span>
        <small>
          {done} / {tasks.length}
        </small>
        <Icon name="down" size={15} />
      </summary>
      <ol>
        {tasks.map((step) => (
          <li key={step.id} data-state={step.status}>
            {step.text ? (
              <details>
                <summary className="auto-line">
                  <StepLine step={step} tasks={tasks} />
                  <Icon name="down" size={13} />
                </summary>
                <pre className="wrap">{step.text}</pre>
              </details>
            ) : (
              <div className="auto-line">
                <StepLine step={step} tasks={tasks} />
              </div>
            )}
          </li>
        ))}
      </ol>
    </details>
  )
}
