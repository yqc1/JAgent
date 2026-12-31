import { memo, useLayoutEffect, useRef } from 'react'
import type { Lane } from './crew-motion'
import { drawScene } from './crew-scene'

type Props = { lanes: Lane[]; animate: boolean; dark: boolean; highlighted: number }

// Rendering never drives the scheduler. A stream of text deltas must neither
// restart the lights nor trigger React updates at animation frame rate.
export const CrewScene = memo(
  function CrewScene({ lanes, animate, dark, highlighted }: Props) {
    const surface = useRef<HTMLCanvasElement>(null)
    const seconds = useRef(0)
    useLayoutEffect(() => {
      const canvas = surface.current!
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      let pixelRatio = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
      let request = 0
      let last = 0
      let scale = 0
      let width = 0,
        height = 0
      const paint = () => drawScene(ctx, lanes, width, height, seconds.current, dark, highlighted)
      const frame = (now: number) => {
        if (now - last >= 1000 / 30 - 1) {
          if (scale !== Math.min(window.devicePixelRatio, 2)) return resize()
          if (last) seconds.current += Math.min(0.1, (now - last) / 1000)
          last = now
          paint()
        }
        request = requestAnimationFrame(frame)
      }
      const resize = () => {
        cancelAnimationFrame(request)
        width = canvas.clientWidth
        height = canvas.clientHeight
        if (!width || !height) return
        scale = Math.min(window.devicePixelRatio, 2)
        const pixelsX = Math.round(width * scale),
          pixelsY = Math.round(height * scale)
        if (canvas.width !== pixelsX) canvas.width = pixelsX
        if (canvas.height !== pixelsY) canvas.height = pixelsY
        ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0)
        paint()
        if (animate) {
          last = performance.now()
          request = requestAnimationFrame(frame)
        }
      }
      // Moving between monitors can change pixel density without a layout change.
      const densityChanged = () => {
        pixelRatio = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`)
        pixelRatio.addEventListener('change', densityChanged, { once: true })
        resize()
      }
      pixelRatio.addEventListener('change', densityChanged, { once: true })
      const observer = new ResizeObserver(resize)
      observer.observe(canvas)
      return () => {
        pixelRatio.removeEventListener('change', densityChanged)
        observer.disconnect()
        cancelAnimationFrame(request)
      }
    }, [lanes, animate, dark, highlighted])
    return <canvas ref={surface} className="crew-scene" aria-hidden="true" />
  },
  (a, b) =>
    a.animate === b.animate &&
    a.dark === b.dark &&
    a.highlighted === b.highlighted &&
    a.lanes.length === b.lanes.length &&
    a.lanes.every((lane, i) => lane === b.lanes[i]),
)
