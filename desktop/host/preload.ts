import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge, Invoke, Notice } from '../shared/contracts'

let counter = 0
const listeners = new Map<number, (notice: Notice) => void>()
ipcRenderer.on('jagent:notice', (_, key: number, notice: Notice) => listeners.get(key)?.(notice))

const api: Bridge = {
  web: (method, input) => ipcRenderer.invoke('web:' + method, input),
  access: () => ipcRenderer.invoke('account:access'),
  resume: (manual) => ipcRenderer.invoke('account:resume', manual),
  cliGuide: () => ipcRenderer.invoke('account:cli-guide'),
  onLock(listener) {
    const onLock = () => listener()
    ipcRenderer.on('account:locked', onLock)
    return () => {
      ipcRenderer.removeListener('account:locked', onLock)
    }
  },
  identity: (action) => ipcRenderer.invoke('account:github', action),
  pickLocal: (kind) => ipcRenderer.invoke('local:choose', kind),
  pickKnowledgeFile: (namespace, database) => ipcRenderer.invoke('knowledge:choose', namespace, database),
  vision: (namespace, operation, input) => ipcRenderer.invoke('vision:invoke', namespace, operation, input),
  openLocal: (request) => ipcRenderer.invoke('local:open', request),
  sessionAccess: (namespace, session, level) =>
    ipcRenderer.invoke('local:permission', namespace, session, level),
  showLocal: () => ipcRenderer.invoke('local:reveal'),
  clearLocal: () => ipcRenderer.send('local:clear'),
  modelBook: () => ipcRenderer.invoke('models:read'),
  resetModels: () => ipcRenderer.invoke('models:reset'),
  testModel: (item) => ipcRenderer.invoke('models:test', item),
  listModels: (item) => ipcRenderer.invoke('models:list', item),
  pickModelFile: (kind) => ipcRenderer.invoke('models:file', kind),
  applyModels: (book) => ipcRenderer.invoke('models:apply', book),
  call: ((method: string, payload?: unknown) => ipcRenderer.invoke('jagent:call', method, payload)) as Invoke,
  appearance: (mode) => ipcRenderer.send('jagent:appearance', mode),
  connect: (kind) => ipcRenderer.invoke('jagent:connect', kind),
  watch(topic, id, cursor, listener) {
    const key = ++counter
    listeners.set(key, listener)
    ipcRenderer.send('jagent:watch', key, topic, id, cursor)
    return () => {
      listeners.delete(key)
      ipcRenderer.send('jagent:unwatch', key)
    }
  },
}

contextBridge.exposeInMainWorld('jagent', Object.freeze(api))
