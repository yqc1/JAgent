import {
  base,
  box,
  group,
  joint,
  noise,
  tint,
  type,
  compile,
  pi,
  cos,
  sin,
  ink,
  iron,
  red,
  oak,
  dark,
  wood,
  teal,
  milk,
} from './kit.js'
import { pot } from './garden.js'
import {
  carton,
  books,
  binders,
  mug,
  pencils,
  table,
  chair,
  keyboard,
  display,
  cratePlant,
} from './objects.js'
const r = noise(8628)

function stores(g) {
  const hi = 0xa8c990,
    frame = 0x52775c
  const o = group(g, -7.32, 0, -4.725)
  box(o, 0x467063, 0, 1.809, -0.469, 4.31, 3.558, 0.14, 4)
  for (let end of [-1, 1]) {
    const p = group(o, 2.115 * end, 0, 0.156)
    for (let yy of [0.28, 3.36]) box(p, hi, 0, yy, 0, 0.195, 0.537, 1.65, 4)
    for (let zz of [-0.695, 0.681]) base(p, hi, 0, 0, zz, 0.206, 3.53, 0.274, 4)
    for (let yy of [0.33, 1.174, 1.961, 2.76]) box(p, frame, 0, yy, 0, 0.161, 0.128, 1.65, 4)
    for (let j = 0; j < 4; j++) box(p, ink, 0, 0.22 + j * 0.94, 0.837, 0.055, 0.064, 0.025, 4)
  }
  for (let i = 0; i < 4; i++) box(o, frame, -2.036 + i * 1.365, 1.562, 0.613, 0.079, 3.076, 0.074, 4)
  for (let j = 0; j < 4; j++) {
    const y = 0.23 + j * 0.846
    box(o, frame, 0, y, 0, 4.25, 0.146, 1.236, 4)
    box(o, hi, 0, y, 0.606, 4.18, 0.067, 0.046, 4)
    for (let bay = 0; bay < 3; bay++) {
      const x = (bay - 1) * 1.365
      if (bay === 0 && j === 2) {
        binders(o, x, y + 0.077, 0.232, 7, 0.636)
        continue
      }
      for (let s of [-1, 1]) {
        if (r() < 0.14) continue
        const h = r(0.38, 0.7)
        carton(o, x + 0.308 * s, y + 0.079, r(0.04, 0.25), r(0.52, 0.611), h, 0.697, r() > 0.61)
        if ((h < 0.478 || (j === 3 && s === -1)) && !(j === 3 && bay === 1))
          carton(o, x + 0.305 * s, y + 0.084 + h, r(-0.018, 0.211), 0.521, j === 3 ? 0.319 : 0.209, 0.59)
      }
      box(o, 0xe8d7a6, x, y, 0.652, 0.225, 0.065, 0.014)
    }
  }
  // Inventory terminal, tape stand and mechanical shipping scale.
  const desk = group(g, -5.442, 0, -2.951, -0.45)
  base(desk, frame, 0, 0.048, 0, 1.323, 0.94, 0.863, 4)
  box(desk, hi, 0, 1.017, 0, 1.52, 0.108, 1.022, 4)
  box(desk, milk, 0, 1.091, 0, 1.548, 0.055, 1.03)
  for (let j = 0; j < 3; j++) box(desk, tint(frame, 1.14), 0, 0.213 + j * 0.277, 0.451, 1.18, 0.242, 0.035)
  display(desk, 0.022, 1.119, -0.11, 0, 0.89, 0.694, 0)
  keyboard(desk, -0.077, 1.124, 0.318, 0.87)
  pot(g, -4.305, 0, -4.306, 0.513, 1.53, 0, 0xccaa90)
  const scale = group(g, -7.691, 0, -1.674)
  base(scale, ink, 0, 0.024, 0, 1.429, 0.154, 1.066, 4)
  base(scale, 0x497761, 0, 0.175, 0, 1.542, 0.154, 1.103, 4)
  base(scale, iron, -0.521, 0.261, -0.373, 0.112, 1.423, 0.122, 4)
  const meter = group(scale, -0.527, 1.762, -0.39, -0.23)
  box(meter, 0x163432, 0, 0, 0, 0.852, 0.637, 0.221, 4)
  box(meter, milk, 0, 0, 0.117, 0.709, 0.496, 0.049)
  for (let j = 0; j < 9; j++) {
    const a = (j / 8 - 0.5) * 2.86
    box(meter, dark, sin(a) * 0.281, cos(a) * 0.159 - 0.021, 0.15, 0.027, 0.069, 0.018, 0, 0, 0, 0, -a)
  }
  box(meter, 0xcf4712, 0.071, 0.012, 0.169, 0.037, 0.257, 0.029, 0, 0, 0, 0, -0.71)
  carton(scale, 0.169, 0.329, 0.049, 0.801, 0.605, 0.656, true)
  const pallet = group(g, -8.844, 0, -0.304, -0.128)
  for (let i = -1; i <= 1; i++) base(pallet, 0xb26b26, i * 0.53, 0.002, 0, 0.151, 0.1, 0.988, 1)
  for (let j = -2; j <= 2; j++) base(pallet, 0xd88b32, 0, 0.1, j * 0.202, 1.316, 0.085, 0.181, 1)
  carton(pallet, -0.302, 0.186, 0, 0.651, 0.61, 0.917)
  carton(pallet, 0.335, 0.186, 0, 0.584, 0.61, 0.887, true)
  carton(pallet, -0.062, 0.806, -0.082, 0.882, 0.511, 0.704)
  carton(pallet, -0.213, 1.318, -0.092, 0.513, 0.473, 0.59, true)
}
function meeting(g) {
  const o = group(g, 0.332, 0, -2.1)
  table(o, 0, 0, 0, 5.616, 1.622, 1.063)
  for (let [x, z, a] of [
    [-1.422, -1.112, 0.13],
    [0.019, -1.144, 0],
    [1.707, -1.156, -0.12],
    [-0.448, 1.225, pi + 0.18],
    [1.635, 1.248, pi - 0.1],
  ])
    chair(o, x, 0, z, a)
  cratePlant(o, -0.398, 1.063, -0.09, 1.05)
  mug(o, 1.623, 1.065, -0.241, 0x799b83, 0.96)
  books(o, 1.105, 1.069, -0.267, 2, 0.613)
  books(o, -2.119, 1.065, 0.318, 2, 0.631)
  pencils(o, -1.37, 1.066, 0.08)
  pencils(o, 1.914, 1.065, -0.223)
  const page = group(o, 0.535, 1.067, 0.351, 0.184)
  box(page, milk, 0, 0.009, 0, 0.496, 0.017, 0.526)
  for (let j = -2; j < 3; j++)
    box(page, j === 2 ? red : 0x6a7978, -0.025, 0.021, j * 0.062, 0.331, 0.005, 0.011)
  box(page, teal, 0.219, 0.036, 0, 0.032, 0.032, 0.435, 4, 0, 0, 0.21)
  carton(o, -1.426, 0.005, 0.14, 0.907, 0.471, 0.966, true)
  carton(o, -1.426, 0.481, 0.054, 0.924, 0.273, 0.762)
  const sill = group(g, 2.115, 0, -5.03)
  base(sill, 0x6a6162, 0, 0.026, 0, 2.26, 0.823, 0.877, 4)
  box(sill, wood, 0, 0.882, 0, 2.322, 0.092, 0.907, 1)
  pot(sill, 0.642, 0.93, 0.02, 0.435, 1.116, 3, 0xb9784b)
  binders(sill, -0.482, 0.93, 0.134, 6, 0.51)
}
function servers(g) {
  const racks = group(g, 5.703, 0, -4.996)
  for (let j = -1; j <= 1; j++) {
    const x = j * 1.146
    box(racks, 0x3b4b73, x, 1.486, 0, 1.11, 2.94, 1.087, 4)
    box(racks, 0x142337, x, 1.475, 0.551, 0.956, 2.68, 0.064)
    for (let k = 0; k < 8; k++) {
      const y = 0.314 + k * 0.331
      box(racks, 0x243754, x, y, 0.603, 0.857, 0.263, 0.076, 4)
      box(racks, 0x121e32, x + 0.048, y + 0.042, 0.649, 0.68, 0.122, 0.024)
      const count = r.i(2, 6)
      for (let i = 0; i < count; i++)
        box(
          racks,
          r.one([0x13c8ed, 0x00dbef, 0x3ff6ff]),
          x - 0.196 + 0.085 * i,
          y + 0.038,
          0.67,
          0.082,
          0.053,
          0.042,
          7,
          r(0.8, 1.37),
        )
      for (const i of [-1, 1])
        box(
          racks,
          r() > 0.1 ? 0x40ffd7 : 0xff9831,
          x - 0.357,
          y + i * 0.048,
          0.656,
          0.037,
          0.036,
          0.028,
          7,
          1.157,
        )
      for (let i = 0; i < 8; i++)
        box(racks, 0x101529, x - 0.16 + i * 0.061, y - 0.073, 0.658, 0.023, 0.049, 0.019)
    }
    for (const s of [-1, 1]) box(racks, iron, x + s * 0.502, 1.502, 0.571, 0.028, 2.758, 0.086, 4)
    if (j !== 1) {
      base(racks, 0x4e5168, x, 2.964, 0, 0.772, j === 0 ? 0.412 : 0.231, 0.638, 4)
      for (let i = 0; i < 5; i++)
        base(racks, 0x232738, x - 0.252 + i * 0.124, 3.011, 0.323, 0.062, 0.094, 0.026, 4)
    }
  }
  const desk = group(g, 5.316, 0, -4.015, -0.17)
  box(desk, iron, 0, 1.27, 0, 1.346, 0.062, 0.652, 4)
  display(desk, 0, 1.298, -0.22, 0, 0.968, 0.414, 2)
  keyboard(desk, 0.008, 1.301, 0.148, 0.817)
  const shelf = group(g, 8.07, 0, -4.965)
  for (let i of [-1, 1]) base(shelf, 0x734533, i * 0.622, 0.008, 0, 0.081, 2.962, 0.721, 3)
  for (let i = 0; i < 4; i++) {
    base(shelf, wood, 0, i * 0.748, 0, 1.26, 0.082, 0.719, 1)
    if (i === 0) carton(shelf, 0, 0.084, 0, 1.105, 0.51, 0.678, true)
    else binders(shelf, 0, i * 0.749 + 0.085, 0.14, i === 1 ? 6 : 8, 0.599)
  }
  pot(g, 8.229, 0, -3.955, 0.5, 1.186, 0, 0xe4c19c)
}
function mapPanel(g) {
  const wall = group(g, 9.234, 2.381, -1.144, -pi / 2)
  box(wall, dark, 0, 0, 0, 4.23, 2.263, 0.126, 1)
  box(wall, oak, 0, 0, 0.073, 4.135, 2.171, 0.075, 1)
  box(wall, milk, 0, 0, 0.122, 4.01, 2.061, 0.05)
  box(wall, 0x41829a, 0, 0, 0.154, 3.878, 1.938, 0.018, 0, 0.21)
  // Hand-cut schematic of the bay, including the ferry approach.
  const layout = [
    '#####################.....######',
    '####  ## ###### ###.........####',
    '##### ####### #  ###.........###',
    '### ########..........##.......#',
    '##########.........######.......',
    ' ##########......##########.....',
    '######............##############',
    '######..............############',
    '###...................##########',
    '####..........#.......### ### ##',
    '###.....................###### #',
    '#.................###...########',
    '...........##########.....######',
    '.......####### #######...#######',
    '....########## #######...#######',
    '..##############################',
  ]
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 32; x++) {
      if (layout[y][x] === '.') continue
      let c = r.one([0x96b171, 0xe6c68a, 0x9ba976, 0xe1ce9e, 0x67956e])
      if (y > 6) c = r.one([0xd39967, 0xe9bd92, 0xf0c98d])
      box(wall, c, (x - 15.5) * 0.119, (7.5 - y) * 0.119, 0.177, 0.12, 0.12, 0.022)
    }
  for (let y = 0; y < 16; y++)
    for (let x = 0; x < 32; x++) {
      if (layout[y][x] === '.') continue
      if ((x + 1) % 4 === 0)
        box(wall, 0xffe2aa, (x - 15.5) * 0.119, (7.5 - y) * 0.119, 0.196, 0.031, 0.122, 0.029)
      if ((y + 1) % 3 === 2)
        box(wall, 0xffe4b2, (x - 15.5) * 0.119, (7.5 - y) * 0.119, 0.198, 0.122, 0.032, 0.031)
    }
  for (let j = 0; j < 12; j++)
    box(wall, milk, -1.36 + j * 0.108, -0.402 + j * 0.062, 0.214, 0.056, 0.043, 0.032, 0, 0.69)
  for (const [x, y] of [
    [-1.382, -0.426],
    [-0.083, 0.301],
    [0.298, -0.52],
  ]) {
    box(wall, milk, x, y, 0.254, 0.138, 0.142, 0.045, 0, 0.52)
    box(wall, 0xff5625, x, y, 0.285, 0.087, 0.093, 0.04, 0, 0.54)
  }
  for (const x of [-1.162, 1.107]) {
    box(wall, ink, x, 1.151, 0.2, 0.142, 0.207, 0.526, 4)
    box(wall, ink, x, 1.096, 0.573, 0.574, 0.113, 0.244, 4)
    box(wall, 0xffae32, x, 1.026, 0.573, 0.469, 0.062, 0.18, 0, 1.22)
  }
  pot(g, 8.931, 0, 1.075, 0.633, 1.52, 1, 0xae724b)
}

