import { createApp, h, shallowRef, type Component } from 'vue'
import type { MountedWidget, MountWidgetOptions, WidgetHandle } from './widget'
import { Widget } from './widgetComponent'

let count = 0
/** Framework-neutral bootstrap for a page shell that already has Vue 3.5. */
export function mountJAgentWidget(options: MountWidgetOptions = {}): MountedWidget {
  if (typeof document === 'undefined' || !document.body) throw new Error('在页面挂载后调用 mountJAgentWidget')
  const anchor = document.createElement('div')
  anchor.setAttribute('data-jagent-widget-mount', '')
  anchor.style.display = 'contents'
  document.body.appendChild(anchor)
  const state = shallowRef<MountWidgetOptions>({ ...options })
  const child = shallowRef<WidgetHandle>()
  let alive = true
  function update(changes: Partial<MountWidgetOptions>) {
    if (!alive) return
    const scope =
      Object.hasOwn(changes, 'client') && changes.client !== state.value.client
        ? { record: undefined, sessionId: undefined }
        : undefined
    state.value = { ...state.value, ...scope, ...changes }
  }
  const app = createApp({
    name: 'JAgentWidgetHost',
    setup() {
      return () => {
        const { onOpenChange, onSessionChange, onWorkerChange, onModelChange, slots, ...props } = state.value
        return h(
          Widget as Component,
          {
            ...props,
            ref: child,
            'onUpdate:open': (open: boolean) => {
              update({ open })
              onOpenChange?.(open)
            },
            'onUpdate:sessionId': (sessionId: string) => onSessionChange?.(sessionId),
            'onUpdate:model': (model: string) => onModelChange?.(model),
            'onUpdate:worker': (worker: string) => onWorkerChange?.(worker),
          },
          slots ? { ...slots } : undefined,
        )
      }
    },
  })
  app.config.idPrefix = 'jagent-float-' + ++count
  try {
    app.mount(anchor)
  } catch (error) {
    anchor.remove()
    throw error
  }
  return {
    open: (text) => child.value?.open(text),
    close: () => child.value?.close(),
    toggle: () => child.value?.toggle(),
    focus: () => child.value?.focus(),
    setDraft: (text) => child.value?.setDraft(text),
    newSession: () => child.value?.newSession(),
    showPanel: (id, title) => child.value?.showPanel(id, title),
    back: () => child.value?.back(),
    resetPosition: () => child.value?.resetPosition(),
    update,
    unmount() {
      if (!alive) return
      alive = false
      app.unmount()
      anchor.remove()
    },
  }
}
