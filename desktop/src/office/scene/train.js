import { box, group, joint, ink, iron } from './kit.js'
function car(g, x, head) {
  const f = group(g, x, 0.0, 0)
  const enamel = 0xffebce,
    green = 0x227065
  box(f, 0x313344, 0, 0.189, 0, 2.982, 0.231, 0.803, 4)
  for (const i of [-1, 1]) {
    box(f, 0x182637, i * 1.037, 0.107, 0, 0.455, 0.193, 0.873, 4)
    for (const j of [-1, 1]) box(f, ink, i * 1.037 + j * 0.167, 0.105, 0, 0.192, 0.194, 0.959, 4)
  }
  box(f, enamel, 0, 0.753, 0, 3.177, 0.982, 0.98, 4)
  box(f, green, 0, 0.438, 0, 3.184, 0.191, 0.994, 4)
  box(f, 0xd28439, 0, 0.537, 0, 3.186, 0.044, 0.998, 4)
  box(f, 0x243a45, 0, 0.876, 0, 3.191, 0.467, 1)
  for (let i = 0; i < 9; i++) {
    const xx = (i - 4) * 0.353
    box(f, enamel, xx + 0.149, 0.881, 0, 0.046, 0.515, 1.015, 4)
    if (i === 0 || i === 1 || i === 7 || i === 8) {
      box(f, enamel, xx, 0.863, 0, 0.347, 0.75, 1.018)
      box(f, 0x29434b, xx, 0.88, 0, 0.246, 0.381, 1.035, 4)
      box(f, green, xx, 0.48, 0, 0.305, 0.062, 1.034, 4)
    }
    box(f, 0xffad54, xx - 0.011, 0.979, 0.511, 0.205, 0.04, 0.046, 0, 1.08)
  }
  box(f, enamel, 0, 1.222, 0, 3.155, 0.191, 0.968, 4)
  box(f, 0xc6b098, 0, 1.33, 0, 3.045, 0.081, 0.869, 4)
  for (const x of [-0.879, 0.888]) box(f, iron, x, 1.406, 0, 0.566, 0.133, 0.606, 4)
  if (head !== 0) {
    box(f, green, 1.591 * head, 0.462, 0, 0.062, 0.31, 0.97, 4)
    box(f, 0x273040, 1.598 * head, 0.881, 0, 0.042, 0.514, 0.88)
    box(f, 0xffb74c, 1.644 * head, 1.053, 0, 0.03, 0.075, 0.312, 0, 1.022)
    for (const z of [-1, 1])
      box(f, head < 0 ? 0xffe682 : 0xd73220, 1.652 * head, 0.464, 0.283 * z, 0.046, 0.094, 0.15, 0, 1.2)
  }
}
export function railway(root) {
  const track = group(root, -3.66, 1.064, -15.64, 0.008)
  track.scale.set(0.578, 0.7, 0.72)
  track.rotation.z = -0.048
  // The bridge has its own piers and guide rails. Trains move along the same coordinate system.
  box(track, 0x96909a, 0, -0.19, 0, 70, 0.296, 1.589, 4)
  box(track, 0x635a6b, 0, -0.491, 0, 70, 0.329, 1.13, 4)
  for (let j of [-1, 1]) box(track, 0x374357, 0, 0.003, 0.308 * j, 70, 0.1, 0.071, 4)
  box(track, 0xbca0a0, 0, -0.083, 0.739, 70, 0.182, 0.149, 4)
  for (let j = -9; j <= 0; j++) {
    const x = j * 3.91
    box(track, 0x8a7381, x, -4.38, 0, 0.564, 7.697, 0.849)
    box(track, 0xa28285, x, -0.708, 0, 1.186, 0.418, 1.302)
    box(track, 0x6a6579, x, -0.184, 0.772, 0.028, 0.334, 0.053)
  }
  const roll = joint(track)
  car(roll, -1.655, -1)
  car(roll, 1.655, 1)
  box(roll, ink, 0, 0.652, 0, 0.342, 0.97, 0.761)
  return (t) => {
    const progress = (t + 7.56) % 20
    roll.position.x = 17.735 - progress * 1.794
    roll.position.y = 0.03 + 0.006 * Math.sin((t * Math.PI * 61) / 10)
    roll.visible = roll.position.x > -14.75 && roll.position.x < 15.39
  }
}
