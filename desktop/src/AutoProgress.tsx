import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Icon, time, vars } from './ui'
import type { TurnReceipt } from '../shared/contracts'
import { retainedRun } from './auto-team'
import { AgentArt } from './AgentArt'
import { useDesk } from './controller'
import { CrewScene } from './CrewScene'
import { ChatOffice } from './office/ChatOffice'
import { crewReport, routeFor } from './crew-motion'
import { localTool } from './local-capabilities'
import type { AutoStep, StepStatus } from './auto-team'
import './styles/crew.css'
import './styles/crew-motion.css'

export type CrewView = { selected?: string; showMore?: boolean; night?: boolean }
export type WorkPanel = {
  target: HTMLDivElement | null
  toggle: () => void
  office?: CrewView
  setOffice: (view?: CrewView) => void
}
type Actions = { stop: () => void; take?(): void; busy: boolean; approvalFor?: (step: string) => string }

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
    return t.awaiting ? '等你批准' : (t.toolActive && t.tool && localTool(t.tool)?.label) || '正在处理'
  if (t.status === 'waiting') return t.after.length ? '等待上游交付' : '准备中'
  return statuses[t.status][0]
}

// Stop compositor work for expanded cards above the visible chat and hidden windows.
function useSurface() {
  const [visible, set] = useState(false)
  const observe = useCallback((node: HTMLElement | null) => {
    if (!node) return
    let inView = false
    const sync = () => set(inView && !document.hidden)
    const observer = new IntersectionObserver(([entry]) => {
      inView = entry.isIntersecting
      sync()
    })
    observer.observe(node)
    document.addEventListener('visibilitychange', sync)
    return () => {
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
    }
  }, [])
  return { visible, observe }
}

function MotionToggle() {
  const { crewMotion } = useDesk()
  const label = crewMotion.enabled ? '暂停协作动效' : '开启协作动效'
  return (
    <button
      type="button"
      className="crew-details crew-motion-toggle"
      aria-label={label}
      title={label + ' · 不影响任务执行'}
      onClick={() => crewMotion.change(crewMotion.enabled ? 'off' : 'on')}
    >
      <Icon name={crewMotion.enabled ? 'pause' : 'play'} stroke={2} />
      <span>动效</span>
    </button>
  )
}

