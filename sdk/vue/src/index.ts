import type { App } from 'vue'
import { installClient, type JAgentConfig } from './context'
import { scoped } from './scope'
import { Widget as JAgentWidget } from './widgetComponent'
export { JAgentWidget }
export { default as JAgentProse } from './Prose.vue'
export { mountJAgentWidget } from './mount'
export type * from './widget'
import Workbench from './JAgentWorkbench.vue'
import Chat from './JAgentChat.vue'
import Panel from './JAgentPanel.vue'
import Board from './JAgentBoard.vue'
import Review from './JAgentTeamReview.vue'
import JAgentKnowledgeReview from './JAgentKnowledgeReview.vue'
import JAgentKnowledgeCitation from './JAgentKnowledgeCitation.vue'
export { JAgentKnowledgeReview, JAgentKnowledgeCitation }
export { useKnowledgeReview } from './useKnowledge'
export type { KnowledgeReviewProps, KnowledgeCitationProps, KnowledgeProps } from './useKnowledge'
export { createKnowledgeClient } from '../../shared/knowledge'
export type * from '../../shared/knowledge'
export const JAgentTeamReview: typeof Review = /* @__PURE__ */ scoped(Review, 'JAgentTeamReview')
export { useTeamReview, type TeamReviewProps } from './useTeamReview'
import Activity from './JAgentActivity.vue'
import Run from './JAgentRun.vue'
export const JAgentWorkbench: typeof Workbench = /* @__PURE__ */ scoped(Workbench, 'JAgentWorkbench')
export const JAgentChat: typeof Chat = /* @__PURE__ */ scoped(Chat, 'JAgentChat')
export const JAgentPanel: typeof Panel = /* @__PURE__ */ scoped(Panel, 'JAgentPanel')
export const JAgentBoard: typeof Board = /* @__PURE__ */ scoped(Board, 'JAgentBoard')
export const JAgentActivity: typeof Activity = /* @__PURE__ */ scoped(Activity, 'JAgentActivity')
export const JAgentRun: typeof Run = /* @__PURE__ */ scoped(Run, 'JAgentRun')
export { createAgUiClient, type AgUiClient, type AgUiOptions } from './agui'
export { createJAgentClient, JAgentError } from './client'
export type { JAgentClient, JAgentOptions, CallArgs, RequestOptions } from './client'
export const JAgentPlugin = {
  install(app: App, config: JAgentConfig = {}) {
    installClient(app, config)
    const components = {
      JAgentWidget,
      JAgentWorkbench,
      JAgentChat,
      JAgentPanel,
      JAgentBoard,
      JAgentTeamReview,
      JAgentKnowledgeReview,
      JAgentKnowledgeCitation,
      JAgentActivity,
      JAgentRun,
    }
    for (const [name, component] of Object.entries(components)) {
      if (!app.component(name)) app.component(name, component)
    }
  },
}
export { useJAgent, provideJAgent } from './context'
export type { JAgentConfig, JAgentPage, Theme, ComponentOptions } from './context'
export type * from '../../shared/protocol'
