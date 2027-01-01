import {
  base,
  box,
  beam,
  type,
  group,
  noise,
  mix,
  tint,
  pi,
  ink,
  blue,
  iron,
  dark,
  wood,
  oak,
} from './kit.js'
import { crown } from './garden.js'
const r = noise(22822),
  slate = 0x223043,
  brick = [0x954338, 0xba6150, 0xbd5943, 0xad563d, 0x994940, 0xc47754],
  brace = 0x31445b
function joist(g, x, z, h) {
  base(g, slate, x, 0, z, 0.293, h, 0.32, 4)
  box(g, iron, x, h * 0.51, z + 0.162, 0.096, h * 0.86, 0.028, 4)
  for (const y of [0.16, 0.43, h - 0.44, h - 0.1]) {
    box(g, brace, x, y, z, 0.38, 0.19, 0.39, 4)
    for (const s of [-1, 1]) box(g, iron, x + 0.102 * s, y, z + 0.207, 0.047, 0.047, 0.05, 4)
  }
}
function parquet(g, x0, z0, x1, z1, height = 0) {
  base(g, 0x633727, (x0 + x1) / 2, height - 0.18, (z0 + z1) / 2, x1 - x0, 0.142, z1 - z0)
  const n = Math.max(1, Math.round((z1 - z0) / 0.332)),
    h = (z1 - z0) / n
  for (let j = 0; j < n; j++) {
    let x = x0
    while (x < x1 - 0.0001) {
      let length = Math.min(x1 - x, x === x0 ? r(0.52, 3.68) : r(2.1, 4.66))
      if (x1 - x - length < 0.5) length = x1 - x
      let c = r.one([0xbf7351, 0xc5794e, 0xc7855f, 0xb97151, 0xc3835c, 0xcd8357, 0xc98763, 0xd08f64])
      box(g, c, x + length / 2, height - 0.041, z0 + h * (j + 0.5), length - 0.007, 0.082, h - 0.008, 1)
      if (length > 1.25 && r() > 0.53)
        for (const v of [-1, 1])
          box(g, 0x86543a, x + 0.055, height + 0.0007, z0 + h * (j + 0.5) + v * 0.087, 0.012, 0.002, 0.012)
      x += length
    }
  }
}
function exterior(g, x, z, w, rot) {
  const f = group(g, x, 0, z, rot)
  base(f, 0x702f27, 0, -6.22, -0.2, w, 5.96, 0.38)
  const spacing = 2.72,
    n = Math.floor((w - 0.6) / spacing)
  for (let j = 0; j < 19; j++) {
    const y = -0.42 - 0.255 * j
    for (let k = 0; k <= Math.ceil(w / 0.55); k++) {
      const xx = -w * 0.5 + 0.275 + k * 0.55 - (j % 2) * 0.275
      if (xx > w * 0.5 + 0.11) continue
      box(f, r.one(brick), xx, y, 0.015, 0.536, 0.24, r(0.09, 0.128), 1)
    }
  }
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) * 0.5) * spacing
    box(f, slate, x, -3.04, 0.09, 1.64, 2.96, 0.1, 4)
    for (let j = 0; j < 3; j++) {
      const xx = x + (j - 1) * 0.47
      for (let k = 0; k < 4; k++) {
        box(
          f,
          r.one([0xffb057, 0xfb9154, 0xe17438, 0xfb9644]),
          xx,
          -2.12 - 0.57 * k,
          0.156,
          0.399,
          0.515,
          0.035,
          0,
          0.84,
        )
        box(f, 0x743724, xx - 0.14, -2.14 - 0.57 * k, 0.183, 0.018, 0.517, 0.027)
      }
    }
    box(f, iron, x, -4.35, 0.18, 1.89, 0.22, 0.33)
    for (let j = -3; j <= 3; j++) {
      const h = Math.round(Math.sqrt(1 - (j / 3.6) ** 2) * 3) * 0.16
      box(f, 0x63362d, x + j * 0.266, -1.63 - h + 0.11, 0.165, 0.255, 0.34, 0.25)
      box(f, 0xdf8151, x + j * 0.266, -1.626 - h + 0.26, 0.156, 0.246, 0.14, 0.26)
    }
    for (const j of [-1, 1]) box(f, 0x9c4933, x + j * 0.956, -3.04, 0.105, 0.19, 3, 0.19)
  }
  box(f, 0x70616a, 0, -0.36, 0.085, w + 0.1, 0.13, 0.24)
  for (let x = -w * 0.5 + 0.43; x < w * 0.5; x += 0.87) box(f, 0x8c8792, x, -0.183, 0.1, 0.85, 0.287, 0.42, 4)
}
function rail(g, x, z, len, a, inner = false) {
  const f = group(g, x, 0, z, a)
  f.scale.y = inner ? 0.91 : 0.776
  const n = Math.ceil(len / 1.35)
  for (let i = 0; i <= n; i++) {
    const xx = -len / 2 + (i / n) * len
    box(f, brace, xx, 0.47, 0, 0.078, 0.94, 0.092, 4)
    box(f, iron, xx, 0.05, 0, 0.15, 0.1, 0.15, 4)
  }
  box(f, inner ? wood : blue, 0, 0.935, 0, len + 0.1, 0.106, 0.134, inner ? 1 : 4)
  box(f, brace, 0, 0.296, 0, len, 0.072, 0.055, 4)
}
function hanging(g, x, y, z, len = 1, c = ink) {
  box(g, slate, x, y + len * 0.5, z, 0.044, len, 0.044)
  box(g, c, x, y - 0.025, z, 0.28, 0.16, 0.27, 4)
  box(g, c, x, y - 0.142, z, 0.43, 0.108, 0.43, 4)
  box(g, c, x, y - 0.236, z, 0.62, 0.09, 0.5, 4)
  box(g, 0xffc15d, x, y - 0.29, z, 0.56, 0.059, 0.444, 0, 1.14)
  box(g, 0xffe797, x, y - 0.34, z, 0.19, 0.09, 0.15, 0, 1.24)
}
function frame(g) {
  const z = -5.69
  for (const x of [-9.54, -4.82, 0.18, 4.25, 9.48]) joist(g, x, z, 4.51)
  box(g, brace, 0, 4.25, z, 19.58, 0.29, 0.39, 4)
  box(g, iron, 0, 4.42, z, 19.62, 0.075, 0.41, 4)
  box(g, 0x975331, 0, 4.0, z + 0.018, 19.36, 0.118, 0.25, 1)
  box(g, 0x5f5054, 0, 0.32, z, 19.3, 0.64, 0.21, 4)
  box(g, brace, 0, 0.69, z, 19.2, 0.12, 0.36, 4)
  // Tall clerestory panes and individual angled slats cast actual silhouettes.
  for (let i = 0; i < 27; i++) {
    let x = -9.23 + i * 0.708
    box(g, i % 4 === 0 ? ink : 0x6c4741, x, 2.31, z, 0.043 + (i % 4 === 0 ? 0.047 : 0), 3.52, 0.087, 4)
  }
  for (let i = 0; i < 5; i++) box(g, 0x593b3a, 0, 1.3 + i * 0.585, z, 19.18, 0.057, 0.096, 4)
  for (const [x, w] of [
    [-2.33, 4.86],
    [2.2, 3.91],
  ]) {
    for (let k = 0; k < 8; k++) {
      box(g, 0xad5d2b, x, 3.91 - k * 0.13, z + 0.108, w, 0.034, 0.163, 1, 0, -0.26)
    }
    for (const s of [-1, 1]) box(g, dark, x + w * s * 0.357, 3.49, z + 0.172, 0.025, 1.11, 0.024)
  }
  // Riveted gable and asymmetric long trusses.
  const peak = 1.32,
    height = 6.39
  for (const end of [-9.63, 9.6]) {
    const span = end - peak
    beam(g, brace, [peak, height, z], [end, 4.4, z], 0.293, 0.345, 4)
    beam(g, iron, [peak, height + 0.145, z], [end, 4.556, z], 0.06, 0.37, 4)
    const count = 7
    for (let i = 0; i < count; i++) {
      let x = peak + (span * i) / count,
        xb = peak + (span * (i + 1)) / count,
        H = mix(height, 4.45, i / count),
        H2 = mix(height, 4.45, (i + 1) / count)
      box(g, brace, x, (4.31 + H) * 0.5, z, 0.152, H - 4.3, 0.25, 4)
      if (i < 6)
        beam(g, slate, [x, i % 2 === 0 ? 4.4 : H, z], [xb, i % 2 === 0 ? H2 : 4.4, z], 0.122, 0.206, 4)
      if (i > 0) {
        box(g, ink, x, 4.293, z + 0.19, 0.32, 0.245, 0.05, 4)
        for (const sign of [-1, 1]) box(g, iron, x + sign * 0.087, 4.3, z + 0.22, 0.046, 0.05, 0.038, 4)
      }
    }
  }
  const sign = group(g, 1.35, 5.006, z + 0.32)
  box(sign, slate, 0, 0, 0, 5.48, 1.52, 0.234, 4)
  box(sign, 0x6b3629, 0, 0, 0.15, 5.32, 1.41, 0.16, 1)
  for (let j = -2; j <= 2; j++)
    box(sign, r.one([0xb66331, 0xa25632, 0xa95a32, 0x9d4d2f]), 0, j * 0.254, 0.253, 5.21, 0.242, 0.091, 1)
  for (const s of [-1, 1]) {
    box(sign, 0x511f1a, 0, s * 0.677, 0.245, 5.34, 0.058, 0.094)
    for (const t of [-1, 1]) box(sign, 0xf4b556, t * 2.487, s * 0.555, 0.317, 0.071, 0.069, 0.045, 4)
  }
  type(sign, 'JAgent', 0.026, -0.059, 0.329, 0.132, 0x5e3024, 0.076, 0.0, 1.015)
  type(sign, 'JAgent', 0, 0.025, 0.411, 0.132, 0xffda88, 0.143, 1.047, 1.015)
  hanging(g, 5.84, 3.79, -4.72, 0.78, 0xc45822)
  hanging(g, -6.96, 3.82, -4.86, 0.71, 0x234b49)
  hanging(g, -1.16, 3.56, z + 0.79, 0.8, 0xc88036)
  for (const [x, y, d] of [
    [5.84, 4.53, 0.96],
    [-6.96, 4.5, 0.84],
    [-1.16, 4.36, 0.79],
  ])
    box(g, brace, x, y, z + d * 0.5, 0.088, 0.085, d + 0.16, 4)
  // The masonry return wall and right-hand poster light rail.
  const side = group(g, 9.52, 0, -2.034, -pi / 2)
  box(side, 0xa88169, 0, 2.145, 0, 7.35, 4.29, 0.18)
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 10; j++)
      box(
        side,
        r.one([0xc7a186, 0xc19b86, 0xcfad91, 0xc09981]),
        (j - 4.5) * 0.73,
        0.222 + i * 0.409,
        0.108,
        0.721,
        0.399,
        0.055,
        0,
      )
  for (let z of [-3.59, -0.44, 3.66]) joist(side, z, 0.105, 4.36)
  box(side, brace, 0, 4.29, 0.0, 7.61, 0.224, 0.39, 4)
  box(side, iron, 0, 4.412, 0, 7.63, 0.065, 0.39, 4)
  box(side, dark, 0, 0.218, 0.186, 7.51, 0.26, 0.08, 1)
  for (let n = 0; n < 2; n++) {
    const x = 8.56 + n * 0.38
    box(g, 0xbf551c, x, 3.83, -5.41, 0.124, 1.24, 0.131, 4)
    box(g, 0xcf6228, x - 0.185, 3.3, -5.41, 0.487, 0.13, 0.14, 4)
    box(g, 0xb75a22, x - 0.37, 1.63, -5.41, 0.128, 3.28, 0.135, 4)
  }
}
export function building(root) {
  const g = group(root)
  exterior(g, 0, 7.1, 19.72, 0)
  exterior(g, -9.82, 0.66, 13, -pi / 2)
  exterior(g, 9.82, 0.66, 13, pi / 2)
  box(g, 0x483532, 0, -3.56, 0.67, 19.25, 5.58, 12.53)
  parquet(g, -9.78, -5.83, 9.78, 2.264)
  parquet(g, -9.78, 2.264, -7.62, 7.14)
  parquet(g, -0.46, 2.264, 9.78, 7.14)
  parquet(g, -7.62, 2.264, -0.46, 7.14, -0.755)
  box(g, dark, -4.04, -0.381, 2.3, 7.27, 0.759, 0.123, 1)
  box(g, dark, -4.04, -0.405, 7.062, 7.28, 0.78, 0.21, 1)
  box(g, dark, -7.57, -0.39, 4.695, 0.1, 0.74, 4.88)
  box(g, dark, -0.479, -0.39, 4.695, 0.13, 0.75, 4.88)
  for (let j = 0; j < 27; j++)
    box(g, tint(wood, r(0.82, 0.98)), -7.52 + j * 0.265, -0.394, 2.376, 0.256, 0.714, 0.05, 3)
  for (const z of [2.304, 7.062]) box(g, 0xe09856, -4.06, 0.003, z, 7.29, 0.07, 0.148, 1)
  for (const x of [-7.62, -0.462]) box(g, 0xe09856, x, 0.006, 4.697, 0.142, 0.068, 4.98, 2)
  for (let j = 0; j < 4; j++) {
    base(g, wood, -7.49 + j * 0.285, -0.752, 3.91, 0.287, 0.575 - j * 0.155, 1.32, 1)
    box(g, oak, -7.49 + j * 0.285, -0.16 - j * 0.155, 3.91, 0.309, 0.042, 1.39, 1)
    base(g, wood, -0.602 - j * 0.274, -0.752, 4.82, 0.28, 0.6 - j * 0.16, 1.12, 1)
    box(g, oak, -0.607 - j * 0.274, -0.14 - j * 0.16, 4.82, 0.31, 0.048, 1.17, 1)
  }
  for (const z of [4.32, 5.39]) {
    beam(g, brace, [-0.38, 0.67, z], [-1.67, -0.02, z], 0.055, 0.055, 4)
    box(g, iron, -0.418, 0.345, z, 0.064, 0.72, 0.064, 4)
    box(g, iron, -1.66, -0.366, z, 0.058, 0.69, 0.058, 4)
  }
  frame(g)
  rail(g, 0, 7.21, 19.93, 0)
  rail(g, -9.78, 3.48, 7.34, pi / 2, true)
  rail(g, 9.77, 4.237, 5.77, pi / 2, true)
  // Painted marks under the courier, broken by the joints of the planks.
  for (let j = 0; j < 16; j++) box(g, 0xffe4ad, -8.29 + j * 0.629, 0.006, 1.308, 0.401, 0.011, 0.105, 0, 0.18)
  box(g, 0xffe3a9, 1.821, 0.007, 1.308, 0.46, 0.013, 0.186, 0, 0.24)
  for (let sign of [-1, 1])
    box(g, 0xffedbc, 1.983, 0.01, 1.308 + sign * 0.139, 0.595, 0.018, 0.115, 0, 0.36, 0, sign * 0.571)
  crown(g)
}
