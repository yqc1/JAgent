# 本地 API v1

## 启动

项目根目录下运行 `.\jagent.cmd serve --demo --port 7071`。临时令牌只在启动时显示。也可以先在环境里指定 `JAGENT_TOKEN`，推荐至少 32 个随机字节。服务绑定 IPv4 回环地址。全部接口包括健康检查都需要 `Authorization: Bearer <token>`。

若要使用自己的接入配置，把 `--demo` 换成 `--config examples/team.json`。示例角色和模型配置见[配置说明](configuration.md)。

```powershell
# 在第二个 PowerShell 终端中执行
$token = Read-Host '输入启动时显示的本地令牌'
$headers = @{ Authorization = "Bearer $token" }
$root = 'http://127.0.0.1:7071/v1'
Invoke-RestMethod "$root/workers" -Headers $headers
$body = @{ worker = 'lead'; session = 'try-1'; task = 'public String load() { return null; }' } | ConvertTo-Json
$run = Invoke-RestMethod "$root/runs" -Headers $headers -Method Post -ContentType 'application/json; charset=utf-8' -Body $body
$id = $run.id
curl.exe -N -H "Authorization: Bearer $token" "$root/runs/$id/events"
(Invoke-RestMethod "$root/runs/$id" -Headers $headers).result.text
```

桌面端可以连接已有服务。先在两个进程的环境中提供相同的 `JAGENT_TOKEN`，再为桌面设置 `JAGENT_DESKTOP_PORT=7071`。启动服务时加 `--state directory` 可以持久化任务板和命令回执。离线演示的会话也会存入该目录，自定义配置的会话由 `sessionDirectory` 决定。状态目录应放在工具工作区之外，只允许单个服务写入。

## 资源

所有路径相对 `/v1`。请求体使用 UTF-8 JSON，最大 512 KiB。task 不得为空，上限 128000 个 Java 字符。ID 可用 1 到 64 个英文字母、数字、下划线或短横线。

| 方法 | 路径 | 作用 |
|---|---|---|
| GET | /health | 查看 Java 版本、监听端口、工作区类型和已注册的模型 |
| GET | /workers | 返回已注册角色、类型、工具名和依赖图 |
| GET | /panels | 返回业务面板定义、字段、动作、风险和流程 |
| GET | /panels/{id} | 返回面板定义 spec 和当前可选记录 items |
| POST | /panels/{id}/actions/{action} | 提交 `{"fields":{"claimId":"BX-1042"}}`，可加 session。所有字段值使用字符串，按服务端声明校验。成功受理返回 202 和运行 id |
| POST | /plans | 根据目标、可选单据和规划模型生成 2 至 6 个步骤，返回版本和权限，预览不创建任务 |
| GET / POST | /boards | 查询任务板、可指派能力和可选的业务记录，或创建工作区 |
| GET | /boards/{id} | 读取任务图、消息、交付物、当前版本及宿主的业务视图 |
| POST | /boards/{id}/commands | 按期望版本提交带幂等编号的命令 |
| GET | /boards/{id}/events | 订阅最新版本通知，收到更新后重新读取快照 |
| POST | /runs | 提交 `{"worker":"lead","task":"...","session":"a"}`，返回 202 和 id。省略 session 为一次性执行。直接运行 Agent 时可额外指定授权的模型别名 model |
| GET | /runs | 最近运行，按开始时间倒序 |
| GET | /runs/{id} | 获取 run 和 result，执行中 result 为空 |
| GET | /runs/{id}/events | 订阅 SSE，支持 Last-Event-ID |
| POST | /runs/{id}/cancel | 请求取消，接受后返回 202 |
| POST | /runs/{id}/approvals/{approvalId} | 提交 `{"allow":true}` 或 `{"allow":false}`，每次审批只接受一次 |
| GET | /sessions | 返回已提交的会话 ID |
| GET | /session-summaries | 返回按最近更新时间排序的会话摘要，包含 id、title、updated、revision、turns |
| GET | /sessions/{id} | 读取 id、revision、messages 及可选的 receipts |
| POST | /sessions/{id}/fork | 用 `{"destination":"copy"}` 分支到未使用的会话 |
| DELETE | /sessions/{id} | 删除会话快照，活动会话会返回 409 |