function lounge(g) {
  const o = group(g, -4.083, -0.754, 3.28)
  const yellow = 0xef9c16,
    lemon = 0xffc02d
  box(o, 0x477865, 0, 0.016, 1.055, 4.181, 0.041, 2.26, 5)
  box(o, 0xe5c489, 0, 0.033, 1.052, 3.932, 0.032, 2.041)
  box(o, 0x669680, 0, 0.05, 1.053, 3.856, 0.024, 1.954)
  for (let i = 0; i < 19; i++)
    for (const s of [-1, 1])
      box(o, 0xbacb87, -1.818 + i * 0.202, 0.064, 1.061 + s * 0.805, 0.105, 0.008, 0.114, 0, 0, 0, 0.78)
  base(o, 0xa55225, 0, 0.024, 0, 3.997, 0.291, 1.174)
  box(o, yellow, 0, 0.399, 0, 4.2, 0.415, 1.263, 5)
  box(o, lemon, 0, 0.924, -0.5, 4.07, 1.015, 0.362, 5)
  for (let i = -1; i <= 1; i++) {
    box(o, 0xffb614, 1.159 * i, 0.617, 0.069, 1.144, 0.2, 1.059, 5)
    box(o, 0xffca2f, 1.159 * i, 1.027, -0.34, 1.134, 0.742, 0.272, 5, 0, -0.136)
    box(o, 0xffd64c, 1.159 * i, 0.687, 0.261, 1.145, 0.062, 0.667, 5)
  }
  for (let s of [-1, 1]) {
    box(o, 0xffab10, 1.921 * s, 0.679, 0.069, 0.35, 0.786, 1.201, 5)
    box(o, lemon, 1.921 * s, 1.084, 0.07, 0.331, 0.062, 1.143, 5)
  }
  for (const [x, c, angle] of [
    [-1.279, 0xadc979, 0.2],
    [1.3, milk, -0.288],
    [1.607, 0xd66f20, -0.23],
  ]) {
    let f = group(o, x, 0.981, 0.066, angle * 0.8)
    f.rotation.z = angle
    box(f, c, 0, 0, 0, 0.516, 0.543, 0.215, 5)
    box(f, tint(c, 1.02), 0, 0, 0, 0.579, 0.46, 0.162, 5)
    box(f, tint(c, 0.96), 0, 0, 0, 0.464, 0.446, 0.294, 5)
    box(f, tint(c, 1.08), 0, 0.078, 0.15, 0.083, 0.081, 0.019, 5)
  }
  const end = group(o, -2.475, 0, 0.2)
  base(end, 0x9c5435, 0, 0.022, 0, 0.741, 0.672, 0.738, 3)
  box(end, wood, 0, 0.696, 0, 0.803, 0.104, 0.797, 1)
  box(end, 0x482b25, 0, 0.801, 0, 0.588, 0.13, 0.584)
  box(end, 0xffc348, 0, 1.186, 0, 0.488, 0.601, 0.491, 0, 1.3)
  for (const a of [-1, 1])
    for (const b of [-1, 1]) box(end, 0x8e451b, 0.247 * a, 1.157, 0.246 * b, 0.028, 0.662, 0.024, 3)
  box(end, 0x9c552b, 0, 1.522, 0, 0.569, 0.064, 0.581)
  box(end, 0xffce55, 0, 1.561, 0, 0.476, 0.019, 0.47, 0, 0.95)
  const coffee = group(o, 0.239, 0.04, 1.736, -0.09)
  base(coffee, dark, 0, 0.012, 0, 1.274, 0.373, 0.761, 3)
  box(coffee, wood, 0, 0.437, 0, 1.375, 0.138, 0.863, 1)
  books(coffee, -0.155, 0.513, 0.012, 2, 0.591)
  mug(coffee, 0.403, 0.514, -0.103, milk, 0.761)
  const shelf = group(g, -0.678, -0.753, 3.283, -pi / 2)
  box(shelf, dark, 0, 0.314, 0, 1.848, 0.714, 0.332)
  binders(shelf, 0, 0.051, 0.15, 12, 0.531)
  box(shelf, oak, 0, 0.681, 0.066, 1.901, 0.085, 0.585, 1)
}
function reviewBay(g) {
  const desk = group(g, 6.1, 0, 3.194, -0.052)
  desk.name = 'reviewDesk'
  table(desk, -0.06, 0, 1.123, 5.073, 1.039, 1.073)
  table(desk, -0.06, 0, -1.131, 5.073, 1.062, 1.073)
  table(desk, -1.95, 0, 0, 1.296, 1.242, 1.073)
  for (let side of [-1, 1]) {
    const x = side * 1.896
    base(desk, 0x50464a, x, 0.055, 1.192, 1.033, 0.963, 0.802, 4)
    for (let j = 0; j < 2; j++) {
      box(desk, side === -1 ? 0x617c5d : 0x82634b, x, 0.265 + j * 0.419, 1.592, 0.891, 0.384, 0.029)
      box(desk, 0x433126, x, 0.336 + j * 0.419, 1.612, 0.275, 0.054, 0.04, 4)
    }
  }
  display(desk, -1.762, 1.081, -0.985, 0.281, 1.239, 1.01, 1)
  display(desk, -0.199, 1.081, -1.144, -0.035, 1.554, 1.052, 2)
  display(desk, 1.397, 1.081, -0.979, -0.381, 1.255, 1.008, 3)
  chair(desk, 0.075, 0, 0.069, 0.184, 0xd26528)
  binders(desk, -2.332, 1.084, 0.964, 4, 0.347)
  books(desk, -1.678, 1.088, 1.124, 2, 0.751)
  mug(desk, -0.792, 1.086, 1.306, 0x75b0a1, 1.144)
  keyboard(desk, 0.086, 1.084, 0.824, 1.16)
  pot(desk, 2.153, 1.074, 0.938, 0.438, 0.887, 2, 0xb99378, 'sun')
  pot(g, 1.903, 0.0, 4.462, 0.55, 1.407, 1, 0xcd9670)
  box(desk, 0x9b5536, 0, 0.615, 1.428, 3.271, 0.716, 0.099, 1)
  const sign = group(desk, 0.895, 1.109, 1.398, -0.093)
  sign.scale.set(0.893, 0.861, 0.91)
  sign.rotation.x = -0.138
  box(sign, 0x683529, 0, 0.025, 0, 1.949, 0.139, 0.544, 1)
  box(sign, 0x512f24, 0, 0.397, 0, 1.887, 0.714, 0.132, 1)
  box(sign, 0x251f22, 0, 0.398, 0.063, 1.795, 0.627, 0.079)
  for (const s of [-1, 1]) box(sign, 0xe2af63, s * 0.621, 0.765, 0, 0.089, 0.102, 0.135, 4)
  const plate = joint(sign, 0, 0.395, 0.126)
  box(plate, 0xffebc5, 0, 0, 0, 1.719, 0.544, 0.048, 0, 0.32)
  const digits = joint(plate)
  const light = joint(desk, 1.709, 1.139, 1.423)
  box(light, 0xff9b18, 0, 0.084, 0, 0.129, 0.123, 0.13, 0, 1.42)
  // The desk sign is physical type. Rebuild just these instances when the board changes.
  let previous
  return (value, attention, material) => {
    light.visible = attention
    if (previous === value) return
    previous = value
    for (const mesh of digits.children) {
      mesh.geometry.dispose()
      mesh.dispose()
    }
    digits.clear()
    if (value) {
      type(digits, value, 0, 0, 0.035, Math.min(0.087, 1.62 / (4 * value.length + 1)), 0x2e211d, 0.022)
      compile(digits, material)
    }
  }
}
export function stations(root) {
  const g = group(root)
  stores(g)
  meeting(g)
  servers(g)
  mapPanel(g)
  lounge(g)
  return reviewBay(g)
}
