import {
  base,
  box,
  group,
  noise,
  tint,
  pi,
  sin,
  ink,
  iron,
  black,
  red,
  oak,
  dark,
  wood,
  mint,
  milk,
} from './kit.js'
import { leaves, flower } from './garden.js'
const r = noise(427)
export function carton(g, x, y, z, w = 0.64, h = 0.56, d = 0.53, mark = false) {
  const c = r.one([0xf0b570, 0xe99954, 0xe49c63, 0xd89150, 0xdda368])
  base(g, c, x, y, z, w, h, d, 5)
  box(g, 0x89431d, x, y + h, z, w * 0.012, 0.006, d)
  box(g, 0xffce8b, x, y + h + 0.005, z, w * 0.16, 0.012, d + 0.01)
  box(g, 0xf0c57f, x, y + h * 0.894, z + d / 2, w * 0.16, h * 0.21, 0.012)
  box(g, 0xecc999, x, y + h * 0.885, z - d / 2, w * 0.16, h * 0.23, 0.009)
  if (mark) {
    box(g, 0xffe5bb, x + w * 0.22, y + h * 0.42, z + d * 0.5 + 0.005, w * 0.37, h * 0.367, 0.012)
    for (let j = 0; j < 6; j++)
      box(
        g,
        0x513526,
        x + w * (0.105 + 0.039 * j),
        y + h * 0.424,
        z + d * 0.5 + 0.013,
        w * (j % 2 ? 0.02 : 0.03),
        h * 0.18,
        0.008,
      )
  }
}
export function books(g, x, y, z, n = 3, k = 0.5) {
  for (let j = 0; j < n; j++) {
    const f = group(g, x + r(-0.05, 0.05), y + j * k * 0.227, z + r(-0.041, 0.041), r(-0.24, 0.23))
    const c = r.one([0x4e9e93, 0xeeb744, 0xdf7443, 0x2a5169, 0xa7bb98, 0x508781])
    base(f, c, 0, 0, 0, k, k * 0.219, k * 0.632)
    box(f, 0xffecd3, 0, k * 0.114, 0, k * 1.017, k * 0.124, k * 0.604)
    box(f, c, 0, k * 0.107, k * 0.302, k * 1.01, 0.171 * k, 0.089 * k, 5)
    box(f, milk, k * 0.27, k * 0.108, k * 0.351, k * 0.15, k * 0.046, 0.01)
  }
}
export function binders(g, x, y, z, n, k = 0.5) {
  for (let j = 0; j < n; j++) {
    const high = r(0.81, 1.095) * k,
      c = r.one([0xb16642, 0xf9c666, 0x1a4658, 0x84a077, 0xe3dfb5, 0x356477, 0x287873])
    const xx = x + (j - (n - 1) * 0.5) * k * 0.223,
      zz = z + r(-0.039, 0.025)
    base(g, c, xx, y, zz, k * 0.2, high, k * 0.57)
    box(g, 0xffe6c1, xx, y + high * 0.69, zz + k * 0.287, k * 0.142, high * 0.149, 0.012)
    box(g, 0x544349, xx, y + high * 0.67, zz + k * 0.301, k * 0.089, 0.011, 0.014)
  }
}
export function mug(g, x, y, z, c = mint, k = 1) {
  const o = group(g, x, y, z, -0.35)
  o.scale.setScalar(k)
  base(o, c, 0, 0, 0, 0.234, 0.247, 0.234, 4)
  box(o, 0xfff4d5, 0, 0.251, 0, 0.244, 0.023, 0.244)
  box(o, 0x723325, 0, 0.263, 0, 0.188, 0.007, 0.188)
  for (let yy of [0.073, 0.198]) box(o, c, 0.154, yy, 0, 0.107, 0.037, 0.051)
  box(o, c, 0.202, 0.135, 0, 0.038, 0.151, 0.053, 4)
}
export function pencils(g, x, y, z) {
  const w = 0.172
  base(g, 0x557d80, x, y, z, w, 0.22, w, 4)
  for (let i = 0; i < 6; i++)
    box(
      g,
      r.one([0xffaa2f, 0xff722f, 0x314766, 0xbc3736, 0xf1c694]),
      x + r(-0.056, 0.056),
      y + 0.294,
      z + r(-0.047, 0.047),
      0.026,
      r(0.245, 0.354),
      0.021,
      0,
      0,
      r(-0.13, 0.12),
      0,
      r(-0.28, 0.28),
    )
}
export function table(g, x, y, z, w, d, h, top = oak) {
  const f = group(g, x, y, z)
  for (const a of [-1, 1])
    for (const b of [-1, 1]) {
      const xx = (w * 0.5 - 0.163) * a,
        zz = (d * 0.5 - 0.154) * b
      base(f, ink, xx, 0.016, zz, 0.114, h - 0.109, 0.12, 4)
      box(f, black, xx, 0.05, zz, 0.151, 0.089, 0.155)
    }
  for (let a of [-1, 1]) box(f, 0x462e2b, 0, h - 0.171, a * (d * 0.5 - 0.191), w - 0.218, 0.18, 0.116, 1)
  box(f, 0x96512c, 0, h - 0.096, 0, w, 0.121, d, 1)
  const n = Math.ceil(d / 0.365)
  for (let j = 0; j < n; j++)
    box(
      f,
      tint(top, r(0.916, 1.064)),
      0,
      h - 0.038,
      ((j - (n - 1) / 2) * d) / n,
      w + 0.014,
      0.076,
      d / n - 0.005,
      1,
    )
}
export function chair(g, x, y, z, a = 0, c = 0xee7126) {
  const f = group(g, x, y, z, a)
  for (let j = 0; j < 5; j++) {
    const b = group(f, 0, 0, 0, j * pi * 0.4)
    box(b, ink, 0, 0.154, 0.196, 0.067, 0.075, 0.449, 4)
    for (const d of [-1, 1]) box(b, 0x292331, d * 0.033, 0.076, 0.39, 0.044, 0.131, 0.138)
  }
  base(f, iron, 0, 0.132, 0, 0.103, 0.516, 0.107, 4)
  box(f, ink, 0, 0.534, 0, 0.57, 0.119, 0.569)
  box(f, c, 0, 0.633, 0, 0.762, 0.156, 0.754, 5)
  box(f, tint(c, 1.064), 0, 0.728, 0, 0.683, 0.039, 0.691)
  box(f, tint(c, 0.87), 0, 1.047, -0.373, 0.722, 0.776, 0.165, 5, 0, -0.124)
  box(f, c, 0, 1.095, -0.326, 0.68, 0.596, 0.171, 5, 0, -0.124)
  box(f, c, 0, 1.427, -0.418, 0.633, 0.082, 0.117)
  return f
}
export function keyboard(g, x, y, z, k = 1) {
  const f = group(g, x, y, z)
  f.scale.setScalar(k)
  base(f, ink, 0, 0, 0, 0.814, 0.046, 0.265)
  for (let row = 0; row < 4; row++)
    for (let col = 0; col < 13; col++)
      box(
        f,
        col === 0 && row === 0 ? red : 0x596176,
        (col - 6) * 0.06,
        0.052,
        (row - 1.5) * 0.059,
        0.053,
        0.028,
        0.047,
        5,
      )
  box(f, iron, 0.578, 0.037, 0.01, 0.122, 0.075, 0.2, 4)
}
export function display(g, x, y, z, a, w, h, mode = 0) {
  const f = group(g, x, y, z, a)
  base(f, ink, 0, 0.006, 0, w * 0.46, 0.063, 0.289, 4)
  base(f, iron, 0, 0, 0, 0.139, h * 0.64, 0.118, 4)
  const glass = group(f, 0, h * 0.5 + 0.224, 0)
  glass.rotation.x = -0.08
  box(glass, 0x212637, 0, 0, 0, w + 0.142, h + 0.145, 0.137, 4)
  box(glass, 0x46596a, 0, 0, 0.062, w + 0.089, h + 0.093, 0.037, 4)
  box(glass, 0x101f32, 0, 0, 0.089, w + 0.051, h + 0.051, 0.036)
  box(glass, mode === 0 ? 0x142d28 : 0x123557, 0, 0, 0.111, w, h, 0.016, 0, 0.72)
  const rect = (c, u, v, s, t, light = 0.93) =>
    box(glass, c, w * (u - 0.5), h * (v - 0.5), 0.123, w * s, h * t, 0.01, 0, light)
  rect(0x6bf9c2, 0.895, -0.046, 0.048, 0.018)
  if (mode === 0) {
    for (let j = 0; j < 9; j++)
      rect(0x4aff79, 0.254 + 0.063 * j, 0.54 - (j < 3 ? j * 0.081 : (6 - j) * 0.081), 0.106, 0.139, 1.1)
  } else {
    rect(0x277fa4, 0.5, 0.949, 0.99, 0.09)
    for (let j = 0; j < 3; j++) rect([0xffb373, 0xe7fbff, 0x6afaf3][j], 0.043 + 0.04 * j, 0.948, 0.019, 0.029)
    rect(0x8aeeef, 0.808, 0.948, 0.25, 0.025)
    if (mode === 1) {
      for (let j = 0; j < 6; j++) {
        let d = 0.15 + r(0.106, 0.72) * (0.53 + j * 0.1)
        rect(j === 5 ? 0x7df6bd : 0x409d96, 0.103 + 0.154 * j, d * 0.5 + 0.09, 0.113, d)
        rect(0x98ffee, 0.103 + 0.154 * j, d + 0.1, 0.114, 0.022)
      }
    } else if (mode === 2) {
      for (let j = 0; j < 8; j++) {
        let color = [0x99f9ff, 0x57bae6, 0xf0e0a6, 0x58decc][j % 4]
        rect(0x3789b7, 0.074, 0.087 + j * 0.104, 0.055, 0.034)
        let w = r(0.225, 0.765)
        rect(color, 0.143 + w * 0.48, 0.087 + j * 0.104, w, 0.04)
      }
    } else {
      for (let j = 0; j < 25; j++) {
        rect(0xffc967, 0.056 + j * 0.036, 0.369 + 0.122 * sin(j * 0.717) + 0.25 * (j / 25), 0.039, 0.074, 1)
        rect(0x59dae8, 0.056 + j * 0.036, 0.145 + 0.175 * (0.5 + 0.5 * sin(j * 0.717 + 1.6)), 0.031, 0.128)
      }
    }
  }
  return f
}
export function cratePlant(g, x, y, z, k = 0.9) {
  const f = group(g, x, y, z)
  f.scale.setScalar(k)
  base(f, dark, 0, 0, 0, 0.971, 0.236, 0.473, 1)
  for (let s of [-1, 1])
    for (let j = 0; j < 2; j++)
      box(f, j === 1 ? wood : dark, 0, 0.079 + j * 0.128, 0.244 * s, 1.01, 0.102, 0.038, 1)
  for (let i = 0; i < 5; i++) leaves(f, -0.37 + i * 0.18, 0.25, r(-0.085, 0.075), 0.182, 25, i % 3, 0.86)
  for (let j = 0; j < 10; j++)
    flower(f, r(-0.437, 0.426), 0.247, r(-0.163, 0.163), r(0.14, 0.46), r(0.6, 0.87), 'sun', r(-1.15, 0.55))
}
