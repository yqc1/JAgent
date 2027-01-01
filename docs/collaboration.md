# 动态协作 API

基础地址、授权头和请求大小限制沿用 [本地 API](api.md)。Java 调用入口为 `backend.collaboration()`。也可以在首次使用前调用 `backend.collaboration(BoardStore.directory(path))` 来启用快照。启动 HTTP 服务时可选 `--state directory`。每个数据目录只由一个服务实例写入。

| 方法 | 路径 | 用途 |
|---|---|---|
| GET | /v1/boards | 返回工作区概要列表、宿主授权的角色、工具、技能、上下文目录与 presets 及可选的规划模型 planners |
| POST | /v1/plans | 生成分工预览，工作区与任务保持不变 |
| POST | /v1/boards | 接收 id、title、template 和可选的 preset，返回新快照。通用模板为 blank，离线补货示例为 retail |
| GET | /v1/boards/{id} | 读取 board、可用提示词变量 variables 与只读业务视图 projections |
| POST | /v1/boards/{id}/commands | 提交命令并返回更新后的快照 |
| GET | /v1/boards/{id}/events | 按 Last-Event-ID 订阅工作区版本，收到新版本后重新拉取快照 |

`board.version` 是并发控制版本。`task.revision` 对应指派版本。`artifact.version` 对应来源任务的交付次数。SSE 传输最新版本通知，允许合并中间变化。事件摘要保留最近 2048 条，运行的详细事件使用 `/v1/runs/{id}/events`。每条命令带独立 commandId、读取时的 expectedVersion、type 和 input。服务记录最近 1024 个命令及其内容指纹。相同命令重试返回当前状态，重用编号并修改内容或版本过期都会收到 409。

## 任务分工

`POST /v1/plans` 接受 1 至 2000 字目标。已有空间传 `boardId`。省略时按空白空间预览，确认后先创建空白空间。`record` 需要对应面板的授权记录。`model` 可选，必须来自 `GET /v1/boards` 的 `planners`。省略时使用业务规则或通用规划。模型规划只发送目标与角色简介，最多一次请求，规划器不能使用工具。服务端会校验返回的角色、依赖和汇总关系。工作流策略可以通过 `BoardLibrary.plan` 扩展。

下面是离线售后示例，假定已创建 `demo` 空间。`client` 是 Vue SDK 的 `createJAgentClient(...)` 实例。

```ts
const draft = await client.call('plan', {
  boardId: 'demo',
  record: { panelId: 'support', recordId: 'JA-1047' },
  goal: '分两步核对售后订单，汇总处理建议'
})
// 界面展示分工，用户确认后再调用以下函数。
const commandId = crypto.randomUUID()
function dispatch(start: boolean) {
  return client.call('command', {
    id: 'demo',
    commandId,
    expectedVersion: draft.expectedVersion,
    type: 'assignTeam',
    input: { steps: draft.steps, start }
  })
}
```

每步含 `id`、`spec` 和 `skillVersions`。编辑技能后要按目录同步更新版本映射。批量提交仅允许本轮更早步骤为依赖，使用 `limited` 和本轮其他任务为收件人，限 `READ` 和 `DRAFT` 工具。复核人仅可选择 `me` 或 `none`。服务端在独立副本上验证全组，成功后一次保存，`start=false` 时只创建待接收任务。写入超时请先读取当前版本和任务状态。需要重试时保留原命令编号和完全一致的内容。不要用旧预览覆盖并发更新。

## 从业务记录创建工作区

`GET /v1/boards` 中的 `presets` 以模板名分组。每个选项有 `id`、`label` 与可选的 `suggestedTitle`。窗口只提交记录标识。以 `--demo` 为例，向 `POST /v1/boards` 提交以下数据可以复现华南仓测算。

```json
{
  "id": "south",
  "title": "华南仓补货计划",
  "template": "retail",
  "preset": "WH-318"
}
```

快照和命令回包中的 `projections.replenishment` 来自 Java。它包含商品、仓库、在途单据、可用库存、最近 7 天出库量、周期需求、计入和排除在途后的建议量，以及各项证据绑定的任务。14 天需求 84 件，库存 32 件，在途 12 件。计入在途得到 40 件，排除得到 52 件。改为 7 天并计入在途时，建议量为 0，服务拒绝提交零数量申请。旧版补货快照未指定记录时，仍按华东仓 `WH-204` 恢复。

宿主可实现 `BoardLibrary.presets()` 提供创建选项，使用 `projections(Board snapshot)` 计算展示内容。投影接收副本。选项必须由模板授权，未知标识返回 400。相同工作区 ID 改用其他记录返回 409。提交时业务侧仍应根据当前事实重新校验。

