# @jagent/vue

将悬浮小机器人、会话、业务面板、团队协作和运行审批嵌入已有 Vue 3 应用。组件使用宿主的 Vue 实例，提供 TypeScript 类型、ES 模块和浏览器全局脚本。无需安装 Electron 或 React。

## 快速接入悬浮小机器人

在已有 Vue 3.5 项目中安装本地包。0.12.0 版本包含样式的 TypeScript 声明，无需额外配置 Vite 全局类型。Java 0.12.0 服务通过宿主网关提供接口，默认访问同源 `/api/jagent`。普通用户打开页面时只显示悬浮入口，第一次展开才初始化对话。组件不会读取页面 DOM 或自动发起模型请求。

```sh
npm install ./jagent-vue-0.12.0.tgz
```

在布局组件中放一个实例，路由变化时更新关联单据。以下示例使用体验包的 `finance` 角色。换成你的 Java 服务注册的角色即可。省略 `worker` 时可从服务端角色列表选择。

```vue
<script setup lang="ts">
import { JAgentWidget } from '@jagent/vue'
import '@jagent/vue/style.css'
</script>

<template>
  <JAgentWidget worker="finance" title="差旅助手" />
</template>
```

网关路径不同或需要动态鉴权时，使用 `app.use(JAgentPlugin, options)`，也可以把 `createJAgentClient(options)` 的结果作为 `:client` 传入。服务端令牌和模型密钥始终留在后端。体验包中可直接运行的业务组件是 `example/TravelAssistant.vue`。

### 水滴外观与旧版兼容

0.4.0 默认使用 `skin="water"`。水滴图形内嵌在 SDK 内，透明底图随 JS 一起加载，无需单独配置图片服务器。普通窗口默认宽 392 像素、高 472 像素。收起和展开都可以点水滴。放大模式、可用高度不足或使用自定义入口时，展开后隐藏入口并保留标题栏的收起按钮。需要 0.3.0 外观时指定 `skin="classic"`。

- `WidgetAction.placement` 选择操作位置。`bar` 是默认快捷栏，`menu` 放在输入框左下方的加号中，`record` 用当前单号作为入口。只配置一个单号入口。旧版样式将操作放在快捷栏。
- `#welcome` 额外提供 `ask(text)`，会发起一次真实请求并经过 `beforeSend`。请只绑定到用户主动点击的操作。需要只填入输入框时使用 `api.setDraft(text)`。普通 `prompt` 仍然只填写，不发送。
- 关联单据时，`history` 可在水滴标题栏显示本单最近六次成功提问，按角色和单号在组件内存中分开存放。点提问只会填入输入框。卸载和更换客户端会清空记录。
- `#message` 提供 `message` 和 `last`，可以只对最新一条回复渲染操作卡。其余消息可用独立导出的 `JAgentProse` 组件展示文本和原文。示例里的归属项目卡由宿主实现，依赖差旅服务提供的元数据与项目选项。通用机器人不会向其他业务系统注入报销字段。

### 把建议填入宿主表单

体验包中的 `example/TravelCheck.vue` 通过宿主回调向 `JAgentPanel` 填写一项草稿。`draftValue(recordId, field)` 读取当前记录的输入。`setDraftField(recordId, field, value, expected?)` 在单号、字段、值和可选的原值校验通过后返回 true。记录已切换、正在执行、字段只读或选项无效时会返回 false。只更新本地草稿，不触发业务提交和审批。

```typescript
// panelRef 是宿主页面的 JAgentPanel 引用。
// 填写前要求项目为空，撤销前要求内容仍是刚才写入的值。
const value = 'P-204 · 青岚交付'
const changed = panelRef.value?.setDraftField('BX-1043', 'project', value, '')
if (changed) panelRef.value?.setDraftField('BX-1043', 'project', '', value)
```

### 业务扩展

