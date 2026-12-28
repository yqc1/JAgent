# JAgent 桌面工作台

## 先登录，再连接模型

1. 打开 JAgent，点「通过 GitHub 网页登录」。Windows 便携包内置 GitHub CLI。先核对权限，再点「获取网页授权码」和「复制并打开 GitHub」，在 `github.com/login/device` 粘贴验证码并授权。已有登录记录可点「使用 GitHub CLI 登录」。[查看权限和账号说明](github.md)。
2. 核对账号，选择 DeepSeek、OpenAI、Anthropic 或兼容服务。确认请求域名后填写自己已有的 API Key，输入模型 ID 或点「读取模型列表」。
3. 点「验证并进入工作台」。验证通过才会启动工作区。测试会向所选模型发送一次简短请求，可能产生少量费用。遇到 401 请检查密钥与服务商是否匹配。网关不支持模型列表时可直接填模型 ID。
4. 再次打开仍需登录。默认通过模型列表核对已保存的模型，成功后进入工作台。关闭自动核对后，可手动「核对列表并进入工作台」，无需再发测试消息。要换账号，请打开「偏好设置 → 退出登录」。要添加其他模型，用「模型与服务」。

| 第一步 · 登录 | 第二步 · 使用自己的密钥 |
| --- | --- |
| [![登录页](images/desktop-signin.png)](images/desktop-signin.png) | [![连接模型](images/desktop-provider.png)](images/desktop-provider.png) |

## 先和主 Agent 对话

个人工作区和本地任务都由主 Agent（`assistant`）接收消息。按 Enter 换行，按 Ctrl + Enter 发送，macOS 用 ⌘ + Enter。配置多个模型后，点输入区下方的模型名切换。可以用方向键浏览，Enter 确认，Esc 取消。

第一次使用只有主 Agent。本地员工和网页员工都要由你确认创建。内置的客户咨询示例需要在「模型与服务 → Agent 绑定」主动开启。它的角色只用于示例业务和看板。外部工作区可以展示由宿主注册的角色。[创建你的第一位员工](employees.md)

## 自动协作

1. 在个人工作区输入「帮我建个周报助理，负责整理进展、风险和下周计划。」发送后，主 Agent 可通过 `create_employee` 提出员工档案，核对后点「确认创建员工」。要自己编辑，可以在发送前点「手动填写」，或打开「我的员工 → 创建员工」。描述日常工作时，本机规则也会提供可忽略的建议。
2. 说「整理一下这周的进展，周一上线搜索，周五复盘。」匹配的人会在发送前显示。也可以用 `@员工名称` 点名。主 Agent 不会在空名单或无匹配时临时造人。输入框的「工作文件」显示当前目录，可切换到可信的项目。[用 Git 提交生成日报](local-tasks.md)
3. 如需明确接力，先分别创建成本分析师、风险顾问和决策复核员，关键词分别为「总成本」「人数变化」「交叉复核」。输入「30 人团队，月付每人 100 元，年付每人 960 元。请分别核算总成本、评估人数变化风险，再交叉复核并给建议。」发送前检查三人名单。由模型提出本轮分工，桌面展示服务端实际执行的依赖和状态。分工质量取决于模型。
4. 点「本次主 Agent 独立处理」跳过本条消息的分工。需要长期关闭时，点输入区的「自动协作」切换为「独立处理」。点「接手编辑」会请求停止本轮，保留原问题供你编辑。已有新草稿时优先保留新草稿。切页后可从侧栏找回首次运行中的对话。取消不撤销已经发生的调用或费用。

**费用与范围**　员工与主 Agent 使用本轮模型。一次成功交付至少需要两次模型调用，多人时至少为人数加两次。工具结果可能带来额外模型调用。规划步骤接收本条消息和所选员工的职责。员工只接收本次分工和指定的前置报告，不接收历史会话或网页登录态。员工可以使用当前目录开放的环境、文件、Git 和终端工具。主 Agent 在原会话复核。已完成报告可重开查看，无须重复调用。

[![两项并行分析和等待交接的复核员工](images/desktop-auto-live.png)](images/desktop-auto-result.png)

## 需要固定分工时使用协作看板

自动协作随当前会话保存。需要跨轮追踪、单独分配工具或指定复核人时，可以用看板。

