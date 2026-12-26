import { defineComponent, h, shallowRef, watch, type Component } from 'vue'
import type { JAgentClient } from './client'

// A host may replace the client on account or tenant changes. Never reuse a previous client’s view.
export function scoped<T extends Component>(component: T, name: string): T {
  return defineComponent({
    name,
    inheritAttrs: false,
    props: { client: Object as () => JAgentClient },
    setup(props, { attrs, slots, expose }) {
      const inner = shallowRef<Record<string, unknown>>()
      let generation = 0
      watch(
        () => props.client,
        () => {
          generation++
        },
        { flush: 'sync' },
      )
      expose(
        new Proxy(
          {},
          {
            get: (_, key) => (typeof key === 'string' ? inner.value?.[key] : undefined),
            has: (_, key) => !!inner.value && key in inner.value,
          },
        ),
      )
      return () =>
        h(component as Component, { ...attrs, client: props.client, key: generation, ref: inner }, slots)
    },
  }) as unknown as T
}
