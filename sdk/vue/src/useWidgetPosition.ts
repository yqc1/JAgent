import { computed, onMounted, onScopeDispose, ref, watch } from 'vue'
import type { WidgetProps, WidgetPlacement } from './widget'

type Drag = {
  started: number
  pointer: number
  dx: number
  dy: number
  originX: number
  originY: number
  width: number
  height: number
}
type Placement = { side: WidgetPlacement; bottom: number }

const bounded = (n: number, limit: number) => Math.max(0, Math.min(n, limit))
const inset = (value: number | undefined) =>
  value !== undefined && Number.isFinite(value) ? Math.max(0, value) : 24

/** Events stay on the launcher. The page remains usable, including while the assistant is open. */
export function useWidgetPosition(
  props: Readonly<WidgetProps>,
  moved: (side: WidgetPlacement, bottom: number) => void,
) {
  const viewport = ref({ width: 0, height: 0, x: 0, y: 0 })
  const dock = ref<Placement>()
  const floating = ref<{ left: number; top: number }>()
  const side = computed(() => dock.value?.side ?? props.placement ?? 'bottom-right')
  const horizontal = computed(() => Math.min(inset(props.offset?.[0]), viewport.value.width / 4))
  const vertical = computed(() => Math.min(inset(props.offset?.[1]), viewport.value.height / 4))
  const style = computed(() => {
    const { width, height, x, y } = viewport.value
    return {
      left: x + 'px',
      top: y + 'px',
      width: width + 'px',
      height: height + 'px',
      zIndex: props.zIndex ?? 1000,
      '--jg-widget-gap-x': horizontal.value + 'px',
      '--jg-widget-gap-y': vertical.value + 'px',
      '--jg-widget-bottom': (dock.value?.bottom ?? vertical.value) + 'px',
    }
  })
  const dragStyle = computed(() =>
    floating.value ? { left: floating.value.left + 'px', top: floating.value.top + 'px' } : undefined,
  )
  let drag: Drag | undefined
  let suppressClick = false
  let tap: ReturnType<typeof setTimeout> | undefined
  function readView() {
    const v = window.visualViewport
    viewport.value = {
      width: v?.width ?? window.innerWidth,
      height: v?.height ?? window.innerHeight,
      x: v?.offsetLeft ?? 0,
      y: v?.offsetTop ?? 0,
    }
  }
  onMounted(() => {
    readView()
    window.addEventListener('resize', readView)
    window.visualViewport?.addEventListener('resize', readView)
    window.visualViewport?.addEventListener('scroll', readView)
  })
  onScopeDispose(() => {
    clearTimeout(tap)
    if (typeof window === 'undefined') return
    window.removeEventListener('resize', readView)
    window.visualViewport?.removeEventListener('resize', readView)
    window.visualViewport?.removeEventListener('scroll', readView)
  })
  function cancel() {
    drag = undefined
    floating.value = undefined
  }
  function reset() {
    clearTimeout(tap)
    cancel()
    dock.value = undefined
  }
  watch([() => props.placement, () => props.offset?.[0], () => props.offset?.[1]], reset)
  function down(e: PointerEvent) {
    clearTimeout(tap)
    suppressClick = false
    if (!props.draggable || !e.isPrimary || e.button !== 0) return
    const launcher = e.currentTarget as HTMLButtonElement
    const { width, height, left, top } = launcher.getBoundingClientRect()
    drag = {
      started: e.timeStamp,
      pointer: e.pointerId,
      dx: e.clientX - left,
      dy: e.clientY - top,
      originX: e.clientX,
      originY: e.clientY,
      width,
      height,
    }
    launcher.setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.pointer) return
    if (!floating.value && Math.hypot(e.clientX - drag.originX, e.clientY - drag.originY) < 6) return
    const { x, y, width, height } = viewport.value
    floating.value = {
      left: bounded(e.clientX - drag.dx - x, width - drag.width),
      top: bounded(e.clientY - drag.dy - y, height - drag.height),
    }
    suppressClick = true
  }
  function snap(next: WidgetPlacement, bottom: number, height: number) {
    dock.value = { side: next, bottom: Math.round(bounded(bottom, viewport.value.height - height)) }
    moved(dock.value.side, dock.value.bottom)
  }
  function up(e: PointerEvent, activate: () => void) {
    if (!drag || e.pointerId !== drag.pointer) return
    if (floating.value) {
      const v = viewport.value
      snap(
        floating.value.left + drag.width / 2 < v.width / 2 ? 'bottom-left' : 'bottom-right',
        v.height - floating.value.top - drag.height,
        drag.height,
      )
    } else if (
      e.pointerType === 'touch' &&
      e.timeStamp - drag.started < 500 &&
      Math.hypot(e.clientX - drag.originX, e.clientY - drag.originY) < 6
    ) {
      // Chromium sometimes suppresses the next synthesized click directly after dragging.
      // Give native activation priority and re-check that the same launcher is still under the touch.
      const button = e.currentTarget as HTMLButtonElement
      const { clientX, clientY } = e
      tap = setTimeout(() => {
        if (button.isConnected && button.ownerDocument.elementFromPoint(clientX, clientY) === button)
          activate()
      }, 120)
    }
    cancel()
  }
  function keys(e: KeyboardEvent) {
    if (!props.draggable || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const bottom = viewport.value.height + viewport.value.y - box.bottom
    const dy = e.key === 'ArrowUp' ? 32 : e.key === 'ArrowDown' ? -32 : 0
    e.preventDefault()
    e.stopPropagation()
    snap(
      e.key === 'ArrowLeft' ? 'bottom-left' : e.key === 'ArrowRight' ? 'bottom-right' : side.value,
      bottom + dy,
      box.height,
    )
  }
  function consume(e: MouseEvent) {
    clearTimeout(tap)
    const ignored = suppressClick && e.detail !== 0
    suppressClick = false
    return ignored
  }
  const shortView = computed(() => viewport.value.height < 584)
  return { side, style, shortView, dragStyle, reset, down, move, up, keys, cancel, consume }
}
