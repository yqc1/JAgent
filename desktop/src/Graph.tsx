import { useRef, useState, type PointerEvent } from 'react'
import type { Task } from '../shared/contracts'
import { useDesk } from './controller'
import { activeLink, assignmentPosts, colors, current, dispatchNote, taskBy, unfinishedDeps } from './model'
import { Button, cx, Empty, Face, Hit, IB, Icon, Options, Pill, State, states } from './ui'
import { Office } from './office/Office'
import { boardStatus } from './office/state'

type Point = [number, number]
type Lens = 'flow' | 'deps' | 'traffic'
type Edge = { from: string; to: string; tone: string; idle?: boolean }
const limit = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

function coordinate(i: number, n: number, lens: Lens): Point {
  if (n === 1) return [21, 48]
  if (n === 2)
    return [
      [20, 48],
      [80, 48],
    ][i] as Point
  if (n === 3 && lens !== 'traffic')
    return (
      [
        [19.4, 26],
        [19.4, 74],
        [80.6, 48],
      ] as Point[]
    )[i]
  if (n > 4) {
    const left = lens === 'flow' ? i % 2 === 0 : i < 3
    const slot = lens === 'flow' ? Math.floor(i / 2) : i % 3
    return [left ? 19.5 : 80.5, n === 5 && !left ? [22, 78][slot] : [15, 50, 85][slot]]
  }
  const points: Point[] =
    lens === 'flow'
      ? [
          [19.4, 26],
          [80.6, 26],
          [19.4, 74],
          [80.6, 74],
        ]
      : lens === 'traffic'
        ? [
            [20, 19],
            [20, 51],
            [20, 83],
            [80, 35],
          ]
        : [
            [20, 16],
            [20, 50],
            [20, 84],
            [80, 50],
          ]
  return points[i]
}

function Cable({ a, b, edge, lens, index }: { a: Point; b: Point; edge: Edge; lens: Lens; index: number }) {
  const x0 = a[0] * 10,
    y0 = a[1] * 6,
    x3 = b[0] * 10,
    y3 = b[1] * 6
  const x1 = x0 + (x3 - x0) * (lens === 'flow' ? 0.68 : 0.5),
    x2 = x3 - (x3 - x0) * (lens === 'flow' ? 0.24 : 0.5)
  const d = `M${x0},${y0} C${x1},${y0} ${x2},${y3} ${x3},${y3}`
  const t = lens === 'flow' ? 0.38 : lens === 'deps' ? 0.7 : 0.73,
    k = 1 - t
  const x = k ** 3 * x0 + 3 * k * k * t * x1 + 3 * k * t * t * x2 + t ** 3 * x3,
    y = (k ** 3 + 3 * k * k * t) * y0 + (3 * k * t * t + t ** 3) * y3
  const angle =
    (Math.atan2(2 * k * t * (y3 - y0), k * k * (x1 - x0) + 2 * k * t * (x2 - x1) + t * t * (x3 - x2)) * 180) /
    Math.PI
  return (
    <g className={cx('cable', edge.tone, edge.idle && 'faint', lens)}>
      <title>
        {edge.from} → {edge.to}
      </title>
      <path className="wireglow" d={d} />
      <path className="wire" d={d} />
      {!edge.idle && (
        <path className="signal" d={d} pathLength="100" style={{ animationDelay: -index * 0.61 + 's' }} />
      )}
      <g transform={`translate(${x} ${y}) rotate(${angle})`}>
        {lens === 'flow' ? (
          <>
            <circle r="7" opacity=".17" />
            <circle r="3.5" />
          </>
        ) : (
          <path className="pointer" d="M-5 -6L3 0L-5 6" />
        )}
      </g>
    </g>
  )
}
export function Orbit() {
  return (
    <span className="orbits" aria-hidden="true">
      <i className="halo" />
      <i className="halo h2" />
      <i className="halo h3" />
      <svg viewBox="0 0 220 220" fill="none">
        <circle
          cx="110"
          cy="110"
          r="103"
          stroke="currentColor"
          strokeOpacity=".4"
          strokeDasharray="1 10.55"
          strokeWidth="1.6"
        />
        <path
          d="M8 98 A103 103 0 0 1 67 17 M171 27 A103 103 0 0 1 212 94 M197 165 A103 103 0 0 1 162 199"
          stroke="currentColor"
          strokeWidth="1.1"
          strokeOpacity=".65"
        />
        <g fill="currentColor">
          <circle r="2.5" cx="34" cy="40" />
          <circle r="2" cx="212" cy="94" />
        </g>
      </svg>
      <Face id="atlas" size={130} className="orbit-image" />
    </span>
  )
}

