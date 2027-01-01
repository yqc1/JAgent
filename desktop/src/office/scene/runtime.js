import { T, clamp, group } from './kit.js'
import { building } from './building.js'
import { stations } from './stations.js'
import { team } from './team.js'
import { engine } from './renderer.js'
import { railway } from './train.js'

const home = { cx: 0.044, cy: 2.303, cz: 0, yaw: -0.459, pitch: 0.455, zoom: 1.012 }
const rest = 17.9

// This module owns one canvas, one animation clock and all their resources.
// The indoor clock is ambient only. Work and delivery always come from the caller.
export function createStation(canvas, initial, project, unavailable) {
  const root = group(null)
  building(root)
  const counter = stations(root)
  const train = railway(root)
  const actors = team(root)
  const gui = engine(canvas, root, actors.people, actors.delivery.message)
  const view = { ...home, dusk: Number(initial.night) }
  const point = new T.Vector3()
  const anchors = actors.people.map(() => ({ x: 0, y: 0, height: 0 }))
  let current = initial,
    last = 0,
    time = 1.6,
    trip = initial.delivery && initial.playing ? 0 : rest
  let width = 0,
    height = 0,
    frame = 0,
    timer = 0,
    visible = true,
    dead = false
  let ratio = 1,
    slowFrames = 0,
    fastFrames = 0

  function resize() {
    width = canvas.clientWidth
    height = canvas.clientHeight
    if (!width || !height) return
    // Bound fill cost on HiDPI screens. Labels stay at native device resolution.
    const scale = Math.min(Math.max(devicePixelRatio, 1.4), Math.sqrt(1850000 / (width * height))) * ratio
    gui.resize(width, height, scale)
  }
  function cancel() {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    frame = timer = last = 0
  }
  function request() {
    if (!dead && !frame && visible && !document.hidden) {
      clearTimeout(timer)
      frame = requestAnimationFrame(draw)
    }
  }
  function lost() {
    if (!dead) {
      dispose()
      unavailable()
    }
  }
  function draw(now) {
    frame = 0
    if (dead || !visible || document.hidden || !width || !height) return
    const elapsed = last ? (now - last) * 0.001 : 0
    const dt = Math.min(0.25, elapsed)
    last = now
    if (current.playing) {
      time += dt
      trip = Math.min(rest, trip + dt * 1.9)
    }
    const dusk = Number(current.night)
    if (!current.playing || Math.abs(dusk - view.dusk) < 0.005) view.dusk = dusk
    else view.dusk += (dusk - view.dusk) * (1 - Math.exp(-6 * dt))
    try {
      counter(
        current.sign,
        current.states.some((s) => s === 'review' || s === 'waiting' || s === 'stale' || s === 'failed'),
        gui.blocks,
      )
      train(time)
      actors.tick(time, trip, current.states)
      gui.render(view, time)
      if (gui.gl.getContext().isContextLost()) {
        lost()
        return
      }
      actors.people.forEach(({ head, model }, index) => {
        head.getWorldPosition(point)
        point.y += 1.12
        point.project(gui.camera)
        const pos = anchors[index]
        pos.x = ((1 + point.x) * width) / 2
        pos.y = ((1 - point.y) * height) / 2
        model.getWorldPosition(point)
        point.project(gui.camera)
        pos.height = ((1 - point.y) * height) / 2 - pos.y
      })
      project(anchors)
    } catch (error) {
      console.warn('Office scene unavailable', error)
      lost()
      return
    }
    if (!current.playing) return
    // Ignore compositor stalls in hidden windows. Recover detail after a period of steady frames.
    slowFrames = elapsed > 0.105 && elapsed < 0.6 ? slowFrames + 1 : 0
    fastFrames = elapsed > 0 && elapsed < 0.085 ? fastFrames + 1 : 0
    if (ratio > 0.65 && slowFrames >= 5) {
      ratio = Math.max(0.65, ratio * 0.8)
      resize()
      slowFrames = 0
    } else if (ratio < 1 && fastFrames >= 90) {
      ratio = Math.min(1, ratio + 0.1)
      resize()
      fastFrames = 0
    }
    const active = trip < rest || view.dusk !== dusk || current.states.includes('active')
    const interval = active ? 1000 / 30 : 1000 / 15
    timer = window.setTimeout(request, Math.max(0, interval - (performance.now() - now) - 4))
  }
  const size = new ResizeObserver(() => {
    if (dead || (width === canvas.clientWidth && height === canvas.clientHeight)) return
    // Resizing clears the drawing buffer. Draw and project the labels before
    // this paint, including when the animation clock is paused.
    cancel()
    resize()
    draw(performance.now())
  })
  const visibility = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting
    if (visible) request()
    else cancel()
  })
  function changed() {
    if (document.hidden) cancel()
    else request()
  }
  function dispose() {
    if (dead) return
    dead = true
    cancel()
    visibility.disconnect()
    size.disconnect()
    document.removeEventListener('visibilitychange', changed)
    canvas.removeEventListener('webglcontextlost', lost)
    gui.dispose()
  }
  size.observe(canvas)
  visibility.observe(canvas)
  document.addEventListener('visibilitychange', changed)
  canvas.addEventListener('webglcontextlost', lost)
  resize()
  request()
  return {
    update(next) {
      if (
        next.delivery === current.delivery &&
        next.night === current.night &&
        next.playing === current.playing &&
        next.sign === current.sign &&
        next.states.every((s, i) => s === current.states[i])
      )
        return
      if (next.delivery !== current.delivery) trip = next.delivery && next.playing ? 0 : rest
      if (!next.playing || !current.playing) last = 0
      current = next
      request()
    },
    move(dx, dy) {
      view.yaw = clamp(view.yaw + dx * 0.003, -0.82, 0.08)
      view.pitch = clamp(view.pitch + dy * 0.002, 0.32, 0.72)
      request()
    },
    reset() {
      Object.assign(view, home)
      request()
    },
    dispose,
  }
}