1. 在有角色的外部工作区里点击「任务分工」。个人工作区开启客户咨询示例后，点侧栏工作空间右侧的「＋ → 手动分工」可以带入普通会话草稿。只在本机处理的草稿不会被带入。
2. 点「生成分工」。默认本地规划不调用模型，改选模型规划会发送目标与角色简介。展开任务调整成员、模型、提示词、工具、技能及时限。换人会切换到该成员的默认模型，保留自定义提示词，并移除不再适用的权限。关闭窗口保留会话草稿。
3. 「仅创建任务」会保存分工。「创建并执行」会启动就绪任务，可能产生模型费用。示例中两名成员并行核对，第三名等前两项交付后起草回复，交你复核。
4. 在协作图点汇总任务，可查看尚未完成的前置任务。「接收并等待」会在条件满足后执行。重开工作区时，若之前接受的任务已暂停，核对已完成的操作后再恢复。执行中断的任务有可能从头运行。

如果某一步失败，先点开任务查看 HTTP 状态和检查建议。核对已经完成的文件操作，确认可以重试后，点「重新执行」。仅重试失败的汇总任务时，前置任务的文件和版本保留在原处。重试可能产生模型费用。

| 会话入口 | 交接与前置任务 |
| --- | --- |
| [![会话入口](images/desktop-start.png)](images/desktop-start.png) | [![接收并等待](images/desktop-dependencies.png)](images/desktop-dependencies.png) |

每个 GitHub 账号使用单独的本机目录。0.6.0 的数据保留在原处，升级后首次登录需重新配置自己的密钥。密钥只在本机加密保存。详见[身份、存储和设备授权](github.md)。

## 桌面演练与版本对比

先点「偏好设置 → 返回离线示例」，再打开侧栏「协作演练」。两个案例使用同一个 [Java 复核流程](../jagent-team/src/main/java/dev/jagent/team/review/ReviewFlow.java)。演练使用示例数据，只在本机执行，没有额外模型调用。普通启动时，可从「偏好设置 → 返回启动配置」回到个人模型。

- 选择「供应商延期」。在右侧核对原文，点「模拟供应商延期」。旧建议会标记过期。点「预览局部重做」核对在途和汇总两项，填写反馈并确认。新版补货建议从 70 件变成 94 件，库存结果仍为 v1。
- 选择「差旅归属」。核对出差申请和培训通知，选择其中一个项目。可以在答复前退出应用再回来。该决策点保存在本机，不需要模型持续等待。
- 点击「验收本次交付」只记录这次复核。完成后可以「再次演练」，原有文件、消息和决定仍可从历史查看。

[工具与提示词](images/desktop-permissions.png) · [影响预览](images/desktop-impact.png) · [对比结果](images/desktop-changes.png) · [GitHub 身份](github.md)

普通任务也可从详情预览局部重做。个人配置生成的角色会开放受限重做。外部配置需为角色显式设置 `allowRework: true`。只有当前交付、工具、技能及所有受影响步骤都通过检查时，才可确认。实际模型调用可能计费。外部资料是否仍适用需由宿主或用户确认。

