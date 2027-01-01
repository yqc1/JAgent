import test from 'node:test'
import assert from 'node:assert/strict'
import {
  boardStatus,
  chatSeats,
  deskSign,
  seatOrder,
  transfers,
  assignmentTitle,
  officeGroup,
  labelPositions,
  hitSeat,
  pathBetween,
} from '../src/office/state.ts'
import type { Board, ReviewProjection, Task } from '../shared/contracts.ts'
import { compactSummary } from '../src/compaction.ts'

test('chat seats follow this turn only, including waits, denials and interrupted work', () => {
  const tasks = [
    { status: 'running' },
    { status: 'running', awaiting: true },
    { status: 'waiting' },
    { status: 'done' },
  ] as const
  assert.deepEqual(chatSeats(tasks, true), {
    seats: [0, 3, 4, 2],
    states: ['active', null, 'done', 'waiting', 'blocked', null],
  })
  assert.deepEqual(chatSeats(tasks, false).states, ['stopped', null, 'done', 'stopped', 'blocked', null])
  const failed = chatSeats(
    [{ status: 'denied' }, { status: 'failed' }, { status: 'skipped' }, { status: 'stopped' }],
    false,
  )
  assert.deepEqual(failed.states, ['failed', null, 'stopped', 'failed', 'stopped', null])
  assert.deepEqual(chatSeats([{ status: 'done' }], false).states, [null, null, null, null, 'done', null])
})

test('show only measured content counts, including when the message count did not change', () => {
  assert.equal(
    compactSummary({ before: 2, after: 2, beforeContentChars: 980, afterContentChars: 600 }),
    '980 → 600 字符',
  )
  assert.equal(compactSummary({ before: 8, after: 2 }), '8 → 2 条消息')
  assert.equal(compactSummary({ after: 2 }), '')
  assert.equal(
    compactSummary({ before: 3, after: 0, beforeContentChars: 501, afterContentChars: 0 }),
    '501 → 0 字符',
  )
})

test('office seats cover every task on a page, without generating staff as tasks', () => {
  for (let n = 1; n <= 6; n++) {
    const seats = seatOrder(n)
    assert.equal(seats.length, n)
    assert.equal(new Set(seats).size, n)
  }
  assert.deepEqual(seatOrder(3), [0, 3, 4])
  assert.deepEqual(seatOrder(0), [])
})

test('the office shares board status and never displays a stale or invented stock quantity', () => {
  const tasks = [{ status: 'done' }, { status: 'done' }, { status: 'review' }] as Task[]
  const review = { changes: [{ field: 'quantity', after: '316', previous: '82' }] } as ReviewProjection
  assert.equal(boardStatus(tasks, false, false, false), '待你验收')
  assert.equal(boardStatus(tasks, true, false, false), '依据已更新')
  assert.equal(boardStatus(tasks, false, true, false), '待你答复')
  assert.equal(boardStatus(tasks, false, false, true), '待你授权')
  assert.equal(deskSign(tasks, review), '82>316')
  assert.equal(deskSign(tasks, { ...review, staleTasks: ['T-02'] }), '--')
  assert.equal(deskSign(tasks), '2/3')
  assert.equal(
    deskSign(tasks, { ...review, changes: [{ ...review.changes![0], after: 'another record' }] }),
    '2/3',
  )
})

test('only real addressed deliveries with matching artifact ownership can be replayed', () => {
  const from = { id: 'T-01', agent: 'staff', revision: 1 }
  const to = { id: 'T-02', agent: 'lead', revision: 1 }
  const post = { from, to: to.id, audience: [to], kind: 'delivery', file: 'F-1', at: 1 }
  const board = {
    tasks: [
      { id: from.id, spec: { agent: from.agent }, revision: 1, output: 'F-1' },
      { id: to.id, spec: { agent: to.agent }, revision: 1 },
    ],
    files: [{ id: 'F-1', by: from, title: '回执', version: 1 }],
    messages: [
      { ...post, id: 'M-1' },
      { ...post, id: 'M-2', to: 'atlas' },
      { ...post, id: 'M-3', kind: 'message' },
      { ...post, id: 'M-4', file: 'F-9' },
      { ...post, id: 'M-5', audience: [] },
      { ...post, id: 'M-6', from: { ...from, revision: 3 } },
    ],
  } as unknown as Board
  const [one, ...others] = transfers(board)
  assert.equal(others.length, 0)
  assert.equal(one.id, 'M-1')
  assert.equal(one.current, true)
  assert.equal(transfers(board, ['T-01'])[0].outdated, true)
  assert.equal(transfers(board, ['T-02'])[0].current, false)
  board.tasks[1].spec.agent = 'someone-else'
  assert.equal(transfers(board)[0].current, false)
  board.tasks[1].spec.agent = to.agent
  board.tasks[0].revision++
  assert.equal(transfers(board)[0].current, false)
  assert.equal(transfers(board, ['T-01'])[0].outdated, false)
})

