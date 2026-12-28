import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon } from './ui'
import { AgentArt, FlowLines } from './AgentArt'
import { localTool } from './local-capabilities'
import type { AutoStep, StepStatus } from './auto-team'
import './styles/crew.css'

export type WorkPanel = { target: HTMLDivElement | null; toggle: () => void }
type Actions = { stop: () => void; take?(): void; busy: boolean }

const statuses: Record<StepStatus, [string, string]> = {
  waiting: ['等待中', 'clock'],
  running: ['进行中', 'waveform'],
  done: ['已完成', 'check'],
  denied: ['操作被拒绝', 'shield'],
  failed: ['未完成', 'triangle'],
  skipped: ['已跳过', 'minus'],
  stopped: ['已停止', 'stop'],
}

function description(t: AutoStep) {
  if (t.status === 'running')
    return t.awaiting ? '等你批准' : (t.tool && localTool(t.tool)?.label) || '正在处理'
  if (t.status === 'waiting') return t.after.length ? '等待上游交付' : '准备中'
  return statuses[t.status][0]
}

function Orb({ index, step }: { index: number; step?: AutoStep }) {
  return (
    <span className="orb-shell">
      {!step && (
        <>
          <span className="ring" />
          <span className="dust" />
        </>
      )}
      <AgentArt index={index} />
      {step && (
        <span className="agent-flag" data-state={step.status}>
          <Icon name={step.awaiting && step.status === 'running' ? 'shield' : statuses[step.status][1]} />
        </span>
      )}
    </span>
  )
}

function Controls({ actions }: { actions?: Actions }) {
  if (!actions) return null
  return (
    <>
      {actions.take && (
        <button
          type="button"
          className="crew-take"
          title="停止后续执行，保留已交付的内容，重新编辑原问题"
          disabled={actions.busy}
          onClick={actions.take}
        >
          <Icon name="person" size={14} />
          接手
        </button>
      )}
      <button
        type="button"
        className="crew-stop"
        aria-label="停止协作"
        disabled={actions.busy}
        onClick={actions.stop}
      >
        停止
      </button>
    </>
  )
}

function report(tasks: AutoStep[], live: boolean, interrupted: boolean) {
  const done = tasks.filter((t) => t.status === 'done').length
  const active = tasks.filter((t) => t.status === 'running')
  const stopped = tasks.some((t) => t.status === 'stopped')
  const summary = stopped
    ? '已停止'
    : interrupted
      ? '本轮未完成'
      : done === tasks.length
        ? live
          ? '主 Agent 正在汇总'
          : '协作完成'
        : active.some((t) => t.awaiting)
          ? '等待批准'
          : active.length > 1
            ? '并行处理中'
            : active.length
              ? '正在协作'
              : tasks.some((t) => t.status === 'denied')
                ? '操作被拒绝'
                : live
                  ? '正在协作'
                  : done
                    ? '部分任务未完成'
                    : '未完成交付'
  return { done, summary }
}

