import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Anchor, OfficeFrame, Station } from './scene/runtime.js'
import { hitSeat, labelPositions, pathBetween } from './state'

// Head and foot positions in the neutral, data-free render. Only used when WebGL is unavailable.
const stillAnchors = [
  [0.203, 0.497, 0.193],
  [0.235, 0.593, 0.195],
  [0.665, 0.28, 0.193],
  [0.775, 0.302, 0.194],
  [0.794, 0.478, 0.18],
  [0.405, 0.689, 0.183],
]

type Props = {
  frame: OfficeFrame
  reset: number
  route?: { from: string; to: string }
  children: ReactNode
  onFallback: () => void
}

function pins(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLButtonElement>('.office-pin'))
}

function place(root: HTMLElement, anchors: Anchor[]) {
  const elements = pins(root)
  const heads = elements.map((pin) => ({
    ...anchors[Number(pin.dataset.seat)],
    w: pin.offsetWidth,
    h: pin.offsetHeight,
  }))
  const width = root.clientWidth
  const points = labelPositions(heads, width, root.clientHeight)
  const route = root.querySelector<SVGPathElement>('.office-route .office-path')
  if (route) {
    const lookup = (id?: string) => points[elements.findIndex((pin) => pin.dataset.task === id)]
    const from = lookup(route.dataset.from),
      to = lookup(route.dataset.to)
    const d = from && to ? pathBetween(from, to, width, points, root.clientHeight) : ''
    if (route.getAttribute('d') !== d) route.setAttribute('d', d)
  }
  elements.forEach((pin, i) => {
    const { x, y } = points[i]
    pin.style.transform = 'translate(' + Math.round(x) + 'px,' + Math.round(y) + 'px)'
    pin.style.setProperty('--tip', Math.max(8, Math.min(heads[i].w - 8, heads[i].x - x)) + 'px')
  })
}

export function OfficeStage({ frame, reset, children, onFallback, route }: Props) {
  const stage = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const scene = useRef<Station | null>(null)
  const latest = useRef(frame)
  const positions = useRef<Anchor[]>([])
  const [renderer, setRenderer] = useState<'3d' | 'still'>()
  const [poster, setPoster] = useState<string>()
  const drag = useRef<{ id: number; x: number; y: number; distance: number } | null>(null)
  useLayoutEffect(() => {
    latest.current = frame
    scene.current?.update(frame)
    if (positions.current.length && stage.current) place(stage.current, positions.current)
  }, [frame, renderer])
  useEffect(() => scene.current?.reset(), [reset])

  useEffect(() => {
    const surface = canvas.current!,
      area = stage.current!
    let alive = true,
      ready = false,
      failed = false
    let observer: ResizeObserver | undefined
    const show = (points: Anchor[]) => {
      positions.current = points
      place(area, points)
    }
    const fallback = () => {
      if (!alive || failed) return
      failed = true
      scene.current = null
      onFallback()
      setRenderer('still')
      void import('./scene/still.webp?inline')
        .then(({ default: url }) => {
          if (alive) setPoster(url)
        })
        .catch(() => {
          if (alive) setPoster('')
        })
      observer = new ResizeObserver(() => {
        const w = area.clientWidth,
          h = area.clientHeight
        const scale = Math.max(w / 16, h / 9)
        show(
          stillAnchors.map(([x, y, height]) => ({
            x: w / 2 + (x - 0.5) * scale * 16,
            y: h / 2 + (y - 0.5) * scale * 9,
            height: height * scale * 9,
          })),
        )
      })
      observer.observe(area)
    }
    async function init() {
      const { createStation } = await import('./scene/runtime.js')
      if (!alive) return
      const context = surface.getContext('webgl2', { alpha: false, powerPreference: 'high-performance' })
      if (!context) return fallback()
      try {
        scene.current = createStation(
          surface,
          latest.current,
          (points) => {
            if (!alive) return
            show(points)
            if (!ready) {
              ready = true
              setRenderer('3d')
            }
          },
          fallback,
        )
      } catch {
        context.getExtension('WEBGL_lose_context')?.loseContext()
        fallback()
      }
    }
    void init().catch(fallback)
    return () => {
      alive = false
      observer?.disconnect()
      scene.current?.dispose()
      scene.current = null
    }
  }, [onFallback])

  return (
    <div className="office-stage" ref={stage} data-renderer={renderer}>
      {!renderer && (
        <span className="office-loading" role="status">
          正在打开办公室…
        </span>
      )}
      {poster && <img src={poster} alt="" draggable={false} />}
      <canvas
        ref={canvas}
        aria-hidden="true"
        onPointerDown={(e) => {
          if (e.button !== 0 || !e.isPrimary) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, distance: 0 }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d || d.id !== e.pointerId) return
          const dx = e.clientX - d.x,
            dy = e.clientY - d.y
          d.distance += Math.hypot(dx, dy)
          if (d.distance > 4) scene.current?.move(dx, dy)
          d.x = e.clientX
          d.y = e.clientY
        }}
        onLostPointerCapture={() => {
          drag.current = null
        }}
        onPointerUp={(e) => {
          const d = drag.current
          drag.current = null
          if (!d || d.id !== e.pointerId || d.distance > 4 || !stage.current) return
          const rect = e.currentTarget.getBoundingClientRect()
          const x = e.clientX - rect.left,
            y = e.clientY - rect.top
          const buttons = pins(stage.current)
          const seat = hitSeat(
            x,
            y,
            positions.current,
            buttons.map((btn) => Number(btn.dataset.seat)),
          )
          buttons.find((btn) => Number(btn.dataset.seat) === seat)?.click()
        }}
      />
      {route && (
        <svg className="office-route" aria-hidden="true">
          <defs>
            <marker
              id="delivery-tip"
              viewBox="0 0 10 10"
              refX="9"
              refY="5"
              markerWidth="5"
              markerHeight="5"
              orient="auto"
            >
              <polygon points="0,0 10,5 0,10 2.5,5" fill="#ffe1a4" />
            </marker>
          </defs>
          <path
            className={'office-path' + (frame.playing && renderer === '3d' ? ' moving' : '')}
            data-from={route.from}
            data-to={route.to}
            markerEnd="url(#delivery-tip)"
          />
        </svg>
      )}
      {children}
      {renderer === 'still' && (
        <span className="office-fallback">{poster === '' ? '简洁视图' : '静态场景'}</span>
      )}
    </div>
  )
}
