# 后端设计

## 运行模型

`Worker` 是最小执行单元。一个不可变的 Agent 定义可以被多次调用。每次请求新建 RunHandle，内部持有本次执行的超时、取消状态、并发闸门、事件序号及审批请求。每个子角色拿到自己的 RunContext。上下文只接收父任务显式传入的文字，不共享可变消息列表。

```mermaid
flowchart LR
    Host[Java / CLI / HTTP] --> Backend
    Backend --> Worker
    Worker --> Team
    Worker --> Agent
    Team -->|上下游结果| Agent
    Agent --> Model
    Agent --> Policy
    Policy -->|授权后| Tool
    Tool -->|委派| Worker
    Backend --> SessionStore
    RunHandle --> RunContext
    RunContext --> Events
    RunContext --> Budget
```

应用可以直接使用 `agent.run(...)`，此时无需创建 Backend。Backend 管理命名角色、历史运行和会话的生命周期。默认最多 8 个活动任务，保留最近 128 个运行，淘汰时跳过活动任务。已提交的 FileSessions 会话与持久化任务板可在重启后恢复。运行事件、正在执行的线程及工具审批保留在创建它们的进程中。

## 设计选择

| 模式 | 使用位置 | 约束 |
|---|---|---|
| Builder | Agent、Team、ChatModel | 组装阶段拒绝重名工具、未知依赖和环 |
| 组合 | Worker、Agent、Team | 团队可嵌套，自定义 Java 函数也可作为节点 |
| 策略 | Policy、HistoryPolicy、Team.Input | 权限、历史裁剪和交接格式可单独替换 |
| 适配器 | ChatModel、Actions、McpClient | 把外部协议或普通方法映射到 Model 和 Tool |
| 观察者 | RunOptions.onEvent、eventsAfter | 事件按运行递增，监听器应快速返回，网络读取走缓存 |
| 装饰器 | ModelTape | 记录和严格回放模型边界，用于单线程、单角色测试 |
| 仓储与写租约 | SessionStore、MemorySessions、FileSessions | 同一会话并发写入会被拒绝，成功后才保存 |
| 外观 | Backend、Application | 统一入口和 MCP 进程所有权 |
| 注册表 | Catalog、AgentModule、OperationPanel | 业务系统声明面板及动作，按宿主注册表执行并重新校验字段和风险 |
| 命令与快照 | BoardService、BoardRoom、BoardStore | 单板按版本串行变更，快照和幂等回执一起提交 |
| 适配器 | BoardLibrary、ConfiguredLibrary | 把宿主 Agent 投影成可指派角色，在执行前收紧可用工具和技能 |

## 单次执行

1. 主管线程取得会话写租约，读取上次成功提交的快照。没有会话 ID 时不保存。
2. 根 Worker 在虚拟线程中运行。`HistoryPolicy.compact` 从近到远保留连续问答，再将完整的工具调用和返回按轮次从近到远放回。最后一轮仍超过预算时，仅对可裁剪的长文本答复保留标明省略的首尾。用户原话、未完成回合、带本地引用或多次答复的回合不会被截断。过大且无法裁剪的回合会被排除。默认预算为 64,000 个 JSON 字符，当前回合另算。原始会话保持完整。字符数不能代替模型的 token 计数。
3. 模型调用先申请整个任务共享的并发许可，收到响应后释放，随后才执行工具。这样在并发上限为 1 时，主 Agent 委派给子 Agent 也不会占死许可。
4. 每个工具调用依次进行名称、参数、风险及审批检查。单角色内按返回顺序调用工具。失败作为工具结果返回给模型，模型可以自行修正。拒绝审批只拒绝这一次操作。
5. 到达终态后仅成功任务提交会话。文件存储用单独锁文件和同目录临时文件原子替换。写入提交开始之后取消会返回 false。
6. 事件的 RUN_FINISHED 携带最终状态和用量。使用 `await()` 或 `completion()` 获取完整结果。

## 多 Agent 协作

- 固定流程用 Team。无依赖的节点可同时运行，后继只等待自己的直接依赖，收到的结果按声明顺序排列。最后只剩一个输出节点时直接返回其文本，多个输出节点时返回按节点名组织的 JSON。
- `FAIL_FAST` 会中断其他分支。`SKIP_DEPENDENTS` 跳过失败节点的后继，让不依赖它的节点继续。部分成功时回答包含 `failedOrSkipped`。没有任何可用输出时整个团队失败。
- 动态委派通过 `Delegation.to` 将指定角色注册为工具。子任务从独立对话开始，共用父任务的策略、预算、超时和事件日志。配置文件中的委派环在启动时被拒绝。
- 并发模型数和同时执行的团队节点数分别受 `parallelModels` 和 `parallelism` 限制。单节点收到的数据可以用 Team.Input 精确筛选。跨角色不要传递未审查的秘密。
- 工作流支持协作、嵌套和结果汇总。它在单个 JVM 内执行。需要跨进程调度、分布式锁或崩溃后逐步重试时，应由宿主提供持久工作流层。

