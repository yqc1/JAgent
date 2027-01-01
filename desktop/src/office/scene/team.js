import { T, box, beam, group, joint, pi, mix, clamp, smooth, sin, cos, milk, teal, type } from './kit.js'
import { person } from './cast.js'
function book(torso) {
  const v = joint(torso, 0, 0.343, 0.585)
  for (let s of [-1, 1]) {
    const p = group(v, 0.185 * s, 0, 0.041, s * 0.261)
    box(p, 0x305d3b, 0, 0, 0, 0.368, 0.482, 0.058)
    box(p, 0xffebc1, 0, 0.003, -0.044, 0.343, 0.435, 0.069)
    for (let i = -2; i <= 2; i++) box(p, 0x9b7b4b, 0, i * 0.054, -0.083, 0.249, 0.011, 0.015)
    box(p, 0xc8b86b, 0, 0.091, 0.033, 0.178, 0.021, 0.018)
  }
  box(v, teal, 0, -0.023, 0.078, 0.072, 0.421, 0.055)
  const page = joint(v, 0, 0, 0.027)
  box(page, 0xffefc9, 0.174, 0, 0, 0.349, 0.436, 0.012)
  return { v, page }
}
function shipment(root) {
  const parcel = joint(root),
    message = joint(parcel, 0, 0.495, 0)
  box(parcel, 0xdf8a40, 0, 0, 0, 0.888, 0.693, 0.661, 5)
  box(parcel, 0xf2ad60, 0, 0.014, 0.333, 0.885, 0.646, 0.032)
  box(parcel, 0xffd092, 0, 0.35, 0, 0.18, 0.029, 0.662)
  box(parcel, 0xffd990, 0, 0.278, 0.345, 0.187, 0.152, 0.042)
  box(parcel, 0x85411d, -0.237, 0.36, 0, 0.338, 0.014, 0.04)
  type(parcel, '>', 0, -0.04, 0.373, 0.074, 0x3a241a, 0.026)
  box(parcel, 0xffdf9e, -0.443, -0.024, 0.018, 0.027, 0.284, 0.339)
  for (let k = -2; k <= 2; k++)
    box(parcel, 0x794426, -0.461, -0.02, 0.03 + k * 0.041, 0.017, 0.194, k === -1 ? 0.04 : 0.021)
  box(message, 0xff9518, 0, 0.05, 0, 0.548, 0.354, 0.088, 0, 1)
  box(message, 0xffec8a, 0, 0.056, 0.056, 0.49, 0.288, 0.039, 0, 1.34)
  for (let s of [-1, 1])
    beam(message, 0xe45a0b, [0.241 * s, 0.178, 0.086], [0, -0.014, 0.086], 0.044, 0.024, 0, 0.81)
  return { parcel, message }
}
function walk(p, distance, strength) {
  // At full stride, travel during the planted phase equals the foot sweep.
  const phase = distance / 1.954
  const f = phase - Math.floor(phase),
    sine = sin(phase * 2 * pi)
  const stride = (leg, shift) => {
    const q = (f + shift) % 1,
      contact = 0.437,
      travel = 0.854
    let reach,
      lift = 0,
      tilt = 0
    if (q < contact) reach = (0.5 - q / contact) * travel
    else {
      let a = (q - contact) / (1 - contact)
      reach = (smooth(0, 1, a) - 0.5) * travel - 0.083 * sin(a * 2 * pi)
      lift = 0.31 * Math.pow(sin(pi * a), 1.11)
      tilt = 0.8 * sin(a * pi) - 0.394 * smooth(0.62, 0.95, a)
    }
    const dz = reach * strength,
      dh = p.hips.position.y - 0.16 - lift * strength
    const dist = Math.hypot(dz, dh)
    const half = Math.acos(clamp(dist / 0.829, -1, 1))
    const a = -Math.atan2(dz, dh) - half
    leg.pose(a, half * 2, tilt * strength)
  }
  p.hips.position.y = mix(0.948, 0.902 - 0.043 * cos(phase * 4 * pi + 0.232), strength)
  stride(p.L, 0)
  stride(p.R, 0.5)
  p.hips.rotation.z = 0.027 * sine * strength
  p.hips.rotation.y = 0.049 * cos(phase * 2 * pi) * strength
  return cos(phase * 2 * pi)
}
function messenger(p, delivery) {
  const { model, torso, left, right, head } = p,
    { parcel, message } = delivery
  const held = joint(torso, 0, 0.226, 0.757, -0.785),
    source = new T.Vector3(),
    rot = new T.Quaternion()
  const table = new T.Vector3(4.177, 1.438, 3.037),
    rest = new T.Quaternion().setFromEuler(new T.Euler(0, -0.78, 0))
  // Route the parcel around the left-most display before it crosses the desk.
  const cornerPath = new T.CatmullRomCurve3(
    [
      [1.75, 1.071],
      [2.148, 1.164],
      [2.381, 1.667],
      [2.489, 2.318],
      [2.655, 2.667],
      [3.039, 2.786],
    ].map(([x, z]) => new T.Vector3(x, 0, z)),
  )
  const onPath = new T.Vector3()
  function easeMotion(x, k) {
    const m = 1 / (1 - k)
    if (x < k) return (m * x * x) / (2 * k)
    if (x > 1 - k) return 1 - (m * (1 - x) * (1 - x)) / (2 * k)
    return m * (x - k / 2)
  }
  return (t) => {
    let leave = easeMotion(clamp((t - 0.39) / 5.75), 0.107),
      back = easeMotion(clamp((t - 8.77) / 6.52), 0.135)
    const f = leave - back
    let along = f * 11.626
    const face = smooth(0, 0.56, t),
      turn = smooth(7.988, 9.09, t),
      reset = smooth(15.11, 16.2, t),
      collect = smooth(18.32, 19.82, t)
    let x = -7.23 + along,
      z = 1.071
    if (along < 0.94) z -= 0.262 * (1 - smooth(0, 0.94, along))
    if (along > 8.98) {
      cornerPath.getPointAt(clamp((along - 8.98) / (11.626 - 8.98)), onPath)
      x = onPath.x
      z = onPath.z
    }
    const run =
      smooth(0.28, 0.94, t) * (1 - smooth(5.58, 6.21, t)) +
      smooth(8.61, 9.44, t) * (1 - smooth(14.73, 15.32, t))
    const gait = walk(p, 11.626 * (leave + back), run)
    const corner = smooth(8.76, 10.25, along)
    const bend = smooth(8.67, 10, along) * (1 - smooth(10.7, 11.638, along))
    const toDesk = pi * 0.5 - 0.348 * corner - 1.052 * bend
    const fromDesk = toDesk - pi - 0.16 * corner
    model.position.set(x, 0, z)
    model.rotation.y =
      mix(0.98, toDesk, face) + (fromDesk - toDesk) * turn + (-2.54 - fromDesk) * reset + 3.52 * collect
    const hold = 1 - smooth(6.47, 7.35, t) + smooth(18.65, 19.46, t)
    const offer = 0.089 * smooth(5.82, 6.59, t) * (1 - smooth(6.81, 7.26, t))
    const lift =
      0.414 * smooth(5.045, 5.774, t) * (1 - smooth(6.07, 6.88, t) * 0.25) * (1 - smooth(6.47, 7.35, t))
    torso.rotation.y = mix(0.23, -0.788 * (1 - corner) + 0.013, hold) + gait * run * 0.038
    torso.rotation.x = 0.046 + 0.129 * run * (1 - corner * hold) + offer
    head.rotation.y = -0.428 + 0.078 * sin((t * pi * 6) / 10) + 0.176 * corner
    head.rotation.x = -0.082 - run * 0.085 + 0.082 * cos((t * pi * 8) / 10)
    for (let s of [-1, 1]) {
      const a = s === -1 ? left : right
      const phase = s * gait * run
      a(
        mix(s * 0.397, s * 0.368, hold),
        mix(-0.085 + 0.247 * Math.abs(phase), 0.235 + offer + lift, hold),
        mix(0.245 + phase * 0.435, 0.565 + s * 0.158 + offer, hold),
      )
    }
    held.position.set(0.04, 0.252 + offer + lift, 0.763 + offer)
    held.rotation.y = -0.181 - 0.174 * corner - model.rotation.y - torso.rotation.y
    held.getWorldPosition(source)
    held.getWorldQuaternion(rot)
    const give = smooth(6.26, 6.993, t)
    parcel.position.copy(source).lerp(table, give)
    parcel.position.y += sin(give * pi) * 0.079
    parcel.quaternion.copy(rot).slerp(rest, give)
    if (t >= 18.4) {
      parcel.position.copy(source)
      parcel.quaternion.copy(rot)
    }
    const shrink = 1 - smooth(16.31, 17.08, t) + smooth(18.5, 19.32, t)
    parcel.scale.setScalar(Math.max(0.0001, shrink))
    parcel.visible = shrink > 0.003
    message.position.y = 0.511 + 0.031 * cos((t * pi * 13) / 10)
    message.scale.setScalar(Math.max(0.0001, 1 - smooth(7.14, 7.92, t) + smooth(18.5, 19.5, t)))
    message.visible = message.scale.x > 0.01
  }
}
export function team(root) {
  const pack = person(root, 0, -6.706, 0, -2.188, 1.203)
  const courier = person(root, 1, -7.21, 0, 0.956, 0.97)
  const ops = person(root, 2, 6.015, 0, -3.228, -2.064)
  const plan = person(root, 3, 7.945, 0, -1.47, 0.962)
  const lead = person(root, 4, 6.197, 0, 3.102, -0.087, true)
  const old = person(root, 5, -4.118, -0.755, 3.437, 0.101, true)
  const people = [pack, courier, ops, plan, lead, old]
  const reading = book(old.torso)
  const delivery = shipment(root),
    carry = messenger(courier, delivery)
  const tablet = group(ops.torso, -0.052, 0.414, 0.591, 0.082)
  tablet.rotation.x = 0.703
  box(tablet, 0x172538, 0, 0, 0, 0.684, 0.433, 0.045)
  box(tablet, 0x4db8cd, 0, 0, -0.029, 0.609, 0.377, 0.028, 0, 0.849)
  const note = group(pack.torso, 0.19, 0.317, 0.493, -0.222)
  note.rotation.x = 0.612
  box(note, milk, 0, 0, 0, 0.38, 0.452, 0.024)
  box(note, 0x34916d, 0, 0.166, -0.019, 0.291, 0.08, 0.03)
  // Ambient time moves the world. Only a recorded handoff moves the courier.
  const tick = (t, trip, states) => {
    for (const a of people) {
      a.torso.rotation.x = 0
      a.breathe(t)
    }
    const alert = smooth(4.44, 6.35, trip) * (1 - smooth(9.99, 11.72, trip))
    carry(trip)
    pack.head.rotation.y =
      -0.588 - 0.416 * smooth(0.03, 0.75, t) * (1 - smooth(2.57, 3.65, t)) + 0.061 * cos((t * pi * 6) / 10)
    pack.head.rotation.x = 0.065 + 0.074 * sin((t * pi * 8) / 10)
    pack.torso.rotation.y = 0.118 + 0.037 * cos((t * pi * 4) / 10)
    pack.left(-0.179, 0.208 + 0.027 * sin((t * pi * 19) / 10), 0.694, -0.09)
    pack.right(0.345, 0.291, 0.475)
    ops.head.rotation.x = 0.139 + 0.102 * sin((t * pi * 5) / 10)
    ops.head.rotation.y = 0.465 + 0.188 * cos((t * pi * 3) / 10) - alert * 0.301
    ops.torso.rotation.y = -0.085 + 0.049 * cos((t * pi * 5) / 10)
    ops.left(-0.366, 0.294, 0.504)
    ops.right(
      0.253 + 0.038 * cos((t * pi * 9) / 10),
      0.37 + 0.115 * sin((t * pi * 10) / 10),
      0.464 - Math.sin((t * pi * 35) / 10) * 0.033,
    )
    const pointing = states[3] === 'active' ? 1 : alert
    plan.head.rotation.y = -0.697 + 0.268 * pointing + 0.096 * sin((t * pi * 3) / 10)
    plan.head.rotation.x = -0.048 + 0.08 * cos((t * pi * 7) / 10)
    plan.torso.rotation.y = 0.032 + 0.102 * pointing
    plan.left(0.166, 0.287, 0.387)
    plan.right(0.009 + 0.352 * pointing, 0.85 - 0.068 * pointing, 0.399 + 0.396 * pointing)
    const reach = smooth(5.774, 6.759, trip) * (1 - smooth(7.34, 8.116, trip))
    lead.head.rotation.y = -0.115 - 0.666 * alert + 0.17 * sin((t * pi * 4) / 10)
    lead.head.rotation.x = 0.014 + 0.065 * sin((t * pi * 10) / 10)
    lead.torso.rotation.y = -0.199 * alert
    lead.left(
      -0.277 - reach * 0.456,
      0.286 + reach * 0.293 + 0.025 * sin((t * pi * 35) / 10),
      0.732 - reach * 0.358,
    )
    const chin = 1 - smooth(6.708, 7.623, trip) + smooth(12.463, 13.86, trip)
    lead.right(
      mix(0.297, 0.189, chin),
      mix(0.29 + 0.031 * cos((t * pi * 30) / 10), 0.863, chin),
      mix(0.716, 0.394, chin),
    )
    old.head.rotation.y = -0.066 + 0.119 * sin((t * pi * 3) / 10)
    old.head.rotation.x = 0.204 + 0.043 * cos((t * pi * 8) / 10)
    old.torso.rotation.x = -0.086
    const page = (t + 1.422) % 5
    const turn = smooth(3.866, 4.76, page)
    reading.page.rotation.y = 0.186 + (pi - 0.379) * turn
    reading.v.rotation.x = 0.2 + sin((t * pi * 5) / 10) * 0.037
    old.left(-0.354, 0.318, 0.556)
    old.right(0.335 - 0.307 * sin(turn * pi), 0.328 + 0.2 * sin(turn * pi), 0.556)
    for (const a of people) {
      const status = states[a.id]
      if (status === 'waiting' || status === 'review' || status === 'failed' || status === 'stale') {
        a.head.rotation.y = -a.model.rotation.y * 0.45
        a.right(0.65 + 0.04 * sin(2 * t), 1.08, 0.23, 0.12)
      } else if (status === 'active') {
        a.head.rotation.x += 0.055 + 0.04 * sin(3 * t)
        if (a === lead && !reach) a.right(0.27, 0.24 + 0.035 * cos(15 * t), 0.72)
      } else if (status === 'paused' || status === 'blocked' || status === 'stopped') {
        a.head.rotation.x = 0.23
        a.torso.rotation.x = 0.03
      }
    }
  }
  return { tick, people, delivery }
}
