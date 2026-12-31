import type { Lane } from './crew-motion'

type Brush = CanvasRenderingContext2D
const tau = Math.PI * 2

function light(c: Brush, x: number, y: number, color: string, r: number, intensity: number) {
  const halo = c.createRadialGradient(x, y, 0, x, y, 5 * r)
  halo.addColorStop(0, color + '98')
  halo.addColorStop(0.42, color + '40')
  halo.addColorStop(1, color + '00')
  c.globalAlpha = intensity
  c.fillStyle = halo
  c.fillRect(x - 5 * r, y - 5 * r, 10 * r, 10 * r)
  c.beginPath()
  c.arc(x, y, r, 0, tau)
  c.fillStyle = color
  c.fill()
  c.beginPath()
  c.arc(x, y, r * 0.56, 0, tau)
  c.fillStyle = '#ffffff'
  c.fill()
}

// One illuminated link per assignment. Travel is outbound during work and
// inbound during synthesis. Completed links shimmer in place without traffic.
function drawLink(
  c: Brush,
  width: number,
  start: number,
  end: number,
  lane: Lane,
  time: number,
  single: boolean,
  dark: boolean,
  emphasis: number,
) {
  const idle = lane === 'still'
  const delivered = lane === 'delivered'
  const direction = lane === 'return' ? -1 : 1
  const t = idle ? 0 : time
  const energy = delivered ? Math.sin(t * 0.84) : -direction * 1.95 * t
  const amplitude = idle ? 0 : single ? Math.min(23, width * 0.072) : Math.min(7.5, width * 0.035)
  const path = (u: number, strand: number) => {
    const base = start + (end - start) * u * u * (3 - 2 * u)
    const wave = Math.sin(u * tau * (single ? 1.33 : 0.85) + energy + strand * 2.65)
    return base + Math.sin(Math.PI * u) * amplitude * (0.92 * wave + strand * 0.74)
  }
  const accent = lane === 'return' ? (dark ? '#5cf4d9' : '#039589') : dark ? '#70ceff' : '#1797ec'
  const iris = dark ? '#b18cff' : '#6d4cfa'
  const ink = c.createLinearGradient(0, 0, width, 0)
  ink.addColorStop(0, iris)
  ink.addColorStop(0.48, dark ? '#8bafff' : '#747aff')
  ink.addColorStop(1, accent)
  c.strokeStyle = idle ? (dark ? '#859bc0' : '#939cc3') : ink
  if (idle) c.setLineDash([3, 4])
  const count = idle ? 0 : single ? 10 : 5
  const segments = Math.min(144, Math.ceil(width / 2))
  for (let i = -count; i <= count; i++) {
    const strand = count ? i / count : 0
    c.beginPath()
    for (let j = 0; j <= segments; j++) {
      const u = j / segments
      c.lineTo(u * width, path(u, strand))
    }
    c.globalAlpha = emphasis * (idle ? 0.71 : i === 0 ? 0.88 : 0.42)
    c.lineWidth = i === 0 ? 1.4 : 0.72
    c.stroke()
    if (!idle && !i) {
      c.globalAlpha = emphasis * 0.075
      c.lineWidth = 8
      c.stroke()
    }
  }
  c.setLineDash([])
  if (idle) return
  const points = single ? 5 : 2
  for (let i = 0; i < points; i++) {
    const p = (t * (single ? 0.34 : 0.45) + (i + 0.5) / points) % 1
    const u = delivered ? (i + 1) / (points + 1) : direction === 1 ? p : 1 - p
    const strand = i % 2 ? 0.6 : -0.4
    const color = lane === 'return' || u > 0.58 ? accent : iris
    if (!delivered) {
      const length = Math.min(38 / width, 0.14)
      for (let j = 0; j < 16; j++) {
        const v = u - (direction * length * j) / 16
        if (v < 0 || v > 1) break
        c.globalAlpha = emphasis * 0.83 * (1 - j / 16)
        c.fillStyle = color
        c.fillRect(v * width, path(v, strand) - 1, 2.5, 2)
      }
    }
    light(
      c,
      u * width,
      path(u, strand),
      color,
      delivered ? 1.65 + Math.sin(t * 2 + i * 2) * 0.69 : 3.15,
      emphasis,
    )
  }
}

export function drawScene(
  c: Brush,
  lanes: Lane[],
  width: number,
  height: number,
  time: number,
  dark: boolean,
  highlighted: number,
) {
  c.clearRect(0, 0, width, height)
  c.save()
  // Labels below the two large avatars occupy 44px. The worker rows
  // divide the whole column evenly, including their symmetric gutters.
  const start = (height - 44) / 2
  const single = lanes.length === 1
  lanes.forEach((lane, i) => {
    const end = single ? start : ((i + 0.5) * height) / lanes.length
    const emphasis = highlighted < 0 || highlighted === i ? 1 : 0.27
    drawLink(c, width, start, end, lane, time + i * 0.83, single, dark, emphasis)
  })
  c.restore()
}
