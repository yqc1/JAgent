import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  createKnowledgeClient,
  type KnowledgeAttachment,
  type KnowledgeResponse,
} from '../../../sdk/shared/knowledge'
import type { Runtime } from '../../shared/contracts'
import type { Page } from '../controller'

export type ChatSource = { text: string; answer: boolean; excerpt: boolean }

export type Entry = {
  library?: string
  draft?: string
  ref?: string
  message?: ChatSource
  pick?: boolean
  model?: string
}

export function useKnowledgeDesk(runtime: Runtime, page: Page, go: (page: Page) => void, session: string) {
  const [entry, setEntry] = useState<Entry>({})
  const [attachment, setAttachment] = useState<KnowledgeAttachment>()
  const [queue, setQueue] = useState<KnowledgeResponse['inbox']>([])
  const call = useMemo(
    () =>
      createKnowledgeClient((operation, input) =>
        window.jagent.call('knowledge', { namespace: runtime.namespace, operation, input }),
      ),
    [runtime.namespace],
  )
  const refresh = useCallback(async () => {
    if (!runtime.personal) return
    try {
      setQueue(await call('inbox'))
    } catch {
      setQueue([])
    }
  }, [runtime.personal, call])
  useEffect(() => {
    void refresh()
  }, [refresh, page])
  useEffect(() => {
    setAttachment((previous) => (previous?.session === session ? previous : undefined))
  }, [session])
  return {
    entry,
    call,
    queue,
    refresh,
    open: (intent: Entry = {}) => {
      setEntry(intent)
      go('knowledge')
    },
    cancelMessage: () => {
      setEntry({})
      go('chat')
    },
    attach: (value: KnowledgeAttachment) => {
      setAttachment(value)
      go('chat')
    },
    clear: () => setAttachment(undefined),
    attachment: attachment?.session === session ? attachment : undefined,
  }
}