[启动与打包](../desktop/README.md) · [本地任务、技能与 MCP](local-tasks.md) · [业务接入](#业务系统接入) · [协作接口](collaboration.md) · [验证记录](verification.md)

![桌面工作台，展示四个协作任务和等待人工确认的采购单](images/desktop-workbench.png)

## 第一次使用

Windows 便携包解压后打开 JAgent.exe。源码开发使用 JDK 21 和 Node.js 24，执行 `.\jagent.cmd desktop`，Linux 和 macOS 使用 `./jagent desktop`。脚本会在后端 JAR 缺失时构建，在前端依赖缺失时执行 npm ci。修改 Java 源码后请重新执行 Maven 构建。

完成登录并连接模型后可切换到离线示例。离线工作区包含示例库存、订单和确定性规则。菜单「偏好设置」显示本次连接来源。可以通过以下流程熟悉操作。

1. 在「协作」中选择 T-03。采购单 PO-208 有 24 件在途，预计到仓日未知。「暂不计入」得到 94 件草稿，「确认计入」得到 70 件草稿。两个决定都不会写入业务系统。
2. 点击「业务面板」，切换 7、14、21 天。查看来源任务，核对库存量。点「核对模拟申请」，可以拒绝、暂时关闭或确认。重新测算会撤销旧的待确认申请。已提交的示例计划锁定，继续演练可新建一份补货示例。
3. 从侧栏进入「订单售后」。可以先协同分析再创建工单。写操作会出现一次性工具审批，列出实际调用参数。在本地示例中允许后更新内存中的订单，退出进程即重置。
4. 进入「会话」，载入 Java 示例，运行单个角色或审查团队。查看执行过程、角色输出，使用「分支」从已提交会话派生独立上下文。

Ctrl+N 选择「补货示例」后可以挑选其他仓库商品。华南仓 WH-318 的 PO-315 有 12 件在途。选择计入时 14 天草稿为 40 件，切换至 7 天后本期需求已覆盖。商品选择、折线图、在途口径和申请数量由 Java 的同一份[业务视图](collaboration.md#从业务记录创建工作区)驱动。

![华南仓的实际库存、在途量和补货建议](images/desktop-south.png)

## 找回会话、草稿和回答

最近会话按更新时间排序。按 Ctrl+K 搜索首条用户消息中的关键词，或在「运行记录 → 已保存会话」里按标题、编号筛选。新建分支会附带短标记。回答支持表格、代码、列表、原文与复制。未发送的文字会在当前进程内按工作区和会话分别保存，切换回来后可从「草稿」继续。关闭窗口后草稿清空。参见[走查前后对比](ux-review.md)。

## 在桌面上切换模型

从侧栏打开「模型与服务」。也可以从偏好设置进入，或点击会话顶部的设置按钮。选择「添加模型」，填写服务商、请求地址、凭据和模型 ID。编辑中的模型不会参与当前工作。点击「读取列表」可以看到该接口实际返回的 ID。打开生成参数可调整温度、最大输出长度，DeepSeek 还可选择是否开启思考模式。点击「测试连接」会通过 Java 发起一次独立的短请求，可能产生费用。测试不会发送当前对话、客户资料、工具或技能。最后点击「保存并应用」。更换默认模型、其密钥或流式选项时，保存也会发起验证请求。



「Agent 绑定」允许主 Agent、事实梳理、核对信息、汇总撰写分别跟随默认设置或固定在某个模型。切换单次会话或指派的模型，不会覆盖其他角色的默认值。模型切换时请确认新服务可以接收本次任务和已有上下文。已有 Java 服务或导入的 JSON 通过 [allowedModels](configuration.md#角色和团队) 决定授权范围，桌面不会把个人密钥写进宿主配置。



保存后可以从「会话 → 执行过程」核对实际使用的模型和用量。切换到「业务面板 → 客户咨询」，填写示例反馈并点击「生成草稿」，可查看三个步骤的状态和汇总答复。生成的内容留在工作台内，供人工审核。

「偏好设置 → 后端连接」会显示 Java 端口、版本、Agent 数量与模型标识。若由桌面托管本地模型，还会单独显示推理服务状态。[本地运行说明](../desktop/README.md#使用本机模型)包含 GGUF 配置和命令行示例。

## 处理本地文件

使用个人模型时，点击会话上方的「本地任务」。可以只选资料目录，也可以独立添加技能目录和本机 MCP 程序。打开「载入练习示例」后能在隔离的练习目录处理会议纪要和报销表。写入申请默认关闭。参见[练习步骤与三人交接示例](local-tasks.md)。

## 动态指派

示例的四个固定业务节点由 Java 业务规则管理。要自由组建团队，可在该计划中追加任务，或点工作空间旁的「＋」新建空白协作。交互键在 macOS 上使用 Command。

- 用「指派 Agent」选择已注册的角色和模型绑定。确定任务目标、交付格式、预算和失败策略。每个角色可以从获准的模型中独立选择。只有一个模型时，界面只显示这个可用项。
- 在「工具与技能」中选择最小权限，按需补齐技能依赖。角色切换会保留各自的临时工具选择、技能和提示词，敏感能力需要重新确认。直接点选当前角色不会重置输入。内置技能目录只向模型提供本次选中的名称和简介。服务重新加载后如果技能内容有变化，原任务需要重新指派。
- 在「提示词」中插入允许的变量并查看展开结果。指定的提示词附加在宿主指令之后。工作区资料、前置结果和收到的最近消息以数据形式附在本次输入中。
- 在「依赖与通信」设置前置任务、双方可达范围和复核路由。提交后先进入待接收，点击「接收并执行」才参加调度。满足全部依赖后自动开始，多个就绪任务允许并发执行。超过六项自动切换到任务列表。
- 交付进入复核时，选定的收件人会收到复核请求。当前本地模式的最终通过或退回由工作区负责人操作。退回后恢复执行会带上意见。只有生效的交付结果能解除依赖。
- 一个任务只看到它本次指派版本的收件箱。负责人可以查看全局历史，发送时没有伪装其他任务的入口。历史筛选与收件人独立，输入、消息类型、附件按工作区、任务板、身份、收件任务版本和引用消息分别保留。草稿只在当前连接内有效。

![选择工具与技能时检查依赖、风险和执行上限](images/desktop-tools.png)

### 在本机复现任务间问答

新建空白协作。指派 T-01，目标填写 `/ask-peer T-02 近七天需求是多少？`。再指派 T-02，保留「数据计算」工具。两个任务使用团队通信，T-02 不依赖 T-01。先接收 T-01，它会等待对方答复。再接收 T-02，检查消息中的引用关系和 T-01 的交付物。任务获得答复后继续执行。受限任务、循环等待和已改派收件人会被拦截。

离线指令也支持 `/ask 问题`、`/send T-02 消息`。真实模型使用 `team_inbox`、`team_send`、`team_reply`、`ask_owner` 和 `ask_peer` 工具。工具是否调用由已接入的模型及其配置决定。普通回答无法替代一次性写入审批。

## 业务系统接入

### 1. 用 JSON 提供自己的面板

参考 [business.json](../examples/business.json)。它将客户咨询表单连接到 facts、policy 和 reply 三个角色。启动前把 models.local 的模型 ID、接口和流式选项改为实际服务支持的值。云端凭据只引用环境变量名称。

```powershell
.\jagent.cmd desktop --config examples/business.json
```

也可以从偏好设置选择可信 JSON。表单支持 TEXT、MULTILINE、CHOICE 和 INTEGER。工作区动作指向已注册的 Worker，真实工具风险由服务端控制。配置中的企业应用程序、技能和 MCP 服务具有实际本机权限。使用前阅读 [使用边界](../SECURITY.md)。

### 2. 用 Java 注册现有业务服务

**可运行的费用复核示例**　使用 JDK 21 完成后端构建并安装桌面依赖后，在 `desktop` 目录运行 `npm run example:expense`。它会启动[独立 Java 服务](../jagent-examples/src/main/java/dev/jagent/examples/ExpenseWorkspace.java)并打开单独的临时目录。完成桌面登录和模型验证后，点击「偏好设置 → 返回启动配置」。费用复核示例本身使用本机数据。

1. 在「业务面板」中核对报销单 BX-1042。`finance` 通过只读工具 `lookup_claim` 查询金额和材料。
2. 选择「提交复核」，检查参数后允许本次调用。列表应显示「已提交」。相同单号重复提交只返回已有状态。
3. 回到「协作」，给 finance 指派目标「核对 BX-1042」。取消查询工具后，该任务无法取得金额。写操作只注册为业务面板动作。
4. 退出示例后，启动脚本停止自己创建的服务并清理演示工作区。独立部署时服务由业务宿主管理，桌面端只使用本机接口。

在需要提供业务回调的进程引入 jagent-server 并安装 AgentModule。下面的示例将审批入口绑定到已存在的业务方法。示例参数 service 表示企业自己的业务接口，业务服务应在实施动作前重新读取记录、校验操作者权限并处理幂等。

```java
import dev.jagent.business.*;
import dev.jagent.core.*;
import dev.jagent.server.*;
import dev.jagent.team.board.*;
import java.nio.file.Path;
import java.util.concurrent.CountDownLatch;

AgentModule expenses = catalog -> catalog.panel(
    OperationPanel.builder("expense", "费用复核")
        .field(OperationPanel.Field.text("claimId", "单号", "输入报销单号"))
        .action("check", "查询", Tool.Risk.READ,
                (input, ctx) -> service.inspect(input.get("claimId")))
        .action("submit", "提交复核", Tool.Risk.WRITE, (input, ctx) -> {
            ctx.check();
            return service.submitForReview(input.get("claimId"), ctx.runId());
        }).build());

var config = AppConfig.load(Path.of("config/business.json"));
try (var app = Application.open(config, Path.of("config"), expenses);
     var api = new LocalApi(app.backend(), 7071, System.getenv("JAGENT_TOKEN"))) {
    app.backend().collaboration(BoardStore.directory(Path.of("data/boards")));
    api.start();
    new CountDownLatch(1).await();
}
```

在另一个终端为桌面进程设置与该服务相同的 `JAGENT_TOKEN` 和 `JAGENT_DESKTOP_PORT=7071`，然后执行 `.\jagent.cmd desktop`。令牌使用足够长的随机值，不要写入仓库。桌面只连接 127.0.0.1。关闭窗口时不会终止独立运行的服务。Java 完整实现可查 [AfterSales](../jagent-server/src/main/java/dev/jagent/server/AfterSales.java) 与 [Inventory](../jagent-server/src/main/java/dev/jagent/server/Inventory.java)。

### 3. 用 React 扩展操作区

标准字段直接由宿主渲染。要增加图表、证据卡或专用操作区，在 `desktop/src/panels/extensions/` 新建 TSX 文件，导出 `PanelExtension`。下例匹配上面的 expense 面板。

```tsx
import type { PanelExtension } from '../sdk'

export default {
  panelId: 'expense',
  Body({ item, fields, readOnly, setField }) {
    return (
      <section className="stack">
        <h3>{item?.title ?? '费用复核'}</h3>
        <p>当前单号 {fields.claimId || '未填写'}</p>
        <button className="btn" disabled={readOnly || !item}
                onClick={() => setField('claimId', item!.id)}>
          使用选中记录
        </button>
      </section>
    )
  },
} satisfies PanelExtension
```

重新构建时，Vite 会自动收集这些静态模块，重复的 panelId 会导致注册失败。可参考 [库存图表](../desktop/src/panels/extensions/inventory.tsx)、[公开参数](../desktop/src/panels/sdk.ts) 和 [宿主面板](../desktop/src/panels/Business.tsx)。扩展与应用一起构建，拥有与界面相同的信任级别。当前不下载或执行远程面板脚本。

### 4. 嵌入已有 Vue 3 业务页面

可单独安装 [@jagent/vue](../sdk/vue/README.md)，把 `JAgentPanel` 挂在单据详情区，或用 `JAgentWorkbench` 组合会话、业务面板、协作与运行。Vue 使用与桌面相同的 Java 协议。业务登录、单据权限和写入幂等由业务服务负责。参见[差旅宿主页面](../sdk/vue/example/App.vue)与 [Java 服务](../jagent-examples/src/main/java/dev/jagent/examples/TravelDesk.java)。

## 桌面实现边界

| 层 | 责任 |
|---|---|
| desktop/host | Electron 主进程管理本地窗口、Java 生命周期、回环地址和窄接口。渲染进程没有 Node.js 接口或服务令牌 |
| desktop/shared | 类型化的指派、消息、面板、执行事件和传输契约 |
| desktop/src | React 控制器、V2 主题、通用组件、Radix 模态焦点管理与可信业务扩展 |
| jagent-team | BoardService、指派校验、任务状态、依赖、消息路由、交付和快照 |
| jagent-server | 运行适配、权限上限、业务模块、HTTP 资源和 SSE 通知 |

设计参考 V2 原稿 和 [Apple 设计评审](../design/reviews/desktop-v2-apple-hig.md)。Electron 宿主配置参考 [Electron 安全指南](https://www.electronjs.org/docs/latest/tutorial/security) 和 [自定义协议](https://www.electronjs.org/docs/latest/api/protocol)。

这是单用户本机工作台。模型、报销权限、真实库存与订单服务由接入方提供。工作区快照采用单进程写入，重启后恢复状态，不会自动重放被中断的任务。暂停会取消当前尝试，恢复会从任务开头重新执行。已发生的外部副作用需要业务系统处理。
