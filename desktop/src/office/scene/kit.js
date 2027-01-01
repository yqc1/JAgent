// All measurements share a right-handed frame. Y up, +Z towards the cutaway.
import * as T from 'three'
export { T }
export const pi = Math.PI,
  sin = Math.sin,
  cos = Math.cos,
  clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a, b, t) => a + (b - a) * t
export function smooth(a, b, x) {
  const k = clamp((x - a) / (b - a))
  return k * k * (3 - 2 * k)
}
export function noise(seed = 91935) {
  let n = seed >>> 0
  const next = (a = 0, b = 1) => {
    n = (1664525 * n + 1013904223) >>> 0
    return mix(a, b, n / 4294967296)
  }
  next.i = (a, b) => Math.floor(next(a, b + 1))
  next.one = (arr) => arr[Math.floor(next() * arr.length)]
  return next
}
const rand = noise(624)
export const pick = rand.one
export const ink = 0x223144,
  blue = 0x304760,
  teal = 0x367374,
  iron = 0x52667b,
  black = 0x252132
export const wood = 0xbc7648,
  oak = 0xdf985d,
  dark = 0x704332,
  gold = 0xf5aa42,
  mint = 0x86b99b,
  milk = 0xffebc8,
  red = 0xe85e28
// Material variants: 1/2/3 grain in X/Z/Y, 4 enamel, 5 flat fabric, 6 leaf, 7 telemetry, 8 glass
export function group(p, x = 0, y = 0, z = 0, ry = 0) {
  const o = new T.Group()
  o.position.set(x, y, z)
  o.rotation.y = ry
  if (p) p.add(o)
  return o
}
export function joint(p, x = 0, y = 0, z = 0, ry = 0) {
  const o = group(p, x, y, z, ry)
  o.userData.moving = true
  return o
}
export function rgb(c) {
  if (typeof c === 'string') c = parseInt(c.replace('#', ''), 16)
  return [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255]
}
export function tint(c, k) {
  const [r, g, b] = rgb(c)
  return (
    (Math.round(clamp(r * k) * 255) << 16) |
    (Math.round(clamp(g * k) * 255) << 8) |
    Math.round(clamp(b * k) * 255)
  )
}
export function box(g, c, x, y, z, w, h, d, m = 0, light = 0, rx = 0, ry = 0, rz = 0) {
  if (!(w > 0 && h > 0 && d > 0) || !Number.isFinite(x + y + z) || c == null)
    throw Error('invalid block ' + [c, x, y, z, w, h, d])
  let a = g.userData.blocks
  if (!a) a = g.userData.blocks = []
  a.push([x, y, z, w, h, d, c, m, light, rx, ry, rz, rand()])
}
export function base(g, c, x, y, z, w, h, d, m = 0, l = 0) {
  box(g, c, x, y + h / 2, z, w, h, d, m, l)
}
export function beam(g, c, a, b, w, d = w, m = 0, l = 0) {
  let [x1, y1, z1] = a,
    [x2, y2, z2] = b
  const v = new T.Vector3(x2 - x1, y2 - y1, z2 - z1),
    h = v.length()
  const r = new T.Euler().setFromQuaternion(
    new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), v.normalize()),
  )
  box(g, c, (x1 + x2) * 0.5, (y1 + y2) * 0.5, (z1 + z2) * 0.5, w, h + 0.001, d, m, l, r.x, r.y, r.z)
}
const fonts = {
  J: ['11111', '00010', '00010', '00010', '00010', '10010', '01100'],
  A: ['01110', '11011', '10001', '10001', '11111', '10001', '10001'],
  g: ['00000', '01111', '10001', '10001', '01111', '00001', '11110'],
  e: ['00000', '01110', '10001', '11111', '10000', '01111', '00000'],
  n: ['00000', '10110', '11001', '10001', '10001', '10001', '00000'],
  t: ['0100', '1111', '0100', '0100', '0100', '0011', '0000'],
  0: ['111', '101', '101', '101', '111'],
  1: ['010', '110', '010', '010', '111'],
  2: ['111', '001', '111', '100', '111'],
  3: ['111', '001', '111', '001', '111'],
  4: ['101', '101', '111', '001', '001'],
  5: ['111', '100', '111', '001', '111'],
  6: ['111', '100', '111', '101', '111'],
  7: ['111', '001', '010', '010', '010'],
  8: ['111', '101', '111', '101', '111'],
  9: ['111', '101', '111', '001', '111'],
  '>': ['00100', '00010', '11111', '00010', '00100'],
  '/': ['001', '001', '010', '100', '100'],
  '-': ['000', '000', '111', '000', '000'],
  ' ': ['0', '0', '0', '0', '0'],
}
export function type(g, word, x, y, z, size, c, thick = 0.024, l = 0, stretch = 1) {
  const letters = [...word].map((k) => fonts[k])
  let pen = x - (letters.reduce((s, f) => s + f[0].length + 1, -1) * size * stretch) / 2
  for (const f of letters) {
    f.forEach((row, i) => {
      for (const bit of row.matchAll(/1+/g)) {
        const w = bit[0].length
        box(
          g,
          c,
          pen + (bit.index + w / 2) * size * stretch,
          y + ((f.length - 1) * 0.5 - i) * size,
          z,
          w * size * stretch + 0.001,
          size + 0.001,
          thick,
          0,
          l,
        )
      }
    })
    pen += (f[0].length + 1) * size * stretch
  }
}
export function windowPane(g, c, x, y, z, w, h, depth, m = 4, l = 0) {
  box(g, c, x, y, z, w, h, depth, m, l)
}
const unitCube = new T.BoxGeometry(1, 1, 1)
export function compile(root, material) {
  function bundle(node) {
    let n = 0
    const packed = [],
      motions = []
    function walk(item, mat) {
      if (item.userData.blocks) {
        n += item.userData.blocks.length
        packed.push([mat, item.userData.blocks])
        delete item.userData.blocks
      }
      for (const child of [...item.children]) {
        if (child.userData.moving) {
          motions.push(child)
          continue
        }
        child.updateMatrix()
        walk(child, new T.Matrix4().multiplyMatrices(mat, child.matrix))
      }
    }
    walk(node, new T.Matrix4())
    if (n) {
      const geo = unitCube.clone(),
        mesh = new T.InstancedMesh(geo, material, n)
      const data = new Float32Array(n * 3)
      let idx = 0
      const loc = new T.Matrix4(),
        finalMat = new T.Matrix4(),
        v = new T.Vector3(),
        sz = new T.Vector3(),
        e = new T.Euler(),
        q = new T.Quaternion(),
        co = new T.Color()
      for (const [part, blocks] of packed) {
        for (const [x, y, z, w, h, d, c, kind, em, ax, ay, az, rnd] of blocks) {
          loc.compose(v.set(x, y, z), q.setFromEuler(e.set(ax, ay, az)), sz.set(w, h, d))
          mesh.setMatrixAt(idx, finalMat.multiplyMatrices(part, loc))
          mesh.setColorAt(idx, co.setRGB(...rgb(c)))
          data.set([kind, em, rnd], idx * 3)
          idx++
        }
      }
      geo.setAttribute('aMeta', new T.InstancedBufferAttribute(data, 3))
      mesh.computeBoundingSphere()
      node.add(mesh)
    }
    for (const part of motions) bundle(part)
  }
  bundle(root)
}