export function AutoProgress({
  tasks,
  live = false,
  interrupted = false,
  panel,
  actions,
}: {
  tasks: AutoStep[]
  live?: boolean
  interrupted?: boolean
  panel?: WorkPanel
  actions?: Actions
}) {
  const [selected, pick] = useState<string>()
  const [showMore, expand] = useState(false)
  const [history, unfold] = useState(false)
  const panelHead = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const rail = panel?.target
  useEffect(() => {
    if (rail) panelHead.current?.focus({ preventScroll: true })
    else if (
      trigger.current?.isConnected &&
      document.activeElement === document.body &&
      trigger.current.matches('[data-return]')
    ) {
      trigger.current.removeAttribute('data-return')
      trigger.current.focus({ preventScroll: true })
    }
  }, [rail])
  if (!tasks.length) return null
  const { done, summary } = report(tasks, live, interrupted)
  const speaking = tasks.find((t) => t.status === 'running') ?? tasks[0]
  const current = tasks.find((s) => s.id === selected) ?? speaking
  const dependencies = (step: AutoStep) =>
    step.after.map((id) => tasks.find((t) => t.id === id)?.title).join('、')
  const choose = (t: AutoStep) => {
    pick(t.id)
    expand(true)
  }
  const header = (
    <>
      <Icon name="flow" size={16} />
      <b>{live ? '自动协作' : summary}</b>
      <span>{live ? summary : tasks.map((t) => t.title).join('、')}</span>
      <small>
        {done} / {tasks.length}
      </small>
    </>
  )
  const stacking = [...tasks] as (AutoStep | undefined)[]
  stacking.splice(Math.floor(tasks.length / 2), 0, undefined)
  const mainStatus = live
    ? done === tasks.length
      ? '正在汇总'
      : '统筹与汇总'
    : done === tasks.length && !interrupted
      ? '汇总完成'
      : summary
  const details = (
    <div className="crew-more">
      <div className="r gap8 crew-tabs" aria-label="查看员工分工">
        {tasks.map((t) => (
          <button
            type="button"
            key={t.id}
            className="clip"
            title={t.title}
            aria-pressed={t.id === current.id}
            onClick={() => choose(t)}
          >
            {t.title}
          </button>
        ))}
      </div>
      <div className="crew-detail">
        <b>
          {current.title} · {description(current)}
        </b>
        {current.assignment && <p className="wrap">{current.assignment}</p>}
        <p>
          {current.after.length
            ? (current.status === 'waiting' ? '等待 ' : '依赖 ') + dependencies(current) + ' 的交付'
            : '直接接收主 Agent 的任务'}
        </p>
        {current.tool && <p>最近工具 · {localTool(current.tool)?.label ?? current.tool}</p>}
        {current.status === 'denied' && <p>该操作没有获得批准。依赖这份交付的工作已跳过。</p>}
        {current.status === 'skipped' && <p>前置任务未完成，未执行这项工作。</p>}
        {current.text && (
          <div className="crew-result">
            <small>
              {current.status === 'done' ? '员工交付' : live ? '工作草稿 · 尚未完成' : '未完成的草稿'}
            </small>
            <pre className="wrap">{current.text}</pre>
          </div>
        )}
      </div>
    </div>
  )
  const toggle = () => {
    if (trigger.current) trigger.current.dataset.return = ''
    panel?.toggle()
  }
  const record = (
    <section className="mission" aria-label="协作进度">
      <div className="flight-head">
        <b role="status">
          <Icon name="flow" />
          {summary}
        </b>
        <div className="r gap10">
          <button
            type="button"
            className="crew-details"
            aria-expanded={showMore}
            onClick={() => expand(!showMore)}
          >
            {showMore ? '收起详情' : '分工详情'}
            <Icon name={showMore ? 'down' : 'right'} />
          </button>
          {panel && (
            <button
              type="button"
              ref={trigger}
              className="crew-details"
              title="展开员工动态分栏"
              aria-label="展开员工动态分栏"
              onClick={toggle}
            >
              <Icon name="panel" />
              分栏
            </button>
          )}
        </div>
      </div>
      <div
        className="constellation"
        style={{ gridTemplateColumns: 'repeat(' + stacking.length + ',minmax(0,1fr))' }}
        data-count={tasks.length}
      >
        <FlowLines />
        {stacking.map((t) => {
          const index = t ? tasks.indexOf(t) + 1 : 0
          const name = t ? t.title : '主 Agent'
          const status = t ? description(t) : mainStatus
          return (
            <button
              type="button"
              key={t?.id ?? 'main'}
              className={'crew-node ' + (!t ? 'node-main' : index % 2 ? 'node-a' : 'node-b')}
              title={name + ' · ' + status}
              aria-pressed={showMore && !!t && t.id === current.id}
              data-state={t?.status}
              onClick={() => (t ? choose(t) : expand(!showMore))}
            >
              <Orb index={index} step={t} />
              <strong className="clip">{name}</strong>
              <small className="clip">{status}</small>
            </button>
          )
        })}
      </div>
      {showMore && details}
      <div className="flight-note">
        <span className="progress-note">
          <i className="stage-status" />
          已交付 {done} / {tasks.length} 项
        </span>
        <div className="flight-actions">
          <Controls actions={actions} />
          {tasks.some((t) => t.text) && (
            <button
              type="button"
              className="crew-read"
              onClick={() =>
                choose(tasks.find((t) => !!t.text && t.status === 'done') ?? tasks.find((t) => !!t.text)!)
              }
            >
              <Icon name="file" size={14} />
              {done ? '查看交付' : '查看草稿'}
            </button>
          )}
        </div>
      </div>
    </section>
  )
  return (
    <div className="crew auto-progress" data-live={live}>
      {rail && panel ? (
        <>
          <button type="button" className="crew-brief" onClick={toggle} title="回到会话内协作">
            {header}
            <Icon name="panel" />
          </button>
          {createPortal(
            <aside className="crew crew-panel" data-live={live} aria-label="员工动态">
              <div className="split crew-panel-title">
                <b>员工动态</b>
                <button type="button" ref={panelHead} aria-label="关闭员工动态分栏" onClick={toggle}>
                  <Icon name="close" />
                </button>
              </div>
              <div className="crew-scroll box-scroll">
                <div className="node-main crew-lead">
                  <Orb index={0} />
                  <b>主 Agent</b>
                  <small>{mainStatus}</small>
                </div>
                <ol className="crew-list">
                  {tasks.map((t, i) => (
                    <li key={t.id} data-state={t.status}>
                      <button
                        type="button"
                        aria-expanded={showMore && t.id === current.id}
                        onClick={() => (showMore && t.id === current.id ? expand(false) : choose(t))}
                      >
                        <AgentArt index={i + 1} size={38} />
                        <span className="stack tight grow">
                          <b className="wrap">{t.title}</b>
                          <small>{description(t)}</small>
                        </span>
                        <Icon name={showMore && t.id === current.id ? 'down' : 'right'} size={14} />
                      </button>
                      {showMore && t.id === current.id && details}
                    </li>
                  ))}
                </ol>
              </div>
              <div className="crew-panel-bottom">
                <span className="progress-note">
                  <i className="stage-status" />
                  {summary} · {done} / {tasks.length}
                </span>
                <div className="flight-actions">
                  <Controls actions={actions} />
                </div>
              </div>
            </aside>,
            rail,
          )}
        </>
      ) : live || interrupted ? (
        record
      ) : (
        <details open={history} onToggle={(e) => unfold(e.currentTarget.open)}>
          <summary className="crew-brief">
            {header}
            <Icon name="down" size={15} />
          </summary>
          {history && record}
        </details>
      )}
    </div>
  )
}
