import { T, group, joint, box, beam, noise, clamp, smooth, tint, pi, sin, cos, ink, milk } from './kit.js'
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const skinTones = [0xf0ae77, 0xffbc87, 0xe4a069, 0xffbd8f, 0xffb47d, 0xeead76]
const jacket = [0x356339, 0xf86919, 0x242838, 0xe8d4bc, 0xf4d5ac, 0x86533b]
const hair = [0x291b1b, 0x321e1c, 0x251a1c, 0x482924, 0x24181b, 0x625352]
const down = V(0, -1, 0)
const skinDetail = (id, k) => tint(skinTones[id], k)
function glasses(g, big) {
  const c = 0x201a22,
    scale = big ? 1 : 0.89
  for (const s of [-1, 1]) {
    for (const d of [-1, 1]) {
      box(g, c, s * 0.196, 0.311 + d * 0.114 * scale, 0.352, 0.307 * scale, 0.035, 0.051)
      box(g, c, s * 0.196 + d * 0.14 * scale, 0.313, 0.354, 0.035, 0.249 * scale, 0.053)
    }
    box(g, c, s * 0.367, 0.366, 0.15, 0.036, 0.039, 0.391)
    box(g, 0xffe3af, s * 0.196 - 0.063, 0.386, 0.38, 0.069, 0.016, 0.012, 0, 0.2)
  }
  box(g, c, 0, 0.347, 0.352, 0.142, 0.034, 0.05)
}
function face(g, id) {
  const skin = skinTones[id],
    c = hair[id],
    r = noise(129 + id * 23)
  box(g, skin, 0, 0.359, 0, 0.723, 0.6, 0.63, 5)
  box(g, skin, 0, 0.082, 0.05, 0.581, 0.139, 0.528, 5)
  box(g, skinDetail(id, 0.95), 0, 0.113, 0.109, 0.69, 0.103, 0.262, 5)
  box(g, skinDetail(id, 1.026), 0, 0.221, 0.332, 0.086, 0.068, 0.058)
  const lids = joint(g, 0, 0.301, 0.311)
  for (const s of [-1, 1]) {
    box(g, skinDetail(id, 0.909), s * 0.381, 0.228, 0.006, 0.101, 0.164, 0.134)
    box(g, 0xd37e4b, s * 0.411, 0.225, 0.061, 0.058, 0.074, 0.049)
    box(lids, 0x20171c, s * 0.175, 0.013, 0.031, 0.078, 0.136, 0.045)
    box(lids, milk, s * 0.175 - 0.009, 0.048, 0.059, 0.032, 0.036, 0.016, 0, 0.34)
    box(
      g,
      0x513026,
      s * 0.181,
      id === 5 ? 0.459 : 0.42,
      0.322,
      0.135,
      0.038,
      0.026,
      5,
      0,
      0,
      0,
      s * (id === 3 ? 0.135 : 0.018),
    )
    box(g, id === 1 || id === 3 ? 0xf18a60 : 0xdf8853, s * 0.237, 0.177, 0.318, 0.119, 0.042, 0.019)
    if (id === 1 || id === 3) box(g, 0xffc74c, s * 0.387, 0.123, 0.052, 0.048, 0.062, 0.058, 4, 0.5)
  }
  box(g, 0x9c4e3b, 0, 0.115, 0.321, 0.108, 0.024, 0.019)
  if (id === 1 || id === 4) box(g, 0xac5841, 0.062, 0.129, 0.322, 0.037, 0.026, 0.024)
  if (id === 0 || id === 5 || id === 2) glasses(g, id !== 2)
  if (id === 5) {
    box(g, skinDetail(id, 1.019), 0, 0.657, -0.03, 0.615, 0.145, 0.537)
    box(g, 0x685154, 0, 0.371, -0.298, 0.757, 0.429, 0.174, 5)
    for (let s of [-1, 1]) {
      box(g, 0x473d43, 0.355 * s, 0.444, -0.095, 0.104, 0.313, 0.433)
      box(g, 0x796767, 0.388 * s, 0.539, -0.122, 0.092, 0.146, 0.414)
      box(g, 0xa18676, 0.389 * s, 0.55, 0.131, 0.067, 0.186, 0.079)
      box(g, 0x756259, 0.396 * s, 0.265, 0.088, 0.062, 0.111, 0.098)
      box(g, 0x654841, 0.072 * s, 0.175, 0.329, 0.114, 0.057, 0.052)
    }
    return lids
  }
  const long = id === 1 || id === 3
  box(g, c, 0, 0.678, -0.04, 0.817, 0.248, 0.773, 5)
  box(g, c, 0, 0.397, -0.295, 0.788, 0.529, 0.258, 5)
  const crown = group(g, 0, 0.836, -0.044)
  for (let i = -2; i <= 2; i++)
    for (let j = -2; j <= 2; j++) {
      if (Math.abs(i) + Math.abs(j) > 3.3 && r() > 0.45) continue
      const high = 0.052 + r(0.0, 0.079) + 0.023 * (2 - Math.abs(i))
      box(
        crown,
        tint(c, r(0.93, 1.19)),
        i * 0.157,
        -0.062 + high * 0.5,
        j * 0.143,
        0.159,
        0.111 + high,
        0.149,
        5,
      )
    }
  for (let k = -4; k < 5; k++) {
    const styles = [
      [0.23, 0.11, 0.02, 0.116, 0.14, 0.063, 0.075, 0.127, 0.162],
      [0.143, 0.098, 0.035, 0.112, 0.144, 0.041, 0.013, 0.08, 0.217],
      [0.148, 0.084, 0.015, 0.044, 0.111, 0.095, 0.059, 0.117, 0.197],
      [0.192, 0.105, 0.016, 0.06, 0.087, 0.029, 0.105, 0.113, 0.167],
      [0.244, 0.106, 0.033, 0.029, 0.1, 0.125, 0.067, 0.062, 0.209],
    ]
    const fringe = styles[id][k + 4]
    const h = fringe + r(-0.012, 0.019)
    box(g, tint(c, r(0.87, 1.18)), k * 0.094, 0.636 - h * 0.5, 0.335, 0.099, h + 0.096, r(0.105, 0.148), 5)
    box(
      g,
      tint(c, r(0.99, 1.52)),
      k * 0.091,
      0.712 + r(-0.03, 0.035),
      0.331,
      0.118,
      0.122,
      r(0.134, 0.178),
      5,
    )
  }
  for (const s of [-1, 1]) {
    for (let k = -3; k <= 2; k++) {
      const h = (k === 2 ? 0.282 : k === 1 ? 0.251 : long ? 0.59 : 0.276) + r(-0.045, 0.112)
      box(g, tint(c, r(0.86, 1.23)), s * 0.384, 0.701 - h / 2, k * 0.118, 0.14, h, 0.138, 5)
      box(g, tint(c, r(1.11, 1.47)), s * 0.408, 0.68 + r(-0.025, 0.071), k * 0.118, 0.111, 0.138, 0.134, 5)
    }
    box(g, c, 0.358 * s, 0.409, 0.24, 0.109, 0.221, 0.121, 5)
    for (let j = 0; j < 5; j++) {
      const xx = j * 0.085 * s
      box(g, tint(c, r(0.94, 1.25)), xx, long ? 0.284 : 0.416, -0.383, 0.114, long ? 0.557 : 0.401, 0.155, 5)
    }
    if (id === 1) {
      box(g, 0xffac0c, s * 0.457, 0.524, 0.085, 0.035, 0.109, 0.172, 4, 0.23)
      box(g, c, s * 0.48, 0.523, 0.083, 0.02, 0.052, 0.085)
      for (let j = 0; j < 3; j++)
        box(g, c, 0.39 * s, 0.15, -0.325 + 0.096 * j, 0.152, r(0.255, 0.43), 0.146, 5, 0, 0, 0, s * 0.17)
    }
  }
  if (id === 3) {
    box(g, 0xf49b2b, 0, 0.802, -0.489, 0.273, 0.247, 0.18, 4)
    for (let j = 0; j < 8; j++) {
      let a = (j * pi) / 4
      box(
        g,
        tint(c, r(0.89, 1.21)),
        cos(a) * 0.152,
        0.656 + sin(a) * 0.163,
        -0.67,
        0.143,
        0.47,
        0.164,
        5,
        0,
        -0.31,
        cos(a) * 0.28,
        0,
      )
      box(g, c, cos(a) * 0.201, 0.394 + sin(a) * 0.148, -0.821, 0.136, 0.303, 0.213, 5)
    }
  }
  if (id === 2) {
    for (let s of [-1, 1]) {
      box(g, 0x19273c, 0.454 * s, 0.327, 0.02, 0.084, 0.264, 0.204, 4)
      box(g, 0x5484a3, 0.504 * s, 0.322, 0.02, 0.023, 0.145, 0.114, 4)
      box(g, 0x1b323f, 0.453 * s, 0.574, 0.022, 0.076, 0.38, 0.081, 4)
      box(g, 0xbc7745, 0.442 * s, 0.75, 0.029, 0.059, 0.11, 0.087, 4)
    }
    beam(g, ink, [0.493, 0.275, 0.022], [0.276, 0.163, 0.434], 0.034)
  }
  if (id === 1) {
    for (const [x, y, z, w, h, d] of [
      [-0.12, 0.871, 0.2, 0.26, 0.169, 0.228],
      [-0.336, 0.702, 0.27, 0.19, 0.187, 0.193],
      [0.356, 0.725, 0.222, 0.187, 0.193, 0.216],
      [-0.329, 0.333, -0.416, 0.19, 0.45, 0.207],
      [0.336, 0.226, -0.36, 0.233, 0.239, 0.228],
    ]) {
      box(g, tint(c, 1.193), x, y, z, w, h, d, 5)
    }
  }
  if (id === 2 || id === 4) {
    for (let j = 0; j < 5; j++)
      box(
        g,
        c,
        0.182 - j * 0.112,
        0.833 + r(0.0, 0.076),
        0.143,
        0.126,
        0.11,
        0.269,
        5,
        0,
        -0.31,
        -0.206,
        0.21,
      )
  }
  return lids
}
function jacketModel(g, id) {
  const c = jacket[id],
    skin = skinTones[id]
  box(g, c, 0, 0.334, 0, 0.614, 0.666, 0.421, 5)
  box(g, tint(c, 0.843), 0, 0.068, 0, 0.655, 0.098, 0.446, 5)
  box(g, skin, 0, 0.74, 0.015, 0.279, 0.24, 0.263, 5)
  box(g, id === 4 ? milk : tint(c, 1.21), 0, 0.665, -0.014, 0.481, 0.076, 0.371, 5)
  box(g, id === 1 ? 0xffb765 : 0xf5e6ce, 0, 0.591, 0.222, 0.218, 0.178, 0.041, 5)
  for (const side of [-1, 1]) {
    box(g, tint(c, 1.06), side * 0.246, 0.535, 0, 0.225, 0.231, 0.419, 5)
    box(g, tint(c, 0.936), side * 0.184, 0.22, 0.222, 0.169, 0.075, 0.034, 5)
  }
  if (id === 4 || id === 3) {
    box(g, id === 4 ? 0x226272 : 0x634b43, 0, 0.365, 0.234, 0.188, 0.553, 0.056)
    if (id === 4) box(g, ink, 0, 0.4, 0.272, 0.061, 0.444, 0.031)
    for (let j = 0; j < 5; j++)
      for (const side of [-1, 1])
        box(
          g,
          id === 4 ? 0xfff0d6 : 0xe0c39e,
          side * (0.154 - 0.019 * j),
          0.618 - j * 0.077,
          0.263,
          0.083,
          0.093,
          0.041,
          5,
        )
    if (id === 3) box(g, 0x3e3035, 0, 0.081, 0.005, 0.648, 0.158, 0.45)
  } else if (id === 1) {
    box(g, 0xff8d23, 0, 0.628, -0.235, 0.62, 0.156, 0.208, 5)
    box(g, 0xaf370f, 0.028, 0.316, 0.218, 0.035, 0.552, 0.03)
    const bag = group(g, -0.05, 0.266, -0.332, 0.014)
    bag.rotation.z = -0.128
    box(bag, 0x633622, 0, 0, 0, 0.536, 0.446, 0.248, 5)
    box(bag, 0xbc7842, 0, 0.037, -0.133, 0.437, 0.257, 0.069, 3)
    box(bag, 0xffcd77, 0.06, 0.054, -0.176, 0.112, 0.07, 0.045, 4)
    for (let s of [-1, 1]) box(bag, 0xd99e5c, 0.278 * s, 0.018, 0, 0.072, 0.283, 0.202, 5)
    beam(g, 0x6f3524, [-0.294, 0.078, 0.235], [0.24, 0.659, 0.235], 0.075, 0.039)
  } else {
    box(g, tint(c, 0.738), 0, 0.333, 0.214, 0.048, 0.56, 0.025)
    for (let i = 0; i < 4; i++) box(g, 0xd4a778, 0, 0.194 + i * 0.113, 0.236, 0.035, 0.034, 0.015, 4)
    if (id === 0) box(g, 0xb2d596, 0.198, 0.426, 0.227, 0.116, 0.094, 0.026)
    if (id === 2) box(g, 0x39b9d7, 0.185, 0.482, 0.221, 0.076, 0.066, 0.015, 0, 0.84)
  }
}
function limb(g, pos, id, s) {
  const arm = joint(g, ...pos),
    forearm = joint(g),
    hand = joint(g)
  const c = jacket[id],
    skin = skinTones[id],
    short = id === 3 || id === 0
  box(arm, c, 0, -0.494, 0, 0.214, 1.085, 0.283, 5)
  box(forearm, short ? skin : tint(c, 0.95), 0, -0.49, 0, 0.2, 1.04, 0.244, 5)
  if (short) box(forearm, tint(c, 1.124), 0, -0.105, 0, 0.235, 0.24, 0.264, 5)
  box(forearm, id === 4 || id === 1 ? milk : tint(c, 0.814), 0, -0.871, 0, 0.218, 0.159, 0.236, 5)
  box(hand, skin, 0, -0.012, 0.003, 0.174, 0.171, 0.201, 5)
  box(hand, skinDetail(id, 0.95), -0.083 * s, 0.019, 0.032, 0.066, 0.087, 0.119)
  const p0 = arm.position,
    delta = V(),
    elbow = V(),
    along = V(),
    mid = V(),
    hint = V(),
    dir = V()
  function point(link, a, b) {
    dir.subVectors(b, a)
    link.position.copy(a)
    link.scale.y = dir.length()
    link.quaternion.setFromUnitVectors(down, dir.normalize())
  }
  return function move(x, y, z, flair = 0) {
    delta.set(x, y, z)
    along.subVectors(delta, p0)
    const d = along.length()
    along.normalize()
    hint.set(s * (0.33 + flair), -1, -0.25)
    hint.addScaledVector(along, -along.dot(hint)).normalize()
    mid.lerpVectors(p0, delta, 0.509)
    elbow.copy(mid).addScaledVector(hint, Math.sqrt(Math.max(0.018, 0.382 * 0.382 - 0.25 * d * d)))
    point(arm, p0, elbow)
    point(forearm, elbow, delta)
    hand.position.copy(delta)
    hand.rotation.x = clamp(-0.29 - z * 0.42, -0.89, 0)
  }
}
function leg(hips, s, id) {
  const x = 0.171 * s,
    pants = [0x413632, 0x453331, 0x272333, 0x423130, 0x354053, 0x484145][id],
    c = id === 1 ? 0xffedc6 : id === 0 ? 0x533e32 : 0x251e25
  const thigh = joint(hips, x, 0, 0),
    shin = joint(thigh, 0, -0.415, 0),
    foot = joint(shin, 0, -0.414, 0)
  box(thigh, pants, 0, -0.19, 0.002, 0.271, 0.515, 0.31, 5)
  box(shin, tint(pants, 1.08), 0, -0.186, 0, 0.254, 0.482, 0.278, 5)
  box(shin, id === 1 ? 0xefc998 : tint(pants, 0.83), 0, -0.362, 0, 0.245, 0.096, 0.243, 5)
  box(foot, c, 0, -0.035, 0.073, 0.275, 0.155, 0.425, 5)
  box(foot, id === 1 ? 0x4a3023 : 0x19191e, 0, -0.127, 0.081, 0.286, 0.066, 0.445)
  box(foot, tint(c, 1.03), 0, 0.048, 0.134, 0.248, 0.063, 0.14, 5)
  if (id === 1) box(foot, 0xd5823a, s * 0.123, 0.029, 0.011, 0.046, 0.076, 0.165)
  return {
    thigh,
    shin,
    foot,
    pose(a, b, c) {
      thigh.rotation.x = a
      shin.rotation.x = b
      foot.rotation.x = c - a - b
    },
  }
}
export function person(root, id, x, y, z, dir, sitting = false) {
  const model = joint(root, x, y, z, dir),
    hips = joint(model, 0, sitting ? 0.785 : 0.957, 0),
    torso = joint(hips)
  box(hips, 0x443330, 0, -0.028, 0, 0.591, 0.172, 0.367, 5)
  const L = leg(hips, -1, id),
    R = leg(hips, 1, id)
  jacketModel(torso, id)
  const head = joint(torso, 0, 0.779, 0.037)
  head.scale.setScalar(id === 1 ? 1.118 : 1.051)
  const lids = face(head, id)
  const left = limb(torso, [-0.378, 0.564, 0], id, -1),
    right = limb(torso, [0.378, 0.564, 0], id, 1)
  if (sitting) {
    L.pose(-1.493, 1.713, 0.071)
    R.pose(-1.455, 1.53, -0.09)
    L.shin.scale.y = 1.36
    R.shin.scale.y = 1.36
  } else {
    L.pose(-0.204, 0.437, 0)
    R.pose(-0.218, 0.38, 0.006)
  }
  const breathe = (t) => {
    let a = t + id * 1.659,
      blink = (t + id * 1.277) % (20 / (5 - (id % 2)))
    lids.scale.y = 0.054 + 0.946 * smooth(0.014, 0.093, Math.abs(blink - 0.095))
    head.position.y = 0.772 + sin((a * pi * 7) / 10) * 0.009
    head.rotation.z = 0.024 * sin((a * pi * 4) / 10)
    torso.scale.y = 1 + 0.008 * sin((a * pi * 7) / 10)
  }
  return { id, model, hips, torso, head, left, right, L, R, breathe }
}