## 创建与指派

指派时的 `agent` 与 `model` 必须出现在同一个目录角色的授权范围内。`model` 使用 `library.roles[].models` 返回的别名。Java 为本次执行绑定所选模型，再按指派裁剪工具与技能。未显式授权的模型在发起请求前被拒绝。

对新建的离线空白工作区执行以下命令。使用前先读取当前版本，把示例中的 expectedVersion 替换为实际值。重复请求时保留同一个命令编号，新的操作使用新编号。

```json
{
  "commandId": "assign-001",
  "expectedVersion": 1,
  "type": "assign",
  "input": {
    "confirmed": false,
    "spec": {
      "title": "核对覆盖期需求",
      "goal": "汇总最近七天的出库记录",
      "agent": "iris",
      "model": "offline",
      "tools": ["calc"],
      "skills": ["review"],
      "prompt": "复核 {{warehouse}} 的数据。{{goal}}",
      "context": [],
      "deps": [],
      "channel": "team",
      "recipients": [],
      "reviewer": "me",
      "format": "summary",
      "maxCalls": 8,
      "deadline": 5,
      "onError": "pause"
    }
  }
}
```

- 指派后的任务处于 queued。提交 `{"type":"accept","input":{"task":"T-01"}}` 时同样需要外层 commandId 和 expectedVersion。未满足前置时保持 blocked，执行时为 active。提问进入 waiting，输出等待人工复核时为 review。
- 改派使用 assign 并在 input 加上原 task。执行中的任务需先 pause。每次改派增加指派版本，之前的文件继续用于审计。指派的提示词在提交时解析。技能与工具由宿主再次验证。confirmed 只确认申请敏感能力，调用时仍按 Policy 审批。
- deadline 为分钟，maxCalls 是单次执行的工具调用上限，实际预算取宿主和指派中的较小值。onError 可以是 pause、notify 或 retry。重试只在首次失败、没有调用工具且未获敏感能力时自动进行一次。手动 resume 或 retry 会开启一次新的尝试。
- channel 可以是 team、limited 或 lead。limited 需要非空 recipients，其他模式的 recipients 为空。任务间需要互相开放才能通信或传递前置结果。reviewer 可以是 me、atlas、可达任务或 none。
- 交付格式可用 summary、table、markdown、json。真实模型的格式是交付要求，调用方在机器消费前仍应验证内容。

## 消息与决策

| type | input | 行为 |
|---|---|---|
| accept / pause / resume / stop / retry | task | 接收、暂停、恢复、停止或重试当前任务 |
| taskMemory | task、revision、text | 设置下一次执行参考的任务备注。空字符串清除备注 |
| post | to、kind、text，按需提供 quote 与 file | 创建负责人的消息，发件人不可指定 |
| review | task、file、verdict，退回时另带 feedback | 校验当前交付编号，pass 解除依赖，return 退回并保留意见 |
| decide | question、choice | 补货示例选择 include 或 exclude，服务端重算数量 |
| reopen / period | 空对象 / days | 重开决定或修改周期，失效旧草稿及待审批意图 |
| request | note | 生成单独的模拟申请意图 |
| approve / reject | intent | 仅允许当前有效意图确认一次 |

普通通信 kind 包括 message、question、reply、delivery 和 broadcast。可向 atlas、某个任务编号或 all 发送。reply 必须带 quote，delivery 必须带有效的 file。广播冻结发送时的收件名单。操作人可以浏览全局历史，任务端只使用绑定运行和指派版本的 Mailbox。任务间直接提问要求接收方未被改派且能够执行，禁止等待依赖自己的任务。收件人停止、改派或未答复就结束时，等待方会收到失败通知。

工作区中的 approve 只处理补货模拟意图。真实工具审批使用 `POST /v1/runs/{runId}/approvals/{approvalId}` 并明确提交布尔值 allow。业务系统执行实际修改之前仍需检查权限、数据版本、幂等和审计。

## 任务记忆与交接记录

负责人向 `POST /v1/boards/{id}/commands` 提交普通版本化命令。示例中的 `expectedVersion` 取自当前工作区，`revision` 取自目标任务。每次新操作使用新的 `commandId`。

```json
{
  "commandId": "note-937",
  "expectedVersion": 12,
  "type": "taskMemory",
  "input": { "task": "T-03", "revision": 1, "text": "逐项注明发货单和版本。" }
}
```

