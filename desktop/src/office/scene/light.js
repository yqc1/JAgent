import { T, clamp } from './kit.js'
// Bake a broad, soft ground shadow from the static furnishings. The depth
// pass still handles per-block creases, the slats and directional lighting.
export function roomOcclusion() {
  const w = 528,
    h = 384
  const field = new Float32Array(w * h).fill(1)
  function shadow(x, z, a, b, reach, k, ellipse = false) {
    const lx = (x - a * 0.5 - reach * 2.75 + 11) * 24,
      rx = (x + a * 0.5 + reach * 2.75 + 11) * 24
    const lz = (z - b * 0.5 - reach * 2.75 + 8) * 24,
      rz = (z + b * 0.5 + reach * 2.75 + 8) * 24
    for (let j = Math.max(Math.floor(lz), 0); j < Math.min(h, rz); j++) {
      for (let i = Math.max(Math.floor(lx), 0); i < Math.min(w, rx); i++) {
        let u = Math.abs((i + 0.5) / 24 - 11 - x),
          v = Math.abs((j + 0.5) / 24 - 8 - z)
        const d = ellipse
          ? Math.max(0, Math.hypot(u / a, v / b) - 0.5) * Math.min(a, b)
          : Math.hypot(Math.max(0, u - a * 0.5), Math.max(0, v - b * 0.5))
        field[j * w + i] *= 1 - k * Math.exp((-d * d) / (reach * reach))
      }
    }
  }
  shadow(0, -5.74, 19.8, 0.17, 0.7, 0.49)
  shadow(9.53, -2.12, 0.38, 7.66, 0.77, 0.32)
  shadow(0.34, -2.11, 5.376, 1.371, 0.767, 0.309)
  shadow(0.03, -1.76, 4.671, 0.923, 1.16, 0.122)
  shadow(-1.112, -2.009, 0.834, 0.83, 0.26, 0.47)
  for (const x of [-2.32, 3.012]) for (const z of [-2.77, -1.51]) shadow(x, z, 0.136, 0.14, 0.135, 0.46, true)
  for (const [x, z] of [
    [-1.101, -3.18],
    [0.351, -3.22],
    [2.14, -3.201],
    [-0.133, -0.857],
    [1.992, -0.852],
  ])
    shadow(x, z, 0.563, 0.528, 0.341, 0.344, true)
  shadow(6.082, 3.262, 4.997, 2.866, 0.68, 0.366)
  shadow(6.067, 4.311, 4.962, 0.74, 0.373, 0.327)
  for (const [x, z, w, d] of [
    [-7.346, -4.65, 4.341, 1.59],
    [5.908, -4.933, 3.643, 1.138],
    [8.042, -4.896, 1.305, 0.854],
    [-5.414, -2.95, 1.332, 0.839],
    [-7.667, -1.695, 1.46, 1.065],
    [-8.84, -0.292, 1.377, 1.04],
    [2.101, -5.027, 2.36, 0.92],
    [1.903, 4.462, 0.661, 0.65],
    [8.903, 1.044, 0.626, 0.614],
    [8.292, -3.886, 0.626, 0.619],
    [-4.38, -4.313, 0.489, 0.466],
    [-4.08, 3.242, 4.208, 1.217],
    [-3.841, 4.96, 1.241, 0.815],
    [-6.55, 3.486, 0.74, 0.71],
  ]) {
    shadow(x, z, w, d, 0.432, 0.303)
    shadow(x, z, w, d, 0.146, 0.302)
  }
  shadow(0, 7.21, 20, 0.48, 0.37, 0.485)
  shadow(-9.72, 0.59, 0.196, 13, 0.322, 0.29)
  shadow(-4, 2.18, 7.7, 0.13, 0.175, 0.211)
  const tex = new T.DataTexture(
    Uint8Array.from(field, (v) => Math.floor(255 * clamp(v))),
    w,
    h,
    T.RedFormat,
  )
  tex.magFilter = tex.minFilter = T.LinearFilter
  tex.needsUpdate = true
  return tex
}
export function movingContact(actors) {
  const points = Array.from({ length: 18 }, () => new T.Vector3())
  function update() {
    actors.forEach(({ model, L, R }, i) => {
      model.getWorldPosition(points[i])
      L.foot.getWorldPosition(points[i + 6])
      R.foot.getWorldPosition(points[i + 12])
    })
  }
  return { points, update }
}