```vue
<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  JAgentWidget,
  type BeforeSend,
  type WidgetAction,
  type WidgetHandle,
  type WidgetScope,
} from '@jagent/vue'
import '@jagent/vue/style.css'

const props = defineProps<{ claimId: string }>()
const emit = defineEmits<{ team: [claim: string] }>()
const robot = ref<WidgetHandle>()
const opened = ref(false)
const record = computed(() => ({ panelId: 'travel', recordId: props.claimId }))
const actions: WidgetAction[] = [
  { id: 'receipt', label: '单据详情', icon: 'sheet', panel: true },
  { id: 'team', label: '组队核对', icon: 'users' },
  { id: 'check', label: '检查材料', prompt: '这张单还缺什么？' },
]
const beforeSend: BeforeSend = ({ text, signal }) => {
  if (signal.aborted) return false
  return text.trim()
}
function onAction(action: WidgetAction, { api, record }: WidgetScope) {
  if (action.id === 'team' && record) {
    api.close()
    emit('team', record.recordId)
  }
}
</script>

<template>
  <button type="button" @click="robot?.open('请核对这张单据')">问助手</button>
  <JAgentWidget
    ref="robot"
    v-model:open="opened"
    title="差旅助手"
    worker="finance"
    worker-label="财务核对员"
    :record="record"
    :actions="actions"
    :before-send="beforeSend"
    @action="onAction"
  >
    <template #panel="{ id, record, api }">
      <section v-if="id === 'receipt'">
        <h3>单据 {{ record?.recordId }}</h3>
        <button type="button" @click="api.setDraft('请核对这张单的材料')">带着单据提问</button>
      </section>
    </template>
  </JAgentWidget>
</template>
```

`record` 只发送 `panelId` 和 `recordId`。需要 Java 业务模块注册对应的记录查询和助手。关联记录不复用普通会话历史，切换单据时各自的对话和草稿会在组件内存中保留。需要普通对话时省略 `record`。页面切换时可用 `:visible="false"` 隐藏入口，保留进行中的运行和草稿。退出登录或切换租户时使用新客户端和新的组件 `key`。

| 需求           | 可用扩展点                                                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 自定义品牌     | `skin`、`title`、`greeting`、`description`、`worker-label`、`placeholder`、`#launcher`、`#avatar`、`#welcome`                                                                               |
| 操作与业务面板 | `suggestions`、`actions`、`@action(action, scope)`、`#panel`、`#toolbar`、`#actions`、`#composer`                                                                                           |
| 发送前校验     | `before-send` 收到 `{ text, worker, model, record, signal }`，允许异步返回。返回 false 会保留草稿且不发请求，返回字符串替换消息，无返回值按原文发送。用 signal 取消旧校验                   |
| 对话与运行     | `#message`、`#approval`、`@start(runId, sessionId)`、`@complete(result, sessionId)`、`@status-change`、`@unavailable`。状态为 `idle`、`sending`、`running` 或 `approval`                    |
| 位置与层级     | `placement="bottom-left"` 或 `bottom-right`，`:offset="[24, 24]"` 为水平和底边的像素间距，`:z-index="1000"`，`:draggable="false"` 禁止拖动，`@move(side, bottom)` 可由宿主保存位置          |
| 界面行为       | `v-model:open`、`:history="true"`、`v-model:session-id`、`badge`、`clearable-record`、`@clear-record`。默认 Enter 发送，Shift + Enter 换行。`:enter-to-send="false"` 改用 Ctrl 或 ⌘ + Enter |
| 样式和挂载点   | `theme`、`class`、`style`、`teleport="#overlay"`。默认挂在 body 下以避开父容器裁切。`:teleport="false"` 保留在原位置。覆盖主题变量时请直接传给组件或设置在目标容器上                        |

插槽会收到 `{ api, client, record, status, unread, expanded }`。`#panel` 另有 `id`，`#actions` 有 `actions` 和 `choose`，`#message` 有 `message`，`#approval` 有 `approval`，`#composer` 有 `sessionId`。`#launcher` 只替换可访问按钮内部的图形，请勿嵌套按钮。自定义业务组件可以使用 Vue 的依赖注入、路由和现有设计系统。`#approval` 保留 SDK 的批准与拒绝操作，宿主负责如实呈现业务内容。

`ref` 暴露 `open(draft?)`、`close()`、`toggle()`、`focus()`、`setDraft(text)`、`newSession()`、`showPanel(id, title?)`、`back()` 与 `resetPosition()`。`open(text)`、`setDraft(text)` 和快捷操作里的 `prompt` 只预填问题。收起后运行仍然继续，有未读回复时显示角标，待审批显示感叹号。键盘聚焦悬浮入口后可以用方向键换边和移动，Esc 依次返回对话、恢复大小或收起。

支持组件级变量 `--jagent-launcher-size`、`--jagent-widget-width`、`--jagent-widget-height`、`--jagent-widget-radius` 和通用主题变量。窄屏会自动约束面板大小。

### 在应用入口用一行代码挂载

```ts
import { mountJAgentWidget } from '@jagent/vue'
import '@jagent/vue/style.css'

const bot = mountJAgentWidget({ worker: 'finance', title: '差旅助手' })
```

