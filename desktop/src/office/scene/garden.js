import { base, box, group, noise, tint, pi, sin, cos, beam, ink, iron } from './kit.js'
const r = noise(22455)
const shades = [
  [0x294533, 0x3d632f, 0x608431, 0x87a83c, 0xb0be44, 0xe1d94d],
  [0x183f42, 0x28614b, 0x448753, 0x67aa71, 0x9ac778, 0xc2d677],
  [0x264535, 0x4b672c, 0x74872a, 0xa1a933, 0xb6ce41, 0xe0e35a],
  [0x214737, 0x346147, 0x558843, 0x6f9b35, 0x93b946, 0xc7d85a],
]
export function leaves(g, x, y, z, radius, amount, scheme = 0, hh = 1) {
  const p = shades[scheme % 4]
  for (let i = 0; i < amount; i++) {
    const ax = r(-1, 1),
      az = r(-1, 1),
      ay = r(-0.82, 0.95)
    if (ax * ax + ay * ay + az * az > 1.13) continue
    const d = radius * r(0.28, 0.61)
    const vibrance = Math.max(0, Math.min(5, Math.round(2.5 + ay * 2.22 + r(-1.2, 1.3))))
    const w = r(0.72, 1.19)
    box(
      g,
      p[vibrance],
      x + ax * radius,
      y + ay * radius * hh,
      z + az * radius,
      d * w,
      d * r(0.62, 1.04),
      d,
      6,
    )
  }
  box(g, p[2], x, y, z, radius * 1.22, radius * 1.22 * hh, radius * 1.22, 6)
}
export function vine(g, x, y, z, len, k = 1, scheme = 0) {
  const p = shades[scheme % 4]
  for (let i = 0; i < len; i++) {
    let xy = x + k * 0.085 * sin(i * 0.72),
      zz = z + k * 0.04 * cos(i * 0.52)
    box(g, p[1], xy, y - k * 0.114 * i, zz, k * 0.063, k * 0.16, k * 0.063, 6)
    for (const s of [-1, 1]) {
      if (r() > 0.72) continue
      const d = r(0.07, 0.177) * k
      box(
        g,
        p[r.i(1, 5)],
        xy + s * d * 0.54,
        y - k * 0.114 * i - r(0, 0.042),
        zz + r(-0.01, 0.069),
        d,
        d * 1.3,
        d * 0.93,
        6,
      )
    }
  }
}
export function flower(g, x, y, z, h, k = 1, tone = 'white', angle = 0) {
  const tones = {
    white: [0xfff8df, 0xffedce, 0xffce46],
    rose: [0xffb1ad, 0xf86e80, 0xfced87],
    sun: [0xffc72f, 0xff9b12, 0x683b22],
  }
  const [a, b, c] = tones[tone]
  const f = group(g, x, y, z, angle)
  base(f, 0x70923b, 0, 0, 0, 0.027 * k, h, 0.027 * k)
  box(f, 0x789a38, 0.06 * k, h * 0.56, 0, 0.145 * k, 0.046 * k, 0.07 * k, 6, 0, 0, 0, 0.41)
  const d = 0.088 * k
  const head = group(f, 0, h, 0)
  head.rotation.x = r(-0.45, 0.03)
  box(head, b, 0, 0, 0, d * 2.1, d * 2.1, d * 0.8)
  for (let i = 0; i < 4; i++) {
    box(
      head,
      r() > 0.36 ? a : b,
      Math.round(cos((i * pi) / 2)) * d,
      Math.round(sin((i * pi) / 2)) * d,
      0.01,
      d * 1.18,
      d * 1.18,
      d,
    )
  }
  box(head, c, 0, 0, d * 0.68, d * 1.13, d * 1.13, d * 0.66, 0, 0.14)
}
export function pot(g, x, y, z, size = 0.54, h = 1.2, scheme = 0, c = 0xd4ac8e, blooms) {
  const o = group(g, x, y, z),
    k = size
  base(o, tint(c, 0.78), 0, 0, 0, k * 0.86, k * 0.072, k * 0.86)
  base(o, c, 0, k * 0.072, 0, k, k * 0.91, k, 3)
  base(o, tint(c, 1.08), 0, k * 0.94, 0, k * 1.05, k * 0.105, k * 1.05)
  base(o, 0x514435, 0, k * 1.04, 0, k * 0.87, k * 0.02, k * 0.87)
  if (blooms) {
    leaves(o, 0, k * 1.21, 0, k * 0.54, 46, scheme, 0.73)
    for (let i = 0; i < 7; i++)
      flower(
        o,
        r(-0.31, 0.31) * k,
        k * 1.13,
        r(-0.32, 0.31) * k,
        r(0.28, 0.63) * h,
        k * 1.25,
        blooms,
        r(-1.26, 0.43),
      )
  } else {
    const H = Math.max(h - k * 1.04, k * 0.52)
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4,
        d = r(0.12, 0.52) * k,
        top = H * (i === 0 ? 1 : r(0.46, 0.86))
      const xx = sin(a) * d,
        zz = cos(a) * d
      beam(o, 0x685832, [0, k, 0], [xx, k + top, zz], k * 0.065)
      leaves(o, xx, k + top, zz, k * r(0.36, 0.63), 34, i % 2 && scheme < 2 ? scheme + 2 : scheme, 1.16)
    }
  }
}
export function flowersill(g, x, y, z, len, style = 0, w = 0.69) {
  const o = group(g, x, y, z)
  base(o, 0x674837, 0, 0.0, 0, len, 0.36, w, 1)
  for (let i = 0; i < 3; i++)
    box(o, [0xbd6432, 0xd87838, 0xe7954b][i], 0, 0.07 + 0.118 * i, w * 0.5, len, 0.102, 0.045, 1)
  box(o, 0x513c34, 0, 0.37, 0, len + 0.02, 0.065, w + 0.05)
  for (let i = 0; i < Math.floor(len / 0.68); i++) {
    const pos = -len * 0.48 + 0.32 + i * 0.68,
      d = r(0.348, 0.5)
    leaves(o, pos, 0.53, r(-0.1, 0.1), d, 52, (i + style) % 4, r(0.8, 1.2))
    if (i % 3 !== 1) vine(o, pos, 0.6, w * 0.5 + 0.13, r.i(6, 19), r(0.84, 1.21), (i + style) % 4)
    if (style >= 0 && i % 4 < 3) {
      let tone = style === 2 ? (i === 0 ? 'white' : 'rose') : style === 1 ? 'sun' : 'white'
      for (let j = 0; j < 5; j++)
        flower(o, pos + r(-0.29, 0.27), 0.56, r(-0.22, 0.23), r(0.37, 0.74), r(0.86, 1.22), tone, r(-1, 0.55))
    }
  }
}
export function crown(g) {
  // Creepers cross the steel roof truss, always clear of the sign.
  for (const [x, h, z, q] of [
    [-9.48, 4.41, -5.47, 5],
    [-5.42, 5.19, -5.55, 7],
    [8.76, 4.57, -5.28, 6],
    [9.4, 4.32, -1.03, 4],
  ]) {
    for (let k = 0; k < q; k++) {
      const px = x + k * 0.264 - 0.45
      leaves(g, px, h + 0.13 * sin(k * 0.736), z, r(0.24, 0.41), 47, k % 3, 0.85)
      if (k % 4 !== 1) vine(g, px, h, z + 0.255, r.i(5, 17), r(0.68, 1.1), k % 4)
    }
  }
  flowersill(g, -7.334, 0.102, 6.987, 4.502, 1)
  flowersill(g, -1.013, 0.052, 6.983, 2.184, 0)
  flowersill(g, 2.68, 0.08, 6.974, 3.87, 0)
  flowersill(g, 7.08, 0.09, 6.975, 5.0, 2)
  for (const [x, z, size, scheme] of [
    [-9.68, 5.248, 0.49, 0],
    [-9.66, 5.81, 0.45, 2],
    [-9.62, 6.22, 0.43, 0],
    [-8.66, 7.335, 0.44, 2],
    [-7.83, 7.342, 0.36, 2],
    [-1.03, 7.299, 0.435, 0],
    [1.145, 7.335, 0.485, 1],
    [1.753, 7.349, 0.494, 1],
    [2.435, 7.352, 0.446, 1],
    [5.05, 7.282, 0.444, 0],
    [8.83, 7.308, 0.436, 1],
  ]) {
    leaves(g, x, 0.734, z, size, 66, scheme, 1)
    const side = x < -9.5
    for (let j = 0; j < 3; j++)
      vine(
        g,
        x + (side ? -0.32 : r(-0.25, 0.28)),
        0.871,
        z + (side ? r(-0.31, 0.29) : 0.22),
        r.i(6, 18),
        r(0.68, 1.07),
        scheme,
      )
  }
  for (const x of [-9.48, -6.06, -4.98, 8.826, 9.26]) {
    const h = x < -8.5 || x > 8 ? 4.36 : 5.25
    vine(g, x, h, -5.166, r.i(15, 21), 1.14, 0)
    vine(g, x + 0.22, h, -5.324, r.i(7, 14), 0.99, 1)
  }
  // Ivy trailing from the old station's overhead line gantry.
  const arbor = group(g, 0.094, 0, -12.653)
  for (const x of [-0.795, 1.414]) {
    base(arbor, 0x50494a, x, -5, 0, 0.147, 10.502, 0.183, 4)
    base(arbor, iron, x, 1.181, 0, 0.206, 3.74, 0.241, 4)
    beam(arbor, ink, [x, 4.554, 0], [x + 0.55, 5.191, 0], 0.098, 0.1, 4)
    for (let j = 0; j < 3; j++)
      leaves(arbor, x + r(-0.155, 0.146), 3.38 + j * 0.436, 0.12, r(0.254, 0.331), 29, j === 0 ? 3 : 0, 1.27)
  }
  box(arbor, iron, 0.22, 5.35, 0, 3.69, 0.194, 0.28, 4)
  for (let j = 0; j < 10; j++) {
    const x = -1.244 + j * 0.311
    leaves(arbor, x, 5.224 + r(-0.171, 0.112), 0.063, r(0.298, 0.492), 57, 1 + (j % 2) * 2, 1.21)
    vine(arbor, x, 5.197, 0.242, r.i(14, 26), 1.182, 1 + 2 * (j % 2))
  }
  /** @type {[number, string, number][]} */
  const beds = [
    [-7.86, 'sun', 8],
    [4.023, 'white', 7],
    [6.91, 'rose', 14],
    [8.187, 'rose', 10],
  ]
  for (const [x, tone, count] of beds) {
    for (let j = 0; j < count; j++) {
      const dx = r(-0.628, 0.565),
        dz = r(-0.167, 0.286)
      flower(
        g,
        x + dx,
        0.629,
        7.008 + dz,
        r(0.485, 0.834) - 0.16 * Math.abs(dx),
        r(1.16, 1.513),
        tone,
        r(-0.856, 0.22),
      )
    }
  }
}