export function Ledger({ tasks }: { tasks: Task[] }) {
  const { board, library, focus, inspectorOpen, inspect, assignment, label, review } = useDesk()
  return (
    <div className="ledger box-scroll">
      <div className="ledger-row ledger-header">
        <span>任务与负责人</span>
        <span className="colDeps">前置任务</span>
        <span className="ledgerMsg">最近进度</span>
        <span>状态</span>
        <span />
      </div>
      {tasks.map((t) => (
        <Hit
          key={t.id}
          className={cx('ledger-row', focus?.id === t.id && inspectorOpen && 'selected')}
          onClick={(e) => inspect(t.id, 'summary', e.currentTarget)}
        >
          <span className="r grow gap12">
            <Face id={t.spec.agent} roles={library.roles} size={33} />
            <span className="stack tight grow">
              <b className="clip">{t.spec.title}</b>
              <small className="clip">
                {t.id} · {label(t.spec.agent)}
              </small>
            </span>
          </span>
          <span className="colDeps clip">{t.spec.deps.join(' · ') || '无前置任务'}</span>
          <span className="ledgerMsg muted clip">{dispatchNote(board, t)}</span>
          <State value={t.status} />
          <Icon name="right" size={15} />
        </Hit>
      ))}
      {!review && (
        <div className="center sp12">
          <Button icon="add" className="ghost" onClick={() => assignment()}>
            再指派一项任务
          </Button>
        </div>
      )}
    </div>
  )
}
// The next action opens the appropriate inspector. It never decides, retries or submits work.
function NextAction() {
  const { board, supply, review, inspect, openFile, openRun, approvals } = useDesk()
  const owner = board.messages.findLast((m) => m.to === 'me' && m.kind === 'question' && current(board, m))
  const decision = owner && taskBy(board, owner.from.id)
  const approval = approvals.find((a) => board.tasks.some((t) => t.run === a.run.id))
  const task =
    decision ??
    board.tasks.find((t) => t.run === approval?.run.id && !!approval) ??
    board.tasks.find((t) => t.status === 'failed') ??
    board.tasks.find((t) => t.status === 'review') ??
    board.tasks.find(
      (t) => (t.status === 'paused' || t.status === 'queued') && !unfinishedDeps(board, t).length,
    ) ??
    board.tasks.find((t) => t.status === 'queued' || t.status === 'paused')
  const delivered = board.tasks.every((t) => t.status === 'done')
    ? board.tasks.findLast((t) => !!t.output && !board.tasks.some((n) => n.spec.deps.includes(t.id)))
    : undefined
  if (!task && !delivered?.output) return null
  const target = task ?? delivered!
  const isApproval = !!approval && approval.run.id === target.run
  const stock = decision && supply?.sources.purchase === decision.id && supply ? supply : null
  const diff = stock ? stock.exclude - stock.include : 0
  const stale = review?.staleTasks?.length
  const result = review?.changes?.[0]
  const title = stale
    ? '原始依据已更新'
    : review && decision
      ? '两份凭证有分歧'
      : stock
        ? '在途数量待确认'
        : isApproval
          ? '工具操作待确认'
          : delivered
            ? '查看最终交付'
            : target.status === 'review'
              ? '验收交付'
              : target.status === 'failed'
                ? '查看失败原因'
                : target.status === 'paused'
                  ? unfinishedDeps(board, target).length
                    ? '查看暂停任务'
                    : '检查中断任务'
                  : target.status === 'queued'
                    ? unfinishedDeps(board, target).length
                      ? '查看前置任务'
                      : '接收任务'
                    : '答复问题'
  const detail = stale
    ? '查看重做范围'
    : review && decision
      ? '选择归属项目'
      : result
        ? (result.previous && result.previous !== result.after ? result.previous + ' → ' : '') +
          result.after +
          (result.unit ? ' ' + result.unit : '')
        : stock
          ? diff > 0
            ? '计入后少补 ' + diff + ' 件'
            : '两种选择补货量相同'
          : target.spec.title
  return (
    <Hit
      className={cx('flow-action', delivered ? 'delivered' : 'attention')}
      aria-label={title + ' · ' + detail}
      onClick={(event) => {
        if (delivered?.output && !review) openFile(delivered.output)
        else if (isApproval) openRun(approval.run.id)
        else inspect(target.id, 'summary', event.currentTarget)
      }}
    >
      <span className="r gap6">
        <Icon name={delivered ? 'file' : isApproval ? 'shield' : states[target.status][2]} size={14} />
        {title}
        <Icon name="right" size={13} />
      </span>
      <b className="clip">{detail}</b>
    </Hit>
  )
}