test('replay identifies input only from the current recipient receipt for this exact file', () => {
  const from = { id: 'T-01', agent: 'stock', revision: 2 }
  const to = { id: 'T-03', agent: 'lead', revision: 4 }
  const ref = { task: from.id, revision: 2, file: 'F-2', excerpt: false }
  const receipt = { revision: 4, dependencies: [ref] }
  const board = {
    tasks: [
      { id: from.id, spec: { agent: from.agent }, revision: 2, output: 'F-2' },
      { id: to.id, spec: { agent: to.agent }, revision: 4, handoff: receipt, run: 'r-4' },
    ],
    files: [{ id: 'F-2', by: from }],
    messages: [{ id: 'M-1', kind: 'delivery', file: ref.file, from, to: to.id, audience: [to] }],
  } as unknown as Board
  const input = (stale: string[] = []) => transfers(board, stale)[0].input
  assert.equal(input()?.task, board.tasks[1])
  assert.equal(input()?.excerpt, false)
  ref.excerpt = true
  assert.equal(input()?.excerpt, true)
  assert.equal(input()?.comparable, false)
  assert.equal(input([from.id]), undefined)
  assert.equal(input([to.id]), undefined)
  board.tasks[1].status = 'review'
  assert.equal(input(['T-02']), undefined)
  assert.equal(transfers(board, ['T-02'])[0].outdated, true)
  assert.equal(input()?.task, board.tasks[1])
  for (const change of [{ file: 'F-3' }, { task: 'T-02' }, { revision: 1 }]) {
    receipt.dependencies = [{ ...ref, ...change }]
    assert.equal(input(), undefined)
  }
  receipt.dependencies = [ref]
  receipt.revision++
  assert.equal(input(), undefined)
  receipt.revision--
  board.tasks[1].spec.agent = 'new'
  assert.equal(input(), undefined)
  board.tasks[1].spec.agent = to.agent
  board.tasks[0].output = 'F-3'
  assert.equal(input(), undefined)
  board.tasks[0].output = 'F-2'
  receipt.dependencies = []
  assert.equal(input(), undefined)
})

test('cross-page replay brings both endpoints together without moving the normal page', () => {
  const tasks = Array.from({ length: 13 }, (_, i) => ({
    id: 'T-' + (i + 1),
    spec: { agent: 'worker', title: '核对 ' + (i + 1) },
    revision: 1,
    output: 'F-' + (i + 1),
  }))
  const from = { id: 'T-5', agent: 'worker', revision: 1 }
  const to = { id: 'T-13', agent: 'worker', revision: 1 }
  const board = {
    tasks,
    files: [{ id: 'F-5', by: from }],
    messages: [{ id: 'M-5', kind: 'delivery', file: 'F-5', from, to: to.id, audience: [to] }],
    history: [{ id: 'T-13', revision: 1, spec: { agent: 'worker', title: '核对 13' } }],
  } as unknown as Board
  const pair = transfers(board)[0]
  assert(pair.current)
  for (const page of [0, 1, 2]) {
    const normal = officeGroup(board.tasks, page, undefined, pair)
    assert.equal(normal.transfer, undefined)
    assert.deepEqual(normal.visible, board.tasks.slice(6 * page, 6 * page + 6))
    const replay = officeGroup(board.tasks, page, pair)
    assert.deepEqual(
      replay.visible.map((t) => t.id),
      [from.id, to.id],
    )
    assert.equal(replay.transfer?.file.id, 'F-5')
    assert(replay.paired)
    assert.deepEqual(officeGroup(board.tasks, page), normal)
  }
  board.tasks[12].revision++
  board.tasks[12].spec.title = '新指派'
  const old = transfers(board)[0]
  assert.equal(assignmentTitle(board, old.to), '核对 13')
  assert.equal(assignmentTitle(board, { ...old.to, agent: 'different' }), undefined)
  const replay = officeGroup(board.tasks, 2, old, pair)
  assert(!replay.transfer && !replay.paired)
  assert.deepEqual(replay.visible, [tasks[12]])
  board.history = []
  assert.equal(assignmentTitle(board, old.to), undefined)
})