function Orb({ index, step }: { index: number; step?: AutoStep }) {
  return (
    <span className="orb-shell" style={vars({ '--drift': -index * 0.83 + 's' })}>
      {!step && (
        <>
          <span className="ring" />
          <span className="dust" />
        </>
      )}
      <AgentArt index={index} />
      {step && (
        <span
          className="agent-flag"
          data-state={step.status}
          data-approval={step.awaiting && step.status === 'running'}
        >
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

type SavedWork = { session: string; receipt?: TurnReceipt }

function ReportExcerpt({ text, originalChars }: { text: string; originalChars: number }) {
  const start = useRef<HTMLSpanElement>(null)
  const end = useRef<HTMLSpanElement>(null)
  function jump(tail: boolean) {
    const anchor = tail ? end.current : start.current
    if (!anchor) return
    anchor.scrollIntoView({ block: 'nearest' })
  }
  return (
    <div className="crew-result crew-excerpt">
      <div className="split wrap gap6">
        <small>员工交付摘录 · 原文 {originalChars.toLocaleString()} 字符</small>
        <div className="r gap8">
          <button type="button" className="crew-upstream" onClick={() => jump(false)}>
            定位开头
          </button>
          <button type="button" className="crew-upstream" onClick={() => jump(true)}>
            定位末尾
          </button>
        </div>
      </div>
      <pre className="wrap" tabIndex={0} aria-label="员工交付摘录">
        <span ref={start} />
        {text}
        <span ref={end} />
      </pre>
    </div>
  )
}

function WorkRecord({ session, receipt }: SavedWork) {
  const { runs, openRun } = useDesk()
  if (!receipt)
    return (
      <div className="crew-receipt">
        <span>已保存交付报告，本轮没有关联的运行记录。</span>
      </div>
    )
  const run = retainedRun(receipt, session, runs)
  const date = new Date(receipt.savedAt)
  return (
    <div className="crew-receipt">
      <time dateTime={date.toISOString()}>
        {date.toLocaleDateString('zh-CN')} {time(receipt.savedAt, true)}
      </time>
      <span>
        模型 {receipt.usage.modelCalls} 次 · 工具 {receipt.usage.toolCalls} 次
      </span>
      {run ? (
        <button type="button" onClick={() => openRun(run.id)}>
          <Icon name="waveform" size={14} />
          本轮工作记录
        </button>
      ) : (
        <span>仅保留摘要和交付报告</span>
      )}
    </div>
  )
}

export function AutoProgress({
  tasks,
  saved,
  reveal = false,
  live = false,
  interrupted = false,
  leadWaiting = false,
  panel,
  actions,
}: {
  tasks: AutoStep[]
  saved?: SavedWork
  reveal?: boolean
  live?: boolean
  interrupted?: boolean
  leadWaiting?: boolean
  panel?: WorkPanel
  actions?: Actions
}) {
  const { crewMotion, theme } = useDesk()
  const [hovered, highlight] = useState(-1)
  const { visible, observe } = useSurface()
  const [graph, setGraph] = useState<CrewView>({})
  const view = panel?.office ?? graph
  const { selected, showMore = false } = view
  const updateView = (changes: CrewView) => {
    const next = { ...view, ...changes }
    if (panel?.office) panel.setOffice(next)
    else setGraph(next)
  }
  const [history, unfold] = useState(reveal || !!panel?.office)
  const panelHead = useRef<HTMLButtonElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const wasSplit = useRef(false)
  const brief = useRef<HTMLElement>(null)
  const mission = useRef<HTMLElement>(null)
  const more = useRef<HTMLDivElement>(null)
  const navigate = useRef<'view' | 'step' | 'upstream' | null>(null)
  const rail = panel?.target
  // Only follow an explicit selection. Streaming updates and other chat turns must not steal scroll.
  useLayoutEffect(() => {
    const target = navigate.current
    navigate.current = null
    if (!target) return
    if (target !== 'view' && more.current) more.current.scrollTop = 0
    if (target === 'upstream') {
      const tab = rail
        ? more.current?.parentElement?.querySelector('button')
        : more.current?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
      tab?.focus({ preventScroll: true })
    }
    if (target === 'view' || panel?.office) mission.current?.scrollIntoView({ block: 'nearest' })
    if (target !== 'view') more.current?.scrollIntoView({ block: 'nearest' })
  })
  useEffect(() => {
    if (rail) panelHead.current?.focus({ preventScroll: true })
    else if (wasSplit.current && document.activeElement === document.body) {
      const origin = trigger.current ?? brief.current
      origin?.focus({ preventScroll: true })
    }
    wasSplit.current = !!rail
  }, [rail])
  if (!tasks.length) return null
  const { done, summary, mainStatus, phase } = crewReport(tasks, live, interrupted, leadWaiting)
  const motion = {
    'data-phase': phase,
    'data-motion': crewMotion.enabled ? 'on' : 'off',
    'data-suspended': visible ? undefined : true,
  }
  const animate = crewMotion.enabled && visible && phase !== 'quiet'
  const speaking =
    tasks.find((t) => t.status === 'running' && t.awaiting) ??
    tasks.find((t) => t.status === 'running') ??
    tasks[0]
  const current = tasks.find((s) => s.id === selected) ?? speaking
  const approval = actions?.approvalFor?.(current.id)
  const report = tasks.find((t) => t.text && t.status === 'done') ?? tasks.find((t) => t.text)
  const dependencies = (step: AutoStep) =>
    step.after.map((id) => tasks.find((t) => t.id === id)?.title).join('、')
  const choose = (t: AutoStep, upstream = false) => {
    navigate.current = upstream ? 'upstream' : 'step'
    updateView({ selected: t.id, showMore: true })
  }
  const expand = (showMore: boolean) => {
    navigate.current = showMore ? 'step' : 'view'
    updateView({ showMore })
  }
  const header = (
    <>
      <Icon name={phase === 'settled' ? 'done' : 'flow'} size={16} />
      <b>{live ? '自动协作' : summary}</b>
      <span>{live ? summary : tasks.map((t) => t.title).join('、')}</span>
      <small>
        {done} / {tasks.length}
      </small>
    </>
  )
  const lanes = tasks.map((t) => routeFor(t, phase))
  const selectedIndex = showMore ? tasks.indexOf(current) : -1
  const details = (
    <div className="crew-more" ref={more}>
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
      <div className="crew-detail" key={current.id}>
        <b>
          {current.title} · {description(current)}
        </b>
        {current.assignment && <p className="wrap">{current.assignment}</p>}
        <p>
          {current.after.length ? (
            <>
              {current.status === 'waiting' ? '等待 ' : '依赖 '}
              {current.after.map((id, index) => {
                const source = tasks.find((t) => t.id === id)
                return (
                  source && (
                    <span key={id}>
                      {index > 0 && '、'}
                      <button
                        type="button"
                        className="crew-upstream"
                        title={description(source)}
                        aria-label={'查看上游分工 ' + source.title}
                        onClick={() => choose(source, true)}
                      >
                        {source.title}
                      </button>
                    </span>
                  )
                )
              })}
              {' 的交付'}
            </>
          ) : (
            '直接接收主 Agent 的任务'
          )}
        </p>
        {current.tool && <p>最近工具 · {localTool(current.tool)?.label ?? current.tool}</p>}
        {current.status === 'denied' && <p>该操作没有获得批准。依赖这份交付的工作已跳过。</p>}
        {current.status === 'skipped' && <p>前置任务未完成，未执行这项工作。</p>}
        {current.originalChars ? (
          <ReportExcerpt text={current.text} originalChars={current.originalChars} />
        ) : (
          current.text && (
            <div className="crew-result">
              <small>
                {current.status === 'done'
                  ? current.preview
                    ? '输出预览 · 以最终交付为准'
                    : '员工交付'
                  : live
                    ? '工作草稿 · 尚未完成'
                    : '未完成的草稿'}
              </small>
              <pre className="wrap">{current.text}</pre>
            </div>
          )
        )}
      </div>
    </div>
  )
  const toggle = () => {
    highlight(-1)
    panel?.toggle()
  }
  const record = (
    <section className="mission" aria-label="协作进度" ref={mission}>
      <div className="flight-head">
        {(live || interrupted) && (
          <b role="status">
            <Icon name="flow" />
            {summary}
          </b>
        )}
        <div className="r crew-menu">
          {panel && (
            <button
              type="button"
              className="crew-details crew-office-toggle"
              aria-label="本轮办公室"
              aria-pressed={!!panel.office}
              title={panel.office ? '返回本轮分工图' : '在办公室查看本轮分工'}
              onClick={() => {
                navigate.current = 'view'
                if (panel.office) setGraph(panel.office)
                panel.setOffice(panel.office ? undefined : graph)
              }}
            >
              <Icon name={panel.office ? 'flow' : 'cube'} />
              {panel.office ? '分工图' : '办公室'}
            </button>
          )}
          {phase !== 'quiet' && <MotionToggle />}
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
      {panel?.office ? (
        <ChatOffice
          tasks={tasks}
          live={live && !interrupted}
          playing={crewMotion.enabled && phase !== 'quiet'}
          done={done}
          lead={mainStatus}
          night={!!view.night}
          toggleNight={() => updateView({ night: !view.night })}
          selected={showMore ? current.id : undefined}
          describe={description}
          choose={(t) => (t.id === current.id && showMore ? expand(false) : choose(t))}
          observe={observe}
        />
      ) : (
        <div className="constellation" ref={observe} data-count={tasks.length}>
          <CrewScene
            lanes={lanes}
            animate={animate}
            dark={theme === 'dark'}
            highlighted={hovered < 0 ? selectedIndex : hovered}
          />
          <button
            type="button"
            className="crew-node node-main"
            onClick={() => expand(!showMore)}
            aria-expanded={showMore}
            title="查看主 Agent 的分工"
          >
            <Orb index={0} />
            <strong>主 Agent</strong>
            <small>{mainStatus}</small>
          </button>
          <div className="crew-workers">
            {tasks.map((t, i) => {
              const status = description(t)
              return (
                <button
                  type="button"
                  key={t.id}
                  className="crew-node crew-worker"
                  title={t.title + ' · ' + status + (t.after.length ? ' · 依赖 ' + dependencies(t) : '')}
                  aria-pressed={i === selectedIndex}
                  data-state={t.status}
                  data-approval={t.status === 'running' && !!t.awaiting}
                  data-route={lanes[i]}
                  onMouseEnter={() => highlight(i)}
                  onMouseLeave={() => highlight(-1)}
                  onFocus={() => highlight(i)}
                  onBlur={() => highlight(-1)}
                  onClick={() => (i === selectedIndex ? expand(false) : choose(t))}
                >
                  <Orb index={i + 1} step={t} />
                  <strong className="clip">{t.title}</strong>
                  <small className="clip">{status}</small>
                  <Icon name={i === selectedIndex ? 'down' : 'right'} size={13} />
                </button>
              )
            })}
          </div>
        </div>
      )}
      {showMore && details}
      <div className="flight-note">
        <span className="progress-note">
          <span className="crew-meter" aria-hidden="true">
            {tasks.map((t) => (
              <i key={t.id} data-state={t.status} data-approval={t.status === 'running' && !!t.awaiting} />
            ))}
          </span>
          已交付 {done} / {tasks.length} 项
        </span>
        <div className="flight-actions">
          {approval && (
            <button
              type="button"
              className="crew-read"
              aria-controls={approval}
              onClick={() => {
                const request = document.getElementById(approval)
                request?.focus({ preventScroll: true })
                request?.scrollIntoView({ block: 'start' })
              }}
            >
              <Icon name="shield" size={14} />
              查看审批
            </button>
          )}
          <Controls actions={actions} />
          {report && !showMore && (
            <button type="button" className="crew-read" onClick={() => choose(report)}>
              <Icon name="file" size={14} />
              {report.status !== 'done'
                ? '查看草稿'
                : report.preview
                  ? '查看预览'
                  : report.originalChars
                    ? '查看摘录'
                    : '查看交付'}
            </button>
          )}
        </div>
      </div>
      {saved && <WorkRecord {...saved} />}
    </section>
  )
  return (
    <div className="crew auto-progress" data-live={live} {...motion}>
      {rail && panel ? (
        <>
          <button type="button" className="crew-brief" onClick={toggle} title="回到会话内协作">
            {header}
            <Icon name="panel" />
          </button>
          {createPortal(
            <aside
              className="crew crew-panel"
              data-live={live}
              aria-label="员工动态"
              ref={observe}
              {...motion}
            >
              <div className="split crew-panel-title">
                <b>员工动态</b>
                <div className="r gap6">
                  {phase !== 'quiet' && <MotionToggle />}
                  <button type="button" ref={panelHead} aria-label="关闭员工动态分栏" onClick={toggle}>
                    <Icon name="close" />
                  </button>
                </div>
              </div>
              <div className="crew-scroll box-scroll">
                <div className="node-main crew-lead">
                  <Orb index={0} />
                  <b>主 Agent</b>
                  <small>{mainStatus}</small>
                </div>
                <ol className="crew-list">
                  {tasks.map((t, i) => (
                    <li
                      key={t.id}
                      data-state={t.status}
                      data-route={routeFor(t, phase)}
                      style={vars({ '--drift': -(i + 1) * 0.83 + 's' })}
                    >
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
              {saved && <WorkRecord {...saved} />}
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
        <details className="crew-history" open={history} onToggle={(e) => unfold(e.currentTarget.open)}>
          <summary className="crew-brief" ref={brief}>
            {header}
            <Icon name="down" size={15} />
          </summary>
          {history && record}
        </details>
      )}
    </div>
  )
}
