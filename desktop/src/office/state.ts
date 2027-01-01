import type { Board, ReviewProjection, Task } from '../../shared/contracts'
import type { AutoStep, StepStatus } from '../auto-team'
import { dependencyRef, evidenceChanged } from '../handoff.ts'
import type { Pose } from './scene/runtime.js'

export const desks = 6

// Six physical stations. The walking courier and the archivist are the last to
// receive a nameplate. A scenic figure does not imply an extra agent or job.
export const seatOrder = (n: number) => (n === 1 ? [4] : n === 2 ? [0, 4] : [0, 3, 4, 2, 5, 1].slice(0, n))

// AutoTeam describes a single chat turn. A dependency alone never proves delivery.
const chatPoses: Record<StepStatus, Pose> = {
  running: 'active',
  waiting: 'blocked',
  done: 'done',
  denied: 'failed',
  failed: 'failed',
  skipped: 'stopped',
  stopped: 'stopped',
}
export function chatSeats(steps: readonly Pick<AutoStep, 'status' | 'awaiting'>[], live: boolean) {
  const seats = seatOrder(steps.length)
  const states: Pose[] = Array(6).fill(null)
  steps.forEach(({ status, awaiting }, i) => {
    states[seats[i]] =
      status === 'running' && (!live || awaiting) ? (live ? 'waiting' : 'stopped') : chatPoses[status]
  })
  return { seats, states }
}

export function boardStatus(tasks: Task[], stale: boolean, question: boolean, approval: boolean) {
  if (stale) return '依据已更新'
  if (question) return '待你答复'
  if (approval) return '待你授权'
  if (tasks.some((t) => t.status === 'failed')) return '有任务失败'
  if (tasks.some((t) => t.status === 'review')) return '待你验收'
  if (tasks.every((t) => t.status === 'done')) return '协作完成'
  if (tasks.some((t) => t.status === 'active')) return '协作中'
  if (tasks.some((t) => t.status === 'waiting')) return '等待回复'
  if (tasks.some((t) => t.status === 'queued')) return '待接收'
  if (tasks.some((t) => t.status === 'paused')) return '已暂停'
  if (tasks.some((t) => t.status === 'blocked')) return '等待前置任务'
  return '已停止'
}

// Only a short numeric result can be typeset on the physical desk sign.
export function deskSign(tasks: Task[], review?: ReviewProjection) {
  if (review?.staleTasks?.length) return '--'
  const quantity = review?.changes?.find((c) => c.field === 'quantity')
  if (quantity && /^\d{1,5}$/.test(quantity.after)) {
    const prev = quantity.previous ?? quantity.before
    if (prev && prev !== quantity.after && /^\d+$/.test(prev) && prev.length + quantity.after.length <= 5)
      return prev + '>' + quantity.after
    return quantity.after
  }
  return tasks.filter((t) => t.status === 'done').length + '/' + tasks.length
}

/** Each replay point binds the sender, recipient and delivered revision. Never
 * infer a handoff just because two tasks are linked in the dependency graph. */
export function transfers(board: Board, stale: readonly string[] = []) {
  const files = new Map(board.files.map((f) => [f.id, f]))
  const tasks = new Map(board.tasks.map((t) => [t.id, t]))
  return board.messages.flatMap((m) => {
    if (m.kind !== 'delivery' || !m.file || m.to === m.from.id) return []
    const receiver = m.audience.find((a) => a.id === m.to)
    const from = tasks.get(m.from.id),
      to = tasks.get(m.to),
      file = files.get(m.file)
    if (
      !receiver ||
      !from ||
      !to ||
      !file ||
      file.by.id !== m.from.id ||
      file.by.revision !== m.from.revision ||
      file.by.agent !== m.from.agent
    )
      return []
    const same =
      from.revision === m.from.revision &&
      from.spec.agent === m.from.agent &&
      from.output === file.id &&
      to.revision === receiver.revision &&
      to.spec.agent === receiver.agent
    const outdated = same && (evidenceChanged(from, stale) || evidenceChanged(to, stale))
    // Delivery can precede dispatch. Only the receiver's retained input proves which version it used.
    const current = same && !outdated
    const ref = current ? dependencyRef(to, file) : undefined
    const input = ref && { task: to, excerpt: ref.excerpt, comparable: !!ref.cut }
    return [{ id: m.id, at: m.at, from: m.from, to: receiver, file, outdated, current, input }]
  })
}

type Transfer = ReturnType<typeof transfers>[number]

// A replay never changes the user's normal page. Only the two current assignments can be
// projected together across pages. A live message must not hijack the current selection.
export function officeGroup(tasks: Task[], page: number, selected?: Transfer, arrival?: Transfer) {
  const start = page * desks
  let visible = tasks.slice(start, start + desks)
  let paired = false
  if (selected?.current && tasks.length > desks) {
    const sender = tasks.find((t) => t.id === selected.from.id)
    const recipient = tasks.find((t) => t.id === selected.to.id)
    if (sender && recipient) {
      paired = true
      visible = [sender, recipient]
    }
  }
  const event = selected ?? arrival
  const transfer =
    event?.current && visible.some((t) => t.id === event.from.id) && visible.some((t) => t.id === event.to.id)
      ? event
      : undefined
  return { visible, paired, transfer }
}

export { assignmentTitle } from '../model.ts'

/** Overlapping projections belong to the worker with the nearest head. */
export function hitSeat(
  x: number,
  y: number,
  points: { x: number; y: number; height: number }[],
  seats: number[],
) {
  let best: number | undefined
  let nearest = Infinity
  for (const seat of seats) {
    const pos = points[seat]
    if (!pos || pos.height <= 0) continue
    const dx = (x - pos.x) / pos.height,
      dy = (y - pos.y) / pos.height
    if (Math.abs(dx) >= 0.31 || dy < 0 || dy > 1) continue
    const d = Math.hypot(dx, dy - 0.28)
    if (d < nearest) {
      nearest = d
      best = seat
    }
  }
  return best
}