## 工作台和业务系统

桌面采用 Electron + React + TypeScript。主进程托管 Java 子进程，也可用端口与令牌连接已有 Java 宿主。渲染进程通过预加载桥调用明确列出的资源，订阅运行事件和任务板版本。自定义操作面板可由 JSON 或 Java 注册。专用 React 视图与客户端一起编译，复用宿主的表单、运行详情和审批。

`sdk/shared` 保存两端共用的协议类型、资源路由、SSE 解析器、会话分支命名、图标与回答结构。`sdk/vue` 提供原生 Vue 组件和 `JAgentClient`。业务应用可注入自有客户端，或用默认 fetch 实现经过同源网关调用 Java。组件卸载撤销订阅，执行详情以服务端快照为准。协作订阅只传版本，命令携带预期版本与命令编号。

- 一次指派有独立的任务版本、前置依赖、通信范围、交付与复核策略。BoardRoom 校验命令，满足条件后由 Backend 分配新的 RunHandle。工具、技能和预算受宿主上限约束。
- Java 业务执行器可通过 `BoardLibrary.Work.context()` 读取本次指派的结构化资料、上游交付、反馈与限定范围内的收件内容。原有 `input()` 仍提供给模型，程序无需再解析格式化的提示词。
- 工作区负责人查看全局历史。任务上下文使用绑定当前指派版本和运行身份的 Mailbox。等待答复时保留问题与执行的绑定，改派后旧收件信息不会传给新身份。
- BoardStore.directory 在同一目录写临时文件并原子替换。每个目录由一个本地服务写入。恢复快照不会重新执行处于中断状态的任务。手动恢复会启动新尝试，业务动作需要独立的幂等保护。

详见[工作台与业务模块](desktop.md)和[动态协作 API](collaboration.md)。

## 业务方法与组队预览

`BusinessActions` 把显式注解的方法适配成 `OperationPanel` 和 `Tool`。两种入口共享同一次类型转换、字段校验和提交约束。`Tool.prepare` 绑定只读预演与待调用的处理器。策略拒绝优先，服务端可以额外要求人工批准。预演在执行前重新计算，业务端负责事务内的版本校验与幂等。

`TeamPlan.Builder` 只组装候选方案。`BoardLibrary.plan` 提供领域策略，配置了模型的工作区也能显式选择一次受限规划。模型仅能表达角色、标题、重点和先后关系。Java 按能力目录补齐工具、技能和版本。提交时 `BoardCommands` 在任务板副本上重新校验各步，全部成功后才发布新快照。单据版本、任务板版本和技能版本分别检查。

桌面和 Vue 共享字段校验、接口路由、角色切换、分工说明与技能依赖检查。服务端保留最终决定权。完整例子见[业务流程](business-workflows.md)。

## 预算与取消

默认共享限制为 32 次模型调用、64 次工具调用、深度 6、4 个并发模型、200000 个供应商报告的 token、单次工具输出 24000 字符、总时长 5 分钟。单个 Agent 最多 16 次模型步骤，可单独配置。token 在供应商返回后记账，供应商未报告的部分记为零。多个在途请求可能超过预算，费用控制还需要供应商侧限额。

取消会中断正在运行的虚拟线程，通知等待审批的工具退出，并阻止迟到结果写入会话。进程外副作用和忽略中断的第三方 Java 代码不能被强制回滚。命令工具会尝试结束子进程。若扩展拥有自己的线程，必须在扩展内管理其生命周期。

## 模块依赖

`jagent-core` 只依赖 Jackson。business、team、models、tools、mcp、testing 各自只依赖 core。Spring Boot Starter 和 server 在边界组合这些模块。examples 演示可执行接入。业务代码可以只依赖 core 并实现自己的 Model。

参考协议包括 [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)、[DeepSeek 思考模式](https://api-docs.deepseek.com/guides/thinking_mode)、[Anthropic 流事件](https://platform.claude.com/docs/en/build-with-claude/streaming) 和 [MCP 工具发现与调用](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)。