test('picking overlapping workers prefers the closest head and ignores unassigned seats', () => {
  const people = [
    { x: 203, y: 280, height: 109 },
    { x: 235, y: 334, height: 110 },
  ]
  assert.equal(hitSeat(235, 360, people, [0, 1]), 1)
  assert.equal(hitSeat(235, 360, people, [0]), 0)
  assert.equal(hitSeat(203, 292, people, [1]), undefined)
  assert.equal(hitSeat(203, 290, [], [0]), undefined)
})

test('adjacent staff labels remain on screen and legible on a compact canvas', () => {
  const tags = [
    { x: 185, y: 89, w: 108, h: 28 },
    { x: 190, y: 82, w: 110, h: 28 },
    { x: 235, y: 90, w: 110, h: 28 },
  ]
  const at = labelPositions(tags, 320, 210)
  for (let i = 0; i < at.length; i++) {
    assert.ok(at[i].x >= 0 && at[i].x + tags[i].w <= 320)
    assert.ok(at[i].y >= 0 && at[i].y + tags[i].h <= 210)
    for (let j = 0; j < i; j++)
      assert.ok(Math.abs(at[i].y - at[j].y) >= 28 || Math.abs(at[i].x - at[j].x) >= 110)
  }
})

test('a sixth nameplate must not cover the neighbouring worker’s face', () => {
  const tags = [
    { x: 186, y: 247, w: 132, h: 30, height: 96 },
    { x: 215, y: 295, w: 140, h: 30, height: 97 },
  ]
  const [one, two] = labelPositions(tags, 915, 497)
  assert.ok(two.x >= 210 || two.x + two.w <= 162 || two.y >= 295 || two.y + two.h <= 247)
  assert.notDeepEqual(one, two)
})

test('a handoff points from the actual sender to the actual recipient, even at adjacent desks', () => {
  const a = { x: 140, y: 200, w: 120, h: 28 },
    b = { x: 570, y: 205, w: 120, h: 28 },
    c = { x: 570, y: 120, w: 120, h: 28 }
  assert.match(pathBetween(a, b, 800), /^M264 214 C.*564 219$/)
  assert.match(pathBetween(b, a, 800), /^M566 219 C.*266 214$/)
  assert.match(pathBetween(c, b, 800), /^M566 134 C.*564 219$/)
})

test('six desks at 960px leave a visible route between each pair in the delivery log', () => {
  const labels = [
    [173, 87, 131],
    [438, 31, 131],
    [447, 143, 131],
    [332, 92, 155],
    [273, 137, 141],
    [186, 53, 141],
  ].map(([x, y, w]) => ({ x, y, w, h: 29 }))
  for (const [from, to] of [
    [0, 3],
    [1, 3],
    [4, 5],
  ]) {
    const d = pathBetween(labels[from], labels[to], 752, labels, 247)
    const [ax, ay, bx, by, cx, cy, dx, dy] = d.replace(/[MC]/g, '').split(' ').map(Number)
    for (let i = 0; i <= 100; i++) {
      const t = i / 100,
        u = 1 - t
      const x = ax * u ** 3 + 3 * bx * t * u ** 2 + 3 * cx * t ** 2 * u + dx * t ** 3
      const y = ay * u ** 3 + 3 * by * t * u ** 2 + 3 * cy * t ** 2 * u + dy * t ** 3
      assert.ok(x >= 0 && x <= 752 && y >= 0 && y <= 247)
      assert.ok(
        !labels.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h),
        'nameplate covers ' + d,
      )
    }
  }
})
