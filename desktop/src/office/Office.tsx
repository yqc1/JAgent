import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useDesk } from '../controller'
import { evidenceChanged } from '../handoff'
import type { Address } from '../../shared/contracts'
import { cx, Face, Hit, IB, Icon, states, time } from '../ui'
import { assignmentTitle, desks, deskSign, officeGroup, seatOrder, transfers } from './state'
import { OfficeStage } from './OfficeStage'
import type { Pose } from './scene/runtime.js'
import '../styles/office.css'

export function Office({ children }: { children: ReactNode }) {
  const {
    board,
    review,
    library,
    focus,
    inspect,
    inspection,
    inspectorOpen,
    openFile,
    showPost,
    transferJump,
    label,
    officeExpanded: large,
    setOfficeExpanded: setLarge,
    crewMotion,
  } = useDesk()
  const { tasks } = board
  const group = Math.max(0, Math.floor(tasks.findIndex((t) => t.id === focus?.id) / desks))
  const [page, setPage] = useState(group)
  const [still, setStill] = useState(false)
  const [night, setNight] = useState(false)
  const [reset, setReset] = useState(0)
  const [playing, setPlaying] = useState(crewMotion.enabled)
  useEffect(() => setPlaying(crewMotion.enabled), [crewMotion.enabled])
  const [origin, setOrigin] = useState(transferJump)
  const [replay, setReplay] = useState<string | null>(transferJump?.id ?? null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const slider = useRef<HTMLInputElement | null>(null)
  const lastInspection = useRef(inspection)
  const [repeat, setRepeat] = useState(0)
  const fallback = useCallback(() => setStill(true), [])
  const history = useMemo(() => transfers(board, review?.staleTasks), [board, review?.staleTasks])
  const index = history.findIndex((h) => h.id === replay)
  const selected = history[index]
  const input = selected?.input
  const inputLabel = input
    ? input.excerpt
      ? '带入摘录'
      : '带入全文'
    : selected?.current
      ? '仅有交付记录'
      : ''
  const fileLabel =
    selected &&
    [
      selected.file.title + ' · v' + selected.file.version,
      input ? selected.to.id + ' 启动时' + inputLabel : inputLabel,
      input?.excerpt
        ? input.comparable
          ? '对照摘录与原件'
          : '未记录截取位置，查看原件'
        : input
          ? '查看原件'
          : '查看交付物',
    ]
      .filter(Boolean)
      .join('，')
  const latest = history.at(-1)
  useLayoutEffect(() => {
    if (origin) slider.current?.focus({ preventScroll: true })
  }, [origin])

  const previous = useRef(latest?.id)
  const [arrived, setArrived] = useState<string>()
  useEffect(() => {
    if (previous.current !== latest?.id) {
      previous.current = latest?.id
      if (latest?.current && !replay && playing) setArrived(latest.id)
    }
  }, [latest?.id, latest?.current, replay, playing])
  useEffect(() => {
    if (!arrived) return
    const end = window.setTimeout(() => setArrived(undefined), 9700)
    return () => clearTimeout(end)
  }, [arrived])
  useEffect(() => {
    setPage(group)
  }, [group, focus?.id, inspection])
  useEffect(() => {
    if (lastInspection.current === inspection) return
    lastInspection.current = inspection
    if (selected && (!selected.current || (selected.from.id !== focus?.id && selected.to.id !== focus?.id))) {
      setReplay(null)
      setOrigin(undefined)
    }
  }, [inspection, selected, focus?.id])
  const { visible, paired, transfer } = officeGroup(
    tasks,
    page,
    selected,
    latest?.id === arrived ? latest : undefined,
  )
  const seats = seatOrder(visible.length)
  const poses: Pose[] = Array(desks).fill(null)
  const stale = review?.staleTasks ?? []
  visible.forEach((t, i) => {
    poses[seats[i]] = evidenceChanged(t, stale) ? 'stale' : t.status
  })
  const delivery = transfer ? (selected ? 'replay-' + selected.id + '-' + repeat : transfer.id) : null
  const frame = { states: poses, sign: deskSign(tasks, review), playing, night, delivery }
  const choose = (id: string) => {
    setArrived(undefined)
    setReplay(id)
    setRepeat((n) => n + 1)
  }
  function step(direction: -1 | 1) {
    const next = index + direction
    if (!history[next]) return
    // The active button will become disabled at either end. Keep arrows and Escape available.
    if (next === 0 || next === history.length - 1) slider.current?.focus({ preventScroll: true })
    choose(history[next].id)
  }
  function closeReplay() {
    if (origin) {
      showPost(origin.id, origin.channel)
      return
    }
    setReplay(null)
    opener.current?.focus({ preventScroll: true })
  }
  function endpoint(address: Address, side: '发送方' | '接收方') {
    const task = assignmentTitle(board, address)
    const agent = label(address.agent)
    const description = [side, address.id, task, agent].filter(Boolean).join(' · ')
    const content = (
      <>
        <b>{address.id}</b>
        <span className="clip">{task || agent}</span>
        {task && <small className="clip">{agent}</small>}
      </>
    )
    return selected?.current ? (
      <Hit
        className="office-party"
        title={description}
        aria-label={'查看' + description}
        onClick={(e) => inspect(address.id, 'summary', e.currentTarget)}
      >
        {content}
      </Hit>
    ) : (
      <span className="office-party" title={description}>
        {content}
      </span>
    )
  }

  return (
    <div
      className={cx('office', large && 'office-expanded', paired && 'office-paired')}
      onPointerDown={(e) => {
        if (
          !selected ||
          !e.isPrimary ||
          e.button !== 0 ||
          !(e.target instanceof Element) ||
          e.target.closest('button,input')
        )
          return
        // Dragging empty scenery otherwise sends focus to body and loses local Escape.
        e.preventDefault()
        slider.current?.focus({ preventScroll: true })
      }}
      onKeyDown={(e) => {
        if (selected && e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          e.stopPropagation()
          closeReplay()
        }
      }}
    >
      <OfficeStage
        frame={frame}
        reset={reset}
        onFallback={fallback}
        route={transfer ? { from: transfer.from.id, to: transfer.to.id } : undefined}
      >
        {visible.map((t, i) => {
          const active = t.id === focus?.id && inspectorOpen
          const previous = review?.retained?.includes(t.id) && board.files.find((f) => f.id === t.output)
          const [state, tone] = states[t.status]
          const outdated = evidenceChanged(t, stale)
          const tag = outdated
            ? '依据已变化'
            : previous
              ? '沿用 v' + previous.version
              : t.status === 'review'
                ? '待验收'
                : state
          const participating = transfer && (transfer.from.id === t.id || transfer.to.id === t.id)
          const caption = [t.id, t.spec.title, label(t.spec.agent), tag].join('，')
          return (
            <Hit
              key={t.id}
              className={cx('office-pin', active && 'selected', participating && 'receiving')}
              data-task={t.id}
              data-seat={seats[i]}
              aria-label={caption}
              title={caption}
              aria-pressed={active}
              onClick={(e) => inspect(t.id, 'summary', e.currentTarget)}
            >
              <Face id={t.spec.agent} roles={library.roles} size={17} />
              <b className="clip">
                {paired && t.id + ' '}
                {t.spec.title}
              </b>
              <span className={outdated || t.status === 'review' ? 'amber' : tone}>{tag}</span>
            </Hit>
          )
        })}
      </OfficeStage>
      <div className="office-controls split">
        <div className="r gap6 grow">
          {tasks.length > desks && !paired && (
            <div className="office-pages r">
              <IB icon="left" label="上一组工位" disabled={!page} onClick={() => setPage(page - 1)} />
              <small>
                {page + 1}/{Math.ceil(tasks.length / desks)}
              </small>
              <IB
                icon="right"
                label="下一组工位"
                disabled={(page + 1) * desks >= tasks.length}
                onClick={() => setPage(page + 1)}
              />
            </div>
          )}
          {latest && (
            <Hit
              className={cx('office-history', selected && 'is-on')}
              icon="clock"
              aria-label="交接回放"
              aria-expanded={!!selected}
              title="交接回放"
              onClick={(e) => {
                opener.current = e.currentTarget
                if (selected) closeReplay()
                else choose(latest.id)
              }}
            >
              <span>交接回放</span>
              <b>{history.length}</b>
            </Hit>
          )}
          {!selected && children}
        </div>
        <div className="r gap4">
          {!still && (
            <>
              <IB
                icon={playing ? 'pause' : 'play'}
                label={playing ? '暂停场景动画' : '播放场景动画'}
                onClick={() => setPlaying(!playing)}
              />
              <IB
                icon={night ? 'sun' : 'moon'}
                label={night ? '切换到落日' : '切换到夜晚'}
                onClick={() => setNight(!night)}
              />
              <IB icon="focus" label="复位视角" onClick={() => setReset((r) => r + 1)} />
            </>
          )}
          <IB
            icon={large ? 'shrink' : 'expand'}
            label={large ? '恢复通信区' : '展开办公室'}
            onClick={() => setLarge(!large)}
          />
        </div>
      </div>
      {selected && (
        <section className="office-review" aria-label="交接回放记录">
          <div className="split">
            <div className="office-parties r gap6 grow" aria-live="polite">
              <small>{time(selected.at, true)}</small>
              {endpoint(selected.from, '发送方')}
              <span aria-hidden="true">→</span>
              {endpoint(selected.to, '接收方')}
              <span className={selected.outdated ? 'amber' : selected.current ? 'green' : 'muted'}>
                {selected.outdated ? '依据已变化' : selected.current ? '当前' : '历史'}
              </span>
              {inputLabel && (
                <span
                  className={cx('office-input', input?.excerpt && 'excerpt')}
                  title={input ? selected.to.id + ' 的启动输入' + inputLabel : '尚无与这次交付匹配的启动记录'}
                >
                  {inputLabel}
                </span>
              )}
            </div>
            {origin ? (
              <Hit
                icon="left"
                className="office-post"
                size={14}
                aria-label={'返回原消息 ' + origin.id}
                onClick={closeReplay}
              >
                返回原消息
              </Hit>
            ) : (
              <IB icon="close" label="退出回放" onClick={closeReplay} />
            )}
          </div>
          <div className="r gap6">
            <IB icon="left" label="上一条交接" disabled={index === 0} onClick={() => step(-1)} />
            <input
              ref={slider}
              type="range"
              aria-label="交接进度"
              aria-valuetext={`第 ${index + 1} 条，共 ${history.length} 条，${selected.from.id} 发给 ${selected.to.id}，${selected.file.title} v${selected.file.version}${inputLabel ? '，' + inputLabel : ''}`}
              min={1}
              max={history.length}
              value={index + 1}
              onChange={(e) => choose(history[e.target.valueAsNumber - 1].id)}
            />
            <IB
              icon="right"
              label="下一条交接"
              disabled={index === history.length - 1}
              onClick={() => step(1)}
            />
            <small>
              {index + 1}/{history.length}
            </small>
            <Hit
              icon="file"
              className="office-file"
              title={fileLabel}
              aria-label={fileLabel}
              onClick={() => openFile(selected.file.id, input?.task)}
            >
              <span className="clip">{selected.file.title}</span>
              <span>· v{selected.file.version}</span>
              <Icon name="out" size={13} />
            </Hit>
            <Hit
              className="office-post"
              icon="chat"
              size={14}
              title={'在通信中心查看 ' + selected.id}
              aria-label={'查看交接消息 ' + selected.id}
              onClick={() => showPost(selected.id, selected.id === origin?.id ? origin.channel : undefined)}
            >
              {selected.id}
            </Hit>
          </div>
        </section>
      )}
    </div>
  )
}