每个任务只保留一条主动保存的备注，去除首尾空白后最多 320 个 UTF-16 单元。执行或等待中需先暂停，业务托管任务不接受该命令。保存本身不会启动任务。备注随工作区持久化，重试、局部重做时保留，改派时清除。它会作为用户参考资料进入下一次 `Work.input()`，不扩展工具权限，也不会替换 `Work.context()` 的业务数据。清除备注不会撤回已发送的内容。

读取任务可见两个可选字段。缺少字段的旧快照仍可读取。若需回退到不认识新字段的旧版本，请使用升级前备份。

- `memory` 是当前备注的编号、正文、指派版本与保存时间。
- `handoff` 记录最近一次实际调度。通过 `memoryId` 可核对是否使用当前备注。`dependencies` 固定上游任务、指派版本、交付物编号及是否摘录。`messages` 与 `memory` 分别是原文和摘录的消息编号，`omitted` 是未放入的合规消息数。通过同一工作区的 `files` 和 `messages` 回查原文。
- 可选的 `excerpts` 记录 `memory` 中每条消息的编号 `message` 和 UTF-16 截取位置。用原文的 `slice(0, prefixEnd)`、`" … "`、`slice(suffixStart)` 拼出启动输入中的摘录。两个位置都等于原文长度时整段保留，不插入省略号。
- 可选的 `omittedMessages` 按投递顺序列出最近 24 条符合收信规则却未进入 `Work.input()` 的消息编号，不含其他任务的私信。旧记录缺字段时不要用现在的收件箱反推。交接记录不包括启动后的通信，宿主的 `Work.context()` 保留原有业务数据。
- 上游交付被截取时，`dependencies[].cut` 记录 `prefixEnd`、`suffixStart` 和实际分隔文字 `marker`。在本次交接指定的同一文件原文上执行 `text.slice(0, prefixEnd) + marker + text.slice(suffixStart)` 可还原带入任务的内容。两个位置按 UTF-16 计数。不同下游任务或执行次数可能采用不同截取范围。若只有 `excerpt: true` 而没有 `cut`，只能确定当时使用了摘录。
- `beforeChars` 是本次可用材料按输入格式完整展开时的长度，`afterChars` 是实际任务输入的长度。两者按 UTF-16 计数，包含序列化开销，不含模型的系统指令与工具定义。

任务启动和运行时收信均检查指派版本、交付物和引用链。启动时优先保留当前决策、答复和直接消息，最多使用 24 条完整消息和 8 条带来源的短摘录。任务输入上限为 128,000 个 UTF-16 单元。超长依赖可标明原件并截取首尾，Java 执行器仍可从 `Work.context()` 取完整依赖。任务目标、宿主资料、反馈和当前决定放不下时会明确失败。

## 按依赖重做

在 `POST /v1/plans` 中可传 `preset`，按业务预设预览尚未创建的空白工作区。预设由宿主提供，不能借此覆盖已有任务板绑定的记录。独立 Java 差旅服务使用 `preset="evidence-review"` 和记录 `travel/BX-1043`。选择后创建工作区时沿用相同预设。

`GET /v1/boards/{id}/tasks/{taskId}/impact` 预览要重做的交付以及仍可沿用的文件。确认时把返回的 `rerun` 数组作为命令输入的一部分，附上 `task` 和 `feedback`。命令类型是 `rework`。校验使用该次预览的 `expectedVersion`。宿主显式开启、所有受影响的任务都可重复且版本未变时才会接收。见[协议和测试](rework.md)。

## 人工等待和恢复

- `task.pendingQuestion.id` 是本轮有效问题的消息编号。回复时必须用它作为 `quote`，`to` 为提出问题的任务。若有 `choices`，应发送其中一个原始值。旧问题、超时、重复答复和变化后的凭证都不能继续本轮。
- 普通 `Mailbox.askOwner` 的等待时间从模型执行预算中分离，默认上限为 72 小时。任务间提问仍使用执行预算。启动中的线程、工具和实时问答不会跨进程恢复。
- 在调度前通过 `BoardLibrary.ownerGate` 返回带来源版本和可选值的 `OwnerGate`，可以在不启动执行线程的情况下等待决定。启用目录存储后，可在重启后继续同一个问题。答复和派发时重新检查来源版本，决定记录在 `task.decision`。只有原始依据仍一致时才能沿用。
- 按 `template + preset + binding` 复用工作区的范围是一个已授权的 BoardService。不同用户、租户和权限范围应由宿主分配不同服务与存储位置。浏览器不能自行决定权限边界。
- 在带依据的复核流程中，已过期的多份依据会一同进入预览。不允许一边重做一份资料，一边沿用已经过期的其他资料。尚未生成交付物的检查点在预览里使用 `file = null`、`version = 0`。
