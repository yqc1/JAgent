import { inject, provide, type InjectionKey, type App } from 'vue'
import { createJAgentClient, type JAgentClient, type JAgentOptions } from './client'
export type Theme = 'light' | 'dark' | 'auto'
export type JAgentPage = 'chat' | 'panels' | 'board' | 'runs'
export interface ComponentOptions {
  client?: JAgentClient
  theme?: Theme
}
export type JAgentConfig = JAgentOptions | JAgentClient
const key: InjectionKey<JAgentClient> = Symbol('JAgent')
function resolve(config: JAgentConfig) {
  return 'call' in config ? config : createJAgentClient(config)
}
export function provideJAgent(config: JAgentConfig = {}) {
  const client = resolve(config)
  provide(key, client)
  return client
}
export function useJAgent(client?: JAgentClient) {
  return client ?? inject(key, undefined) ?? createJAgentClient()
}
export function installClient(app: App, config: JAgentConfig) {
  app.provide(key, resolve(config))
}