type Label = { x: number; y: number; w: number; h: number }
const clamp = (v: number, max: number) => Math.max(4, Math.min(v, max - 4))

type Curve = [number, number, number, number, number, number, number, number]

// Six nameplates at most. Keep the usual arc whenever clear, otherwise find the
// least obstructed side or a vertical gap between the actual projected labels.
function covered(curve: Curve, labels: Label[]) {
  const [ax, ay, bx, by, cx, cy, dx, dy] = curve
  let hits = 0
  for (let i = 0; i <= 40; i++) {
    const t = i / 40,
      u = 1 - t
    const x = u * u * u * ax + 3 * u * u * t * bx + 3 * u * t * t * cx + t * t * t * dx
    const y = u * u * u * ay + 3 * u * u * t * by + 3 * u * t * t * cy + t * t * t * dy
    if (labels.some((r) => x >= r.x - 2 && x <= r.x + r.w + 2 && y >= r.y - 2 && y <= r.y + r.h + 2)) hits++
  }
  return hits
}
export function pathBetween(a: Label, b: Label, width: number, labels: Label[] = [a, b], height = Infinity) {
  const y1 = a.y + a.h / 2,
    y2 = b.y + b.h / 2
  const curves: Curve[] = []
  const gap = Math.max(b.x - a.x - a.w, a.x - b.x - b.w)
  if (gap > 20) {
    const x1 = b.x > a.x ? a.x + a.w + 4 : a.x - 4
    const x2 = b.x > a.x ? b.x - 6 : b.x + b.w + 6
    const dx = (x2 - x1) * 0.34
    for (const lift of [
      Math.min(gap / 2, 54, y1 - 6, y2 - 6),
      0,
      -Math.min(54, height - 6 - Math.max(y1, y2)),
    ]) {
      curves.push([x1, y1, x1 + dx, y1 - lift, x2 - dx, y2 - lift, x2, y2])
    }
  }
  const preferRight = a.x + b.x + (a.w + b.w) / 2 < width
  for (const right of [preferRight, !preferRight]) {
    const x1 = right ? a.x + a.w + 4 : a.x - 4
    const x2 = right ? b.x + b.w + 6 : b.x - 6
    const side = clamp(right ? Math.max(x1, x2) + 54 : Math.min(x1, x2) - 54, width)
    if (right ? side > Math.max(x1, x2) : side < Math.min(x1, x2))
      curves.push([x1, y1, side, y1, side, y2, x2, y2])
  }
  if (Math.max(b.y - a.y - a.h, a.y - b.y - b.h) > 20) {
    const start = b.y > a.y ? a.y + a.h + 4 : a.y - 4
    const end = b.y > a.y ? b.y - 6 : b.y + b.h + 6
    const mid = (start + end) / 2
    const left = Math.max(a.x, b.x) + 10,
      right = Math.min(a.x + a.w, b.x + b.w) - 10
    const x1 = a.x + a.w / 2,
      x2 = b.x + b.w / 2
    curves.push([x1, start, x1, mid, x2, mid, x2, end])
    if (left <= right)
      for (const x of [(left + right) / 2, left, right]) curves.push([x, start, x, mid, x, mid, x, end])
  }
  if (!curves.length) {
    const top = y1 + y2 > height
    const start = top ? a.y - 4 : a.y + a.h + 4,
      end = top ? b.y - 6 : b.y + b.h + 6
    const line = clamp(top ? Math.min(start, end) - 38 : Math.max(start, end) + 38, height)
    const x1 = a.x + a.w / 2,
      x2 = b.x + b.w / 2
    curves.push([x1, start, x1, line, x2, line, x2, end])
  }
  let best = curves[0],
    score = Infinity
  for (const curve of curves) {
    const hits = covered(curve, labels)
    if (hits < score) {
      best = curve
      score = hits
    }
    if (!score) break
  }
  const [x, y, ...controls] = best
  return 'M' + x + ' ' + y + ' C' + controls.join(' ')
}

/** Start at the projected head of each employee. Move only colliding labels. */
export function labelPositions(heads: (Label & { height?: number })[], width: number, height: number) {
  const placed: Label[] = []
  const faces = heads.flatMap(({ x, y, height }) =>
    height ? [{ x: x - height * 0.23, y, w: height * 0.46, h: height * 0.43 }] : [],
  )
  for (const { x, y, w, h } of heads) {
    const left = clamp(x - w / 2, width - w)
    const top = clamp(y - h - 7, height - h)
    const fits = (a: number, b: number, obstacles: Label[]) =>
      obstacles.every((r) => a + w + 4 <= r.x || a >= r.x + r.w + 4 || b + h + 4 <= r.y || b >= r.y + r.h + 4)
    let best = { x: left, y: top, w, h }
    if (!fits(left, top, placed) || !fits(left, top, faces)) {
      let distance = Infinity
      const obstacles = [...placed, ...faces]
      const xs = [left, ...obstacles.flatMap((r) => [r.x - w - 5, r.x + r.w + 5])]
      const ys = [top, ...obstacles.flatMap((r) => [r.y - h - 5, r.y + r.h + 5])]
      for (const a of xs)
        for (const b of ys) {
          if (a < 4 || b < 4 || a + w > width - 4 || b + h > height - 4 || !fits(a, b, placed)) continue
          const d = Math.hypot(a - left, b - top) + (fits(a, b, faces) ? 0 : width + height)
          if (d < distance) {
            best = { x: a, y: b, w, h }
            distance = d
          }
        }
    }
    placed.push(best)
  }
  return placed
}