HTTP 400 表示输入无效，401 表示令牌无效，404 表示资源不存在，409 表示状态冲突，422 表示业务面板的具体字段不通过校验。POST /runs 的 202 只表示被接收，执行结果以终态为准。

指派、通信范围、任务互问和复核见[动态协作 API](collaboration.md)。[业务接入示例](desktop.md#业务系统接入)展示了如何将面板动作绑定到 Java 服务。面板返回的运行 id 与其他运行共用下列事件和审批接口。

## 记录引用与变更预览

`POST /runs` 允许提供 `record`。例如 `{"worker":"review","record":{"panelId":"support","recordId":"JA-1047"},"task":"这张单还缺什么？"}`。`GET /panels/{id}` 的 `spec.assistant` 给出该记录允许的助手。单据提问不传模型或通用会话编号，只允许读取类工具，宿主原有拒绝策略仍然有效。宿主按记录引用查找授权数据，浏览器传入的记录标题和字段不能覆盖服务端查询。

`spec.fields` 的 `DECIMAL` 使用普通十进制字符串，最多 30 位整数和 12 位小数。`DATE` 使用有效的 `YYYY-MM-DD`。业务规则可进一步限制，例如单价只能保留两位小数。特定字段不通过时会在创建运行前返回 `422` 和 `{"field":"unitPrice","error":"单价必须大于零且最多两位小数"}`。`spec.actions[].requiresApproval` 表示动作自身要求逐次审批，值为 false 时宿主策略仍可能要求确认。

审批对象的可选 `preview` 来自 Java 服务。`changes` 包含 `label`、`before` 和 `after`，同时提供 `summary`、`revision` 和 `evidence`。核对后沿用现有审批接口。状态变化会中止提交，请读取最终运行结果。更多示例见[业务接入](business-workflows.md)。

## 会话摘要与业务网页

内置会话存储把成功提交的运行摘要与本轮消息一起保存。`GET /v1/sessions/{id}` 返回的可选 `receipts` 是数组。每项包含 `runId`、`worker`、`savedAt`（Unix 毫秒）、`usage`、`firstMessage` 和 `messageCount`。最后两个字段是从零开始的消息下标与本轮消息条数，按完整 `messages` 数组计数，包括工具调用和结果。请在过滤、分页或压缩消息之前关联。

只有运行编号、会话和执行者都匹配时才能打开对应的运行详情。`worker` 与运行列表中的公开注册名相同，面板动作为 `面板编号/动作编号`，例如 `inventory/estimate`。运行详情会过期，保存的摘要不依赖运行列表。旧会话、分支复制的历史和仅实现 `SessionStore.Lease.save` 的外部存储可以缺少摘要。失败、取消或未提交的执行不会写入。自定义存储如需支持该功能，请在 `saveTurn` 中一并提交本轮消息与摘要。摘要不会作为消息发送给模型。

内置 `HistoryPolicy.compact` 和 `HistoryPolicy.recent` 缩减可用历史时，主 Agent 的摘要可包含 `historyReduction`。它描述本轮组装模型请求时采用的历史范围。可用历史已排除当前提问、仅授权一次的问答及宿主专用操作。字段缺失时无法据此推断模型收到了哪些内容。自定义策略可以任意重排或改写历史，不会报告此范围。

| 字段 | 含义 |
| --- | --- |
| `availableTurns` | 本轮之前可用的对话轮数，按用户提问计数 |
| `retainedTurns` | 从可用历史末尾连续带入的轮数，可能为零 |
| `omittedToolResults` | 本轮省略的历史工具结果总数，包含整轮未带入的结果 |
| `lastAnswerExcerpt` | 上一条可用回答是否仅带入首尾，用户提问保持完整 |
| `answerCut` | 可选。上一条可用回答的截取范围，包含原文长度 `originalChars`、开头的结束位置 `prefixEnd`、结尾的起始位置 `suffixStart` 和分隔标记 `marker`。长度和位置均按 UTF-16 代码单元计算 |

当 `lastAnswerExcerpt=true` 且截取范围可核对时，在对应轮次的最后一条回答中用 `text.slice(0, prefixEnd) + marker + text.slice(suffixStart)` 还原当时的回答内容。旧版记录可能没有 `answerCut`。原文也可能含有同样的标记，请勿按标记搜索推断位置。

例如，三轮中第二轮只授权一次。第四轮报告 `availableTurns=2`、`retainedTurns=1` 时，带入的历史提问来自第三轮。内置 Agent 按用户消息划分轮次。即使外部存储只对某条回答或工具结果写入非空 `localReferences`，同轮其他消息也会从后续对话历史中排除。恢复要求时只能从当前会话已授权的用户消息中选择，需由用户核对后另行发送。

`GET /v1/session-summaries` 返回数组。`updated` 为 Unix 毫秒时间戳，未提供更新时间的存储可返回 0。`turns` 统计用户消息，`revision` 是提交版本。标题从用户输入提取，超过 56 个 Unicode 码点时追加省略号。空标题与以对象或数组开头的结构化输入回退到编号。列表不返回模型回答或工具正文。标题仍可能含敏感业务内容，应与会话正文应用相同访问控制。

```json
[{"id":"s-001","title":"核对差旅报销表","updated":1798262400000,"revision":1,"turns":1}]
```

[Vue SDK](../sdk/vue/README.md) 默认使用同源 `/api/jagent` 前缀。将路径映射到上述 `/v1` 资源，按业务账号过滤访问范围并在服务端附加本机令牌。事件接口需保留 `Last-Event-ID` 并及时转发数据。示例见 [单用户开发网关](../sdk/vue/scripts/demo.mjs)。

## 验证连接

在上面的第二个终端执行 `Invoke-RestMethod "$root/health" -Headers $headers`。Java 返回 `status`、`api`、`java`、`port` 和 `backend`。其中 `backend.mode` 区分 `demo`、`configured` 与 `embedded`，`workspace` 是可选显示名，`models` 中每项仅包含 `alias`、`provider`、`model`。响应不包含接口地址、密钥值或密钥环境变量名。

健康检查无需消耗模型额度。外部模型是否可用，需要从运行结果和 `usage.modelCalls` 判断。由桌面启动的 llama.cpp 另有本机进程检测，这个状态由桌面主进程添加，只用于客户端展示。

## 为一次会话选择模型

从 `GET /v1/boards` 的 `library.roles` 读取角色和 `models`。首项是默认模型。`GET /v1/health` 的 `backend.models` 提供别名对应的服务商和模型 ID。请求示例假设宿主已授权 assistant 使用 fast 与 careful 两个别名。

```json
{"worker":"assistant","task":"复核这份摘要","session":"review-1","model":"careful"}
```

该选择只作用于这次执行。`GET /v1/runs/{id}` 中的 `run.model` 会返回执行所用的别名。团队由各个节点的配置决定，不能整队指定单一模型。未知和未获角色授权的别名会在发起模型请求前被拒绝。调用方无需提交服务地址或密钥。

## 员工名单

个人会话默认由主 Agent 处理。要调用已批准的员工，配置角色权限并传入本轮名单，见[请求示例](auto-team.md#configured-server)。只传 `autoTeam: true` 不会派出临时人员。服务端校验角色、字段和依赖。业务网关需要按用户和租户读取真实档案，核对启用状态，禁止把客户端自报的员工权限当成授权依据。业务单据提问与人员派发分开。网页员工操作仅在桌面执行。

个人桌面服务使用 `GET /v1/employee-directory` 读取本账号名册，`POST` 提交带当前 `revision` 的完整 `entries` 快照。名册最多 500 条，持久文件上限 480 KiB。手动保存和确认创建共用版本检查，过期修改返回 409。正运行的员工不因档案变更自动停止。个人桌面服务在派发前核对已启用档案的 ID、姓名和职责。此接口仅供受信任的本机宿主使用，需要相同的服务令牌，普通服务配置默认不提供。不要向浏览器或业务客户端转发名册写入接口。

## 状态与事件

活动状态为 RUNNING 和 WAITING_APPROVAL。终态为 SUCCEEDED、FAILED、CANCELLED、TIMED_OUT、LIMIT_REACHED。完成后 result 包含 id、status、text、error、usage、elapsedMillis 以及各角色的 outputs。usage 分别统计 modelCalls、toolCalls、inputTokens、outputTokens。

事件为 UTF-8 Server-Sent Events。每次运行从序号 1 开始。path 表示协作层级。样例中的时间和 ID 为占位数据。

```text
id: 12
event: TEXT_DELTA
data: {"sequence":12,"timestamp":1700000000000,"runId":"example","path":"lead/review/api","type":"TEXT_DELTA","data":{"text":"发现一处空值返回"}}

```

- RUN_STARTED / RUN_FINISHED 对应整个任务。WORKER_STARTED / WORKER_FINISHED / WORKER_FAILED / NODE_SKIPPED 对应单个节点。
- MODEL_STARTED / TEXT_DELTA / MODEL_FINISHED 是模型流。按 path 分组，避免多个角色文本混在一起。最终展示以 result.text 为准。
- TOOL_REQUESTED / TOOL_FINISHED 标记工具调用。TOOL_FINISHED.status 在 data 中，可为 ok、denied、error。
- APPROVAL_REQUESTED 的 data.approval 包含 id、path、tool、risk 和经过编码的 arguments。APPROVAL_RESOLVED 提供审批结果。重新连接时还可查 run.approvals。
- CONTEXT_COMPACTED 报告本轮可用历史在压缩前后的消息数 `before` 和 `after`。可选的 `beforeContentChars` 和 `afterContentChars` 统计消息正文与工具调用参数的 UTF-16 长度，不含 JSON 外壳、当前输入和仅授权一次的本地附件。只有回答被摘录时，消息数可能保持不变。
- 最近 4096 条事件保留在内存。重连设置 `Last-Event-ID: 12` 从第 13 条开始。若游标落后太远，先收到 gap 事件及首个可用序号，随后收到缓存内容。断开 SSE 不会自动取消任务。
- 原生浏览器 EventSource 无法直接设置 Authorization。浏览器宿主请使用支持请求头的流式客户端，或在桌面进程内通过 Backend 接入。不要把令牌放在 URL 里。

## 团队复核与宿主命令

在 `POST /plans` 中指定宿主提供的业务预设。局部重做的预览路由为 `GET /boards/{id}/tasks/{taskId}/impact`，确认仍走 `POST /boards/{id}/commands`。详见[分支重做](rework.md)。`GET /boards/{id}` 中的 `projections.review` 是业务预设生成的只读视图，展示单据、可追溯来源与项目决定。

绑定记录使用服务端预设的 `binding`，包括面板标识和单据标识。重复打开相同授权范围、模板、预设和绑定记录时，服务端返回同一工作区。客户端应使用返回的 `board.id`，不可假设新请求的编号被采纳。普通空白工作区不参与单据合并。

`view.reworkable` 只列出可以申请预览的来源。服务端在预览与提交时分别验证实际依赖、权限、证据版本和变更范围。`projections.review.changes` 含 `field`、`label`、`unit`、`before`（宿主草稿基准）、`after`（建议值）及 `previous`（上一份交付的建议值）。`staleTasks` 表示已经变化的来源，`retained` 和 `recomputed` 给出本版沿用与更新的任务。

独立 Java 测试宿主的 `stock-review` 和 `evidence-review` 使用固定样例。创建后可按已有工作区编号、本地规划方式生成分工。离线宿主提供 `host.delay` 模拟采购回执变化，`host.practice` 从已验收状态重新开始。这些命令仅接收空对象，不能用于通用业务写入。其他宿主必须在服务端重新验证单据权限。