`bot` 提供相同的控制方法，另外支持 `bot.update({ record: { panelId: 'travel', recordId: 'BX-1043' } })` 和 `bot.unmount()`。传入不同的 `client` 会重建实例并清除旧关联及会话编号。可在配置中传 `onAction`、`onComplete`、`onStatusChange`、`onOpenChange` 等事件，以及用 Vue 的 `h` 返回节点的 `slots`。该入口创建独立 Vue 应用。若需复用当前应用的 Router、Pinia 或依赖注入，请选择模板组件。服务端渲染项目仅在浏览器挂载后调用函数式入口。

## AG-UI 文本会话

已有 AG-UI 服务可以复用悬浮入口。以下示例假设当前业务应用在同源地址验证登录和访问权限。

```ts
import { createAgUiClient, mountJAgentWidget } from '@jagent/vue'
import '@jagent/vue/style.css'

const client = createAgUiClient({ url: '/api/assistant', worker: 'ag-ui' })
const widget = mountJAgentWidget({ client, worker: 'ag-ui', title: '业务助手' })
function disconnect() {
  widget.unmount()
  client.dispose()
}
```

退出登录、切换账号或卸载页面时调用 `disconnect()`。适配器只支持 POST + SSE 文本回复、取消、超时、内存会话和分支。不会执行前端工具，不处理业务审批和中断恢复。使用任务协作、操作面板和复核时需要 JAgent 的业务接口。

## 接入一张业务单据

### 团队复核