export function Graph() {
  const {
    board,
    library,
    focus,
    inspectorOpen,
    inspect,
    assignment,
    label,
    setModal,
    go,
    setFilter,
    setFeedTab,
    transferJump,
    setTransferJump,
    review,
    approvals,
  } = useDesk()
  const [lens, setLens] = useState<Lens>('flow')
  const [mode, setMode] = useState<'map' | 'office' | 'list'>(transferJump ? 'office' : 'map')
  function chooseView(next: typeof mode) {
    if (next !== 'office') setTransferJump(undefined)
    setMode(next)
  }
  const [zoom, setZoom] = useState(1)
  const [pan, setPan] = useState<Point>([0, 0])
  const [positions, setPositions] = useState<Record<string, Point>>({})
  const drag = useRef<{ node?: string; start: Point; original: Point } | undefined>(undefined)
  const moved = useRef(false)
  const tasks = board.tasks,
    n = tasks.length
  const done = tasks.filter((t) => t.status === 'done').length
  const view = mode === 'map' && n > 6 ? 'list' : mode
  const status = boardStatus(
    tasks,
    !!review?.staleTasks?.length,
    board.messages.some((m) => m.to === 'me' && m.kind === 'question' && current(board, m)),
    approvals.some((a) => tasks.some((t) => t.run === a.run.id)),
  )
  const tone = (t: Task) => colors[library.roles.find((r) => r.id === t.spec.agent)?.avatar ?? ''] ?? 'purple'
  const coords = (id: string): Point =>
    id === 'atlas'
      ? [50, 48]
      : id === 'me'
        ? n > 4
          ? [50, 82]
          : [80, 78]
        : (positions[lens + id] ??
          coordinate(
            tasks.findIndex((t) => t.id === id),
            n,
            lens,
          ))
  const traffic = new Map<string, Edge>()
  for (const m of board.messages)
    if (activeLink(board, m))
      traffic.set([m.from.id, m.to].sort().join('-'), {
        from: m.from.id,
        to: m.to,
        tone: m.kind === 'question' ? 'amber' : 'blue',
      })
  const edges: Edge[] =
    lens === 'flow'
      ? tasks.map((t) => ({
          from: t.id,
          to: 'atlas',
          tone: tone(t),
          idle: ['blocked', 'paused', 'stopped'].includes(t.status),
        }))
      : lens === 'deps'
        ? tasks.flatMap((t) =>
            t.spec.deps.map((id) => {
              const idle = taskBy(board, id)?.status !== 'done'
              return { from: id, to: t.id, tone: idle ? 'amber' : 'green', idle }
            }),
          )
        : Array.from(traffic.values())
  function start(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return
    const target = e.target as HTMLElement
    const node = target.closest<HTMLElement>('[data-node]')?.dataset.node
    if (!node && target.closest('button')) return
    moved.current = false
    drag.current = { node, start: [e.clientX, e.clientY], original: node ? coords(node) : pan }
    if (node) target.closest<HTMLElement>('[data-node]')?.setPointerCapture(e.pointerId)
    else e.currentTarget.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return
    const { node, start, original } = drag.current
    const x = e.clientX - start[0],
      y = e.clientY - start[1]
    if (!moved.current && Math.hypot(x, y) < 5) return
    moved.current = true
    const { width, height } = e.currentTarget.getBoundingClientRect()
    if (node)
      setPositions((prev) => ({
        ...prev,
        [lens + node]: [
          limit(original[0] + (x * 100) / width / zoom, 10, 90),
          limit(original[1] + (y * 100) / height / zoom, 12, 88),
        ],
      }))
    else
      setPan([
        limit(original[0] + x, -width * 0.65, width * 0.65),
        limit(original[1] + y, -height * 0.65, height * 0.65),
      ])
  }
  function reset() {
    setPan([0, 0])
    setZoom(1)
    setPositions({})
  }
  function adjust(step: number) {
    setZoom((z) => limit(Math.round((z + step) * 10) / 10, 0.5, 1.8))
  }
  function showHistory(peer: string) {
    setFilter(peer)
    setFeedTab('messages')
    go('messages')
  }
  if (!n)
    return (
      <div className="graphArea mapping center">
        <Orbit />
        <Empty icon="hub" title="指派第一项任务" hint="选择角色、工具、技能与交付要求，接收后开始执行。">
          <Button className="primary" icon="userplus" onClick={() => assignment()}>
            指派 Agent
          </Button>
        </Empty>
      </div>
    )
  return (
    <section
      className={cx(
        'graphArea',
        view === 'map' && (n > 4 || lens !== 'flow') && 'many',
        view === 'list' ? 'listing' : view === 'office' ? 'station-view' : 'mapping',
      )}
      aria-label="协作任务"
    >
      <div className="split map-head">
        <div className="r progress-head gap10">
          <span className={cx(done === n ? 'green' : status === '协作中' ? 'purple' : 'amber', 'r gap6')}>
            <i className="dot" />
            <b>{status}</b>
          </span>
          {n <= 8 && (
            <span className="ticks">
              {tasks.map((t) => (
                <i
                  key={t.id}
                  className={t.status === 'done' ? 'green' : t.status === 'waiting' ? 'amber' : ''}
                />
              ))}
            </span>
          )}
          <span className="muted meta nowrap">
            {done} / {n} 完成
          </span>
        </div>
        <div className="r gap10 map-controls">
          {view === 'map' && (
            <Options
              label="连线含义"
              className="segments compact"
              value={lens}
              items={[
                ['flow', '调度', 'orbit'],
                ['deps', '依赖', 'branch'],
                ['traffic', '通信', 'msg'],
              ]}
              change={(v) => {
                setLens(v)
                setPan([0, 0])
              }}
            />
          )}
          <div className="segments compact team-views" role="group" aria-label="协作视图">
            {n <= 6 && (
              <Hit
                icon="hub"
                aria-label="显示协作图"
                title="显示协作图"
                aria-pressed={view === 'map'}
                className={cx(view === 'map' && 'is-on')}
                onClick={() => chooseView('map')}
              >
                <span>协作图</span>
              </Hit>
            )}
            <Hit
              icon="cube"
              aria-label="办公室"
              title="办公室"
              aria-pressed={view === 'office'}
              className={cx(view === 'office' && 'is-on')}
              onClick={() => chooseView('office')}
            >
              办公室
            </Hit>
            <Hit
              icon="list"
              aria-label="以列表查看任务"
              title="以列表查看任务"
              aria-pressed={view === 'list'}
              className={cx(view === 'list' && 'is-on')}
              onClick={() => chooseView('list')}
            >
              <span>列表</span>
            </Hit>
          </div>
        </div>
      </div>
      {view === 'office' ? (
        <Office>
          <NextAction />
        </Office>
      ) : view === 'list' ? (
        <Ledger tasks={tasks} />
      ) : (
        <>
          <div
            className="mapSpace"
            onPointerDown={start}
            onPointerMove={move}
            onPointerUp={() => {
              drag.current = undefined
            }}
            onPointerCancel={() => {
              drag.current = undefined
              moved.current = false
            }}
          >
            <div
              className="motion-layer"
              style={{ transform: `translate(${pan[0]}px,${pan[1]}px) scale(${zoom})` }}
            >
              <svg className="threads" aria-hidden="true" viewBox="0 0 1000 600" preserveAspectRatio="none">
                {edges.map((edge, i) => (
                  <Cable
                    key={edge.from + edge.to}
                    a={coords(edge.from)}
                    b={coords(edge.to)}
                    {...{ edge, lens }}
                    index={i}
                  />
                ))}
              </svg>
              {lens === 'flow' && (
                <Hit
                  className="hubNode"
                  aria-label="查看主协调 Atlas"
                  onClick={() => setModal({ kind: 'roster' })}
                >
                  <Orbit />
                  <span className="hub-label">
                    <b>Atlas</b>
                    <small>主协调</small>
                  </span>
                </Hit>
              )}
              {lens === 'flow' && <NextAction />}
              {lens === 'deps' && (
                <div className="midnote">
                  <Pill icon="branch" tone="purple">
                    {edges.length ? '按前置任务完成顺序执行' : '任务可独立执行'}
                  </Pill>
                </div>
              )}
              {lens === 'traffic' &&
                ['atlas', 'me'].map((id) => (
                  <Hit
                    key={id}
                    className="me-node"
                    style={{ left: coords(id)[0] + '%', top: coords(id)[1] + '%' }}
                    onClick={() => showHistory(id)}
                  >
                    <Face id={id} />
                    {id === 'me' ? '我的收件箱' : 'Atlas'}
                  </Hit>
                ))}
              {tasks.map((t) => {
                const [x, y] = coords(t.id)
                const selected = t.id === focus?.id && inspectorOpen
                const remaining = unfinishedDeps(board, t).length
                const note =
                  lens === 'traffic'
                    ? assignmentPosts(board, t.id).length + ' 条消息'
                    : lens === 'deps'
                      ? remaining
                        ? remaining + ' 项未完成'
                        : t.spec.deps.length
                          ? '已就绪'
                          : '无前置'
                      : review?.staleTasks?.includes(t.id)
                        ? '依据已变化'
                        : review?.retained?.includes(t.id)
                          ? '沿用 v' + board.files.find((f) => f.id === t.output)?.version
                          : review?.recomputed?.includes(t.id)
                            ? '更新至 v' + board.files.find((f) => f.id === t.output)?.version
                            : dispatchNote(board, t)
                return (
                  <Hit
                    key={t.id}
                    data-node={t.id}
                    className={cx('task-node movable', tone(t), selected && 'chosen')}
                    aria-pressed={selected}
                    style={{ left: x + '%', top: y + '%' }}
                    aria-label={[t.id, t.spec.title, label(t.spec.agent), states[t.status][0], note].join(
                      '，',
                    )}
                    onClick={(e) => {
                      if (!moved.current || e.detail === 0) inspect(t.id, 'summary', e.currentTarget)
                      moved.current = false
                    }}
                  >
                    <span className="node-head r gap10">
                      <Face id={t.spec.agent} size={39} roles={library.roles} />
                      <span className="stack tight grow">
                        <b className="clip">{t.spec.title}</b>
                        <span className="n-name clip">
                          {label(t.spec.agent)} · <span className="mono">{t.id}</span>
                        </span>
                      </span>
                    </span>
                    <span className="node-foot split">
                      <State value={t.status} />
                      <span className="clip">{note}</span>
                    </span>
                  </Hit>
                )
              })}
            </div>
          </div>
          <div className="split map-base">
            <div className="r gap6 legend">
              {lens === 'traffic' ? (
                <>
                  <Icon name="msg" size={14} />
                  当前指派的私信方向
                  <Button icon="out" className="textbtn" onClick={() => showHistory('all')}>
                    全部消息
                  </Button>
                </>
              ) : (
                <>
                  <i />
                  {lens === 'flow' ? '协调关系' : '已交付'}
                  <i className="dashed" />
                  {lens === 'flow' ? '等待中' : '等待交付'}
                </>
              )}
            </div>
            <div className="zoomPad r gap4">
              <IB
                className="small"
                icon="minus"
                label="缩小"
                onClick={() => adjust(-0.1)}
                disabled={zoom <= 0.5}
              />
              <Hit className="zoomRead" onClick={() => setZoom(1)}>
                {Math.round(zoom * 100)}%
              </Hit>
              <IB
                className="small"
                label="放大"
                icon="add"
                onClick={() => adjust(0.1)}
                disabled={zoom >= 1.8}
              />
              <i className="vr" />
              <IB className="small" icon="focus" label="复位画布" onClick={reset} />
            </div>
          </div>
        </>
      )}
    </section>
  )
}