[下载独立 Spring + Vue 示例](https://github.com/yqc1/JAgent/releases/download/v0.12.0/JAgent-Spring-Vue-0.12.0.zip) · [补货交期](https://yqc1.github.io/JAgent/?case=stock&lang=zh) · [差旅归属](https://yqc1.github.io/JAgent/?case=travel&lang=zh)

工作区按服务端绑定的记录复用。刷新后使用服务端返回的 `board.id`。来源版本变化时 `staleTasks` 列出需要更新的任务。`changes` 内的 `previous` 用于显示与上一版的差异，`before` 用于核对草稿原值。调用 `JAgentPanel` 的 `patchDraft(recordId, changes)` 时，所有目标字段必须仍与原值一致。第三个参数为 true 表示撤销，只有当前值仍与填入值一致时才会恢复。两种操作都不会提交业务表单。

`JAgentTeamReview` 可单独挂载，也能放在 `JAgentWidget` 的 `#panel` 内。示例见 `example/TravelAssistant.vue`。使用已有的 `client`、`record`、`preset` 和 `goal`，通过 `v-model:board-id` 保留工作区编号。组件支持 `locale="zh"` 或 `locale="en"`，文字材料由宿主提供。使用 `@workspace` 传递当前工作区给完整任务板。

服务端需要提供 `projections.review`，至少包含当前面板标识 `panelId`、单据标识 `recordId`、证据版本、可选项目及凭证、已确认值和提交状态。`#evidence` 可展示宿主凭证，`#choices` 可扩展选择方式，`#result` 可替换验收结果。`fillDraft(record, review)` 应在宿主校验当前记录和原值后更新草稿，返回布尔值。发生冲突返回 false，界面保留已验收结果，不覆盖现有输入。

在「查看交接记录」里，按「当前交付」和「历史交付」查找文件编号、版本和原文。凭证变动后，受影响的文件和结论会移到「待重新核对」。只有收件任务的交接记录能对应当前指派和确切文件时，才会标注「输入含原文」或「输入含摘录」。这些标注只说明该次执行收到的输入范围。展开文件使用任务板已有内容，不调用模型、不验收、不写草稿。

`allow-rework` 默认为 true，未接入局部重做策略的宿主请关闭。网关需允许 `GET /boards/{id}/tasks/{task}/impact` 和工作区命令 `rework`。通用协作使用 `JAgentBoard`。`useTeamReview` 为希望自己控制全部界面的宿主提供相同的状态、订阅和命令。

### 自定义单据

本地安装包适用于 Vue **3.5 及以上的 3.x**。请将 `jagent-vue-0.12.0.tgz` 放到业务项目根目录，执行 `npm install ./jagent-vue-0.12.0.tgz`。以下示例假设业务服务已在同源路径 `/api/jagent` 提供 JAgent v1 接口，存在名为 `travel` 的面板与 `BX-1042` 单据。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { JAgentPanel, type RunResult } from '@jagent/vue'
import '@jagent/vue/style.css'

const claimId = ref('BX-1042')
const notice = ref('')
const pending = ref(false)
function finished(result: RunResult) {
  if (result.status === 'SUCCEEDED') notice.value = result.text
}
</script>

<template>
  <JAgentPanel
    panel-id="travel"
    :record-id="claimId"
    :values="{ claimId }"
    :readonly-fields="['claimId']"
    @pending-change="pending = $event"
    @complete="finished"
  >
    <template #record="{ item }">
      <strong v-if="item">{{ item.title }} · {{ item.status }}</strong>
    </template>
  </JAgentPanel>
  <p role="status">{{ pending ? '正在处理，请保留当前单据' : notice }}</p>
</template>
```

`record-id` 选中面板返回的 `items[].id`。单据失效时会停止提交。若宿主负责选择记录，面板只定义字段，可以省略 `record-id`，用 `values` 预填，配合 `hide-records` 隐藏内置清单。审批展示服务端实际收到的参数。业务列表可在 `@complete` 收到成功结果后重新查询。

宿主有自己的列表时，可用 `:disabled="pending"` 禁用切换。`@pending-change` 从校验通过、开始请求时就生效，覆盖等待编号、审批与执行，在请求失败、运行失效、完成或离开组件时解除。`@start` 在拿到执行编号后才触发，适合记录执行历史。刷新面板时只保留用户改过的字段，其他字段从最新单据重新取值。宿主提供的 `values` 优先于单据默认值。

## 嵌入工作台

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { JAgentWorkbench, type JAgentPage } from '@jagent/vue'
import '@jagent/vue/style.css'

const page = ref<JAgentPage>('chat')
</script>

<template>
  <JAgentWorkbench
    v-model:page="page"
    title="差旅助手"
    :pages="['chat', 'panels', 'board', 'runs']"
    worker="finance"
    panel-id="travel"
    :suggestions="['列出待处理单据', '查询 BX-1042']"
    theme="auto"
  />
</template>
```

页面首次打开时加载。切换标签保留已打开页面的输入和执行进度。移除页面会卸载它。`pages` 控制入口，服务端仍要检查权限。只需单页时，直接导入对应组件。

| 组件              | 用途                                     | 常用参数和事件                                                                                                                                                                                                                                                        |
| ----------------- | ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JAgentWidget`    | 悬浮助手与宿主操作区                     | `v-model:open`、`worker`、`record`、`actions`、`before-send`、`@action`、`#panel`                                                                                                                                                                                     |
| `JAgentWorkbench` | 工作台、页面切换                         | `record`、`clearable-record`、`@clear-record`、`planTeam(goal)`、`v-model:page`、`pages`、`title`、`worker`、`model`、`models`、`panel-id`、`record-id`、`board-id`、`@board-change`、`@panel-pending-change(pending)`、`@start(id, page)`、`@complete(result, page)` |
| `JAgentPanel`     | 业务记录、表单、校验与写入审批           | `panel-id`、`record-id`、`values`、`readonly-fields`、`disabled-actions`、`session-id`、`hide-records`、`@select(item)`、`@pending-change(pending)`、`@start(id, action)`、`@complete(result, action, item)`                                                          |
| `JAgentChat`      | 流式回答、审批、会话历史、分支和草稿     | `record`、`clearable-record`、`@clear-record`、`worker`、`model`、`models`、`v-model:session-id`、`history`、`suggestions`、`placeholder`、`@complete(result, sessionId)`                                                                                             |
| `JAgentBoard`     | 指派、工具与技能、依赖、消息、交付与复核 | `record`、`planTeam(goal)`、`v-model:board-id`、`fixed`、`@change(view)`、`@command(command, view)`                                                                                                                                                                   |
| `JAgentActivity`  | 查询执行记录、筛选状态、进入详情         | `v-model:run-id`、`@complete(result)`                                                                                                                                                                                                                                 |
| `JAgentRun`       | 跟踪指定执行、核对参数、允许、拒绝或取消 | `run-id`、`compact`、`@change(view)`、`@approval(approval, allow)`、`@complete(result)`                                                                                                                                                                               |

- 每个组件都支持 `client`、`theme` 和宿主传入的 `class`、`style`。`JAgentChat` 可用 `:history="false"` 隐藏历史和分支入口，配合 `worker` 避免查询角色清单。只有指定会话或保存本轮结果时才需要读取该会话。
- 模型参数为 Java 宿主授权的**别名**。不传时使用该角色的默认配置。`models` 填写允许选择的别名。模型密钥、供应商地址和实际权限由业务后端管理。
- `JAgentBoard` 需要 `GET /boards` 提供能力目录。使用 `fixed` 时必须传 `board-id`。私聊范围由双方权限共同决定。任务被重新指派后，旧引用、附件和收件人版本可能失效。版本冲突会刷新快照并保留可编辑输入，由用户核对后重新提交。
- 选择「全体开放成员」时可查看广播名单。查看名单、编辑文字或选择附件后，新增、移出或改派收件人会暂停发送。点击「核对广播名单」检查任务与指派版本，确认后再点「广播」或按 Ctrl / Cmd + Enter。核对名单不会发出命令。
- 私信和对每条消息的回复分别保留草稿。点「取消引用」返回私信，再点原消息的「回复」即可继续编辑。任务改派、提问结束或引用的交付物被退回后，点「旧草稿」可查看并复制原文。新指派需要重新填写。草稿只保留在当前协作空间的组件实例内，切换空间或刷新页面会清除。
- 需要在指定选项中作决定时，在原问题下选择一项并点「答复并继续」。当前编辑的私信、附件或广播草稿不会随答复发出。
- `JAgentPanel` 支持 `TEXT`、`MULTILINE`、`CHOICE`、`INTEGER`、`DECIMAL`、`DATE`。所有字段都按字符串发送，包括 64 位整数和精确小数。日期采用 `YYYY-MM-DD`。`JAgentPanel`、`JAgentChat`、`JAgentRun` 和工作台提供 `@unavailable(id, status)`，用于执行记录过期或访问权限失效时解除宿主等待状态。
- 会话与表单草稿保存在组件内存中。卸载、页面重载和更换客户端会清空内存状态。业务方如需跨端草稿应使用自身的数据存储。退出登录、切换账号或租户时，建议重新创建 `client` 并用宿主账号标识作为组件 `:key`。
- 组件卸载会取消本地请求和订阅，服务器已受理的任务可继续运行。需要中止任务时使用「停止」或显式调用 `cancel`。读取既有记录也可能触发详情组件的 `complete` 事件，业务写入只在后端执行并单独做幂等保护。

### 同事修改了同一张单据

在 `JAgentPanel` 里选择 **刷新面板** 或调用组件引用的 `refresh()`。未改动的字段跟随最新记录，正在编辑的输入保留。两人修改同一字段时，先比较「最新值」和「我的输入」，逐项选择 **采用最新值** 或 **保留我的输入**。选择只更新草稿。完成核对后仍需主动提交。刷新后旧分析会标明依据的单据或表单已经变化。

- 出现冲突时，自定义 `#actions` 收到的 `disabled` 为真。组件的 `submit`、`setDraftField`、`patchDraft` 也会拦截操作。刷新失败时先重试。服务端已移除的单据或已失去访问权限的面板不再恢复先前的草稿。
- 宿主需要同步列表时，在 `<JAgentPanel @loaded="syncPanel" />` 接收成功加载的 `PanelView`，按同一份数据刷新列表和可用动作。见[差旅示例](example/App.vue)。组件中的 `values` 属性仍优先提供初值。需要追随服务端变更的字段请直接使用记录中的值。
- 同一面板的读取尚未返回时，宿主可以再次调用组件引用的 `refresh()`。组件只采用最后发起的读取结果。尚未选中面板时会重新读取面板列表。业务动作执行或等待审批时刷新会跳过，宿主可在动作完成后再同步。
- 面板读取返回 401、403 或 404 时，`@panel-unavailable(panelId, status)` 通知宿主清理列表、金额和关联操作。保留组件挂载可供重试。工作台通过 `@panel-loaded` 和 `@panel-unavailable` 转发这两个事件。临时服务故障可重试，不会清除未提交的输入。
- 使用内置选择器时，某个面板无法读取仍可切到目录里的其他面板。每个面板单独读取并检查访问权限。
- 若 Java 面板声明了 `recordField`，选中的记录编号只读，动作请求会携带该单据的引用。最终写入前仍需由宿主检查权限与记录版本。刷新只能识别当次读取到的变化。

## 从当前页面提问和组队

把宿主已经选中的单号交给 `record`。`panel-id` 和 `record-id` 选择内置面板中的记录。`record` 绑定对话和组队的上下文，可以与面板分开控制。示例使用随体验包提供的差旅服务。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { JAgentWorkbench, type RecordReference } from '@jagent/vue'
import '@jagent/vue/style.css'

const desk = ref<InstanceType<typeof JAgentWorkbench>>()
const record = ref<RecordReference>({
  panelId: 'travel',
  recordId: 'BX-1043',
  title: '成都差旅',
})
function team() {
  return desk.value?.planTeam('核对这张报销单的材料、项目归属并汇总财务复核意见')
}
</script>

<template>
  <button type="button" :disabled="!record" @click="team">组队核对</button>
  <JAgentWorkbench
    ref="desk"
    worker="finance"
    :pages="['chat', 'board']"
    :record="record"
    clearable-record
    @clear-record="record = undefined"
  />
</template>
```

- 只有 `panelId` 和 `recordId` 会进入请求中的 `record`。标题仅作显示。服务端需实现 `lookup` 和 `assistant`，并将 `worker` 设置为宿主授权的角色。单据提问使用单次运行，界面在内存中按记录保留草稿与对话，模型由宿主指定。清除关联后恢复普通会话。换账号或租户时请更换组件 key。
- `JAgentWorkbench` 和 `JAgentBoard` 的 `planTeam(goal)` 打开分工编辑器，用户点击「生成分工」才会请求 `POST /plans`。本地规划为默认选项。可选模型由 `GET /boards` 的 `planners` 提供，主动选择会发送目标和角色简介。只有实际确认「仅创建任务」或「创建并执行」才会创建任务。该编辑器限制组内收发与只读或草稿工具。
- 预览返回 `expectedVersion` 和带技能版本的步骤。任一步骤的工具、依赖或版本不再可用，整组提交都会中止。请重新规划。新空间创建成功后若派发被拒绝，可能保留一个空空间。
- 表单校验失败时，业务网关应保留 `422` 与 `{"field":"unitPrice","error":"单价最多两位小数"}`。审批记录可含 `preview`，包含摘要、字段变化、依据与业务版本号。自定义审批插槽也应展示服务端提供的参数和审批范围。仅使用服务端响应判定最终状态。

## 让已授权的员工处理一次任务

适用于自有业务系统已经维护员工档案的场景。先将 Java 服务升级到 0.10.0 或更高版本，并为主角色启用 `autoTeam`。旧服务可能忽略名单并执行旧的自动分工。以下组件接收宿主传入的主角色、当前任务、员工名称、UUID 和职责。只有点击按钮才会启动。单人任务通常调用两次模型，分别由员工处理和主 Agent 复核。

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { createJAgentClient, JAgentRun } from '@jagent/vue'
import '@jagent/vue/style.css'

const props = defineProps<{
  worker: string
  task: string
  employee: { id: string; name: string; brief: string }
}>()
const client = createJAgentClient()
const runId = ref('')
const pending = ref(false)
const failure = ref('')

async function start() {
  if (pending.value || runId.value || !props.task.trim()) return
  const { id, name, brief } = props.employee
  pending.value = true
  failure.value = ''
  try {
    const run = await client.call('start', {
      worker: props.worker, task: props.task,
      autoTeam: true, employees: [{ id, name, brief }],
    })
    runId.value = run.id
  } catch {
    failure.value = '无法确认是否启动，请先查看运行记录。'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <button v-if="!runId" :disabled="pending || !task.trim()" type="button" @click="start">
    交给{{ employee.name }}处理
  </button>
  <p v-if="failure" role="alert">{{ failure }}</p>
  <JAgentRun v-if="runId" :client="client" :run-id="runId" />
</template>
```

- 在网关根据登录用户和租户校验主角色及每个员工 ID，检查启用状态，用服务端档案覆盖名称和职责。浏览器请求可被修改。模型密钥、上游令牌和完整档案都留在服务端。
- `employees` 只管本轮，支持 1 到 4 位不重名的文字员工。没有匹配时省略 `employees` 和 `autoTeam`。不要混用 `record` 或 AG-UI 文本适配器。网页员工仅在桌面本机运行。
- 示例每个组件实例处理一次任务。切换账号或任务时更换组件 key，离开页面不会自动取消服务端工作。需要工具、技能和双向消息时使用协作看板。

## 注入已有网关

默认前缀是 `/api/jagent`。可在应用入口一次配置，或向单个组件传入客户端。

```ts
import { createApp } from 'vue'
import { JAgentPlugin, createJAgentClient } from '@jagent/vue'
import '@jagent/vue/style.css'
import App from './App.vue'

const client = createJAgentClient({
  baseUrl: '/erp/agents',
  credentials: 'same-origin',
  timeoutMs: 20_000,
  headers: () => ({
    'X-CSRF-Token': document.querySelector<HTMLMetaElement>('meta[name=csrf-token]')?.content ?? '',
  }),
})
createApp(App).use(JAgentPlugin, client).mount('#app')
```

`JAgentPlugin` 注入客户端并注册八个同名组件，保留宿主已有同名组件。局部使用可在父组件 `setup` 调用 `provideJAgent(options)`，在子组件用 `useJAgent()` 获取。按需导入页面时也能直接传 `:client="client"`。使用 `fetch` 参数可替换请求实现，或实现 `JAgentClient` 的 `call` 与 `watch` 接入已有通信桥。

```ts
import { createJAgentClient } from '@jagent/vue'

const api = createJAgentClient()
const { spec, items } = await api.call('panel', { id: 'travel' })
const { id } = await api.call('start', { worker: 'finance', task: '列出待处理单据' })
const unsubscribe = api.watch('runs', id, 0, (notice) => {
  if ('type' in notice && notice.type === 'RUN_FINISHED') unsubscribe()
})
// 在视图卸载时也应调用 unsubscribe()。
const controller = new AbortController()
const snapshot = await api.call('run', { id }, { signal: controller.signal })
```

`call` 按方法名推导请求与响应类型。`watch('boards' | 'runs', id, cursor, listener)` 使用 SSE，断线后从最后处理的版本或序号恢复，支持 `gap` 通知。写请求无自动重试。遇到超时请先核对运行记录和业务状态。`JAgentError.status` 对应 HTTP 状态码，连接或本地校验失败时可为 0。

### 从 Java 服务接入

浏览器 → 业务系统的同源网关 → JAgent Java 服务。浏览器路径 `/api/jagent/panels/travel` 对应 Java 的 `/v1/panels/travel`。示例网关保留 SSE 流和 `Last-Event-ID`，避免将审批通知缓冲到执行结束。

| 嵌入范围     | 网关需要支持的典型路径，相对前缀                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 固定业务面板 | `GET /panels/{id}`、`POST /panels/{id}/actions/{action}` 和执行详情相关接口。面板选择器另需 `GET /panels`                                        |
| 执行详情     | `GET /runs/{id}`、`GET /runs/{id}/events`、`POST /runs/{id}/approvals/{approval}`、`POST /runs/{id}/cancel`                                      |
| 会话与记录   | `GET /workers`、`GET/POST /runs`、`GET /session-summaries`、`GET /sessions/{id}`、`POST /sessions/{id}/fork`，旧版会话列表回退到 `GET /sessions` |
| 协作空间     | `POST /plans`、`GET/POST /boards`、`GET /boards/{id}`、`GET /boards/{id}/events`、`POST /boards/{id}/commands`                                   |

**部署边界**　Java 本地服务的 `JAGENT_TOKEN` 只供服务端使用，模型密钥也留在服务端。不要放进浏览器、前端环境变量、URL、截图或日志。生产网关要验证登录态、请求来源、租户与每条记录的读写范围，过滤列表、历史、事件和附件，校验审批人与动作。按用户或租户隔离服务状态。示例只使用回环地址和单个进程内的虚构数据，不能直接作为公网多租户网关。

## 业务扩展与样式

| 位置              | 作用域插槽                                                                                                                                                                                                 |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `JAgentPanel`     | `#toolbar`、`#record="{ item, panel, values }"`、`#fields="{ fields, values, errors, setField, disabled }"`、`#actions="{ actions, submit, disabled }"`、`#approval`、`#result="{ result, action, item }"` |
| `JAgentChat`      | `#toolbar`、`#empty="{ suggest }"`、`#message="{ message }"`、`#approval`                                                                                                                                  |
| `JAgentBoard`     | `#toolbar`、`#summary`、`#task="{ task, board }"`、`#artifact="{ file, task }"`                                                                                                                            |
| `JAgentRun`       | `#operation`、`#approval="{ approval }"`、`#result="{ result }"`                                                                                                                                           |
| `JAgentWorkbench` | `#header`、`#before`、`#footer`、`#empty`、`#record`、`#fields`、`#actions`、`#result`、`#artifact`                                                                                                        |

```vue
<JAgentPanel panel-id="travel" class="expense-assistant">
  <template #actions="{ actions, submit, disabled }">
    <button
      v-for="op in actions"
      :key="op.id"
      type="button"
      :disabled="disabled || op.risk === 'DENY'"
      @click="submit(op)"
    >
      {{ op.label }}
    </button>
  </template>
</JAgentPanel>
```

在 `#fields` 中调用 `setField(field.id, value)` 更新字符串。使用 `#approval` 时应展示来自服务端的完整操作与参数。业务列表可通过组件引用调用 `refresh()`，聊天组件另有 `newSession()` 与 `setDraft(text)`。主题参数可设为 `light`、`dark` 或 `auto`。

```css
.expense-assistant {
  --jagent-accent: #5541c7;
  --jagent-on-accent: white;
  --jagent-radius: 12px;
  --jagent-font-family: 'PingFang SC', 'Microsoft YaHei', sans-serif;
  --jagent-chat-min-height: 260px;
}
```

其余变量包括 `--jagent-surface`、`--jagent-text`、`--jagent-muted`、`--jagent-border`、`--jagent-subtle`、`--jagent-font-size`、`--jagent-padding`、`--jagent-list-height` 和 `--jagent-feed-height`。组件使用容器查询适配业务侧栏和窄屏。建议使用支持容器查询和 `light-dark()` 的现代浏览器。

## 嵌入知识核对面板

源码预览提供 `JAgentKnowledgeReview`、`JAgentKnowledgeCitation` 和 `useKnowledgeReview`。已有项目只需绑定当前获准的库、修订和请求函数。[完整 Vue 组件](example/KnowledgeReviewPanel.vue) 包含同源请求、CSRF 令牌和原业务单据的扩展按钮。

```vue
<JAgentKnowledgeReview
  :client="client"
  :library="review.library"
  :draft="review.draft"
  :scope-key="review.accessRevision"
  :can-publish="review.canPublish"
  @published="onPublished"
/>
```

用 `createKnowledgeClient((operation, input) => …)` 适配宿主现有请求层。业务服务器根据登录身份、租户和审批任务创建 Java 端的 `KnowledgeReviewAccess`。示例的 `/api/reviews/{draft}/{operation}` 由宿主路由实现，处理 `review`、`read`、`publish` 三个操作。不要把桌面控制令牌、模型密钥或知识库管理接口交给浏览器。

组件默认只读。服务端还需逐次校验核对、查原文和发布权限。用户、组织、授权范围或当前身份版本变化时更新 `scopeKey`，旧响应会被丢弃。传入 `locale="en"` 切换英文。可用 `source-actions` 自定义来源跳转，`impact` 自定义记录对照，`actions` 和 `published` 扩展操作区或完成态。业务跳转应重新按身份解析记录主键。

单独展示一处引文时，给 `JAgentKnowledgeCitation` 传入 `client`、`library`、`scopeKey` 和 `reference`。引用编号和原文片段可用 `number`、`quote` 提供。第一次展开时才请求原文。完整接入和验证指南见 JAgent 源码中的 `docs/knowledge.md`。

核对超过 8 条记录时，面板按主键和结果筛选、分页显示。换页后仍保留已勾选的案例，服务端发布时核对全部记录。主机同时切换库、修订和权限时，组件先清除上次内容，再读取新任务。

在完整 JAgent 源码中构建 Java 服务与 Vue 包后，可在 `sdk/vue` 运行 `npm run test:knowledge-host`。它将压缩包安装到一个独立项目，经由浏览器和本机 Java 服务核对两份真实的 npm 依赖清单。

## 无打包工具的宿主

将 Vue 3.5 的全局运行时和包内的 `dist/jagent-vue.global.js`、`dist/style.css` 部署在自己的静态资源目录。下例用渲染函数挂载，避免在浏览器编译模板。

```html
<link rel="stylesheet" href="/assets/jagent/style.css" />
<div id="expense"></div>
<script src="/assets/vue.runtime.global.prod.js"></script>
<script src="/assets/jagent/jagent-vue.global.js"></script>
<script>
  const { createApp, h } = Vue
  const { JAgentPanel } = JAgentVue
  createApp({ render: () => h(JAgentPanel, { panelId: 'travel' }) }).mount('#expense')
</script>
```

## 源码运行与验证

在 JAgent 仓库根目录用 JDK 21 执行 `./mvnw package`，Windows 可用 `.\mvnw.cmd package`。然后在 `sdk/vue` 目录使用 Node.js 24。

```sh
npm ci
npm run demo
```

打开终端输出的本机地址。示例通过 Java 业务函数运行，不需要模型账号。`Ctrl+C` 退出后示例数据清空。`npm run verify` 运行类型检查、库构建、单元测试、示例生产构建和无头浏览器验收。`npm run test:widget` 单独验证悬浮助手，需要先运行 `npm run build` 和 `npm run build:demo`。`npm run test:consumer` 再把包安装到独立临时项目，严格检查类型并测试打包产物。浏览器不在默认位置时可指定 `CHROME_PATH`。`npm pack` 生成本地安装包，`npm run bundle` 生成安装包和包含业务示例的离线体验包。以上命令不会向 npm 发布。

默认启动会自动跳过[浏览器限制的端口](https://fetch.spec.whatwg.org/#port-blocking)。如需固定地址，可在当前终端设置 `JAGENT_DEMO_PORT` 再运行 `npm run demo`。明确指定的端口不可用时，启动器会报错。设为 `0` 可恢复自动分配。

MIT License.
