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

登录后直接在会话里说要完成什么。按 Ctrl+Enter 发送，macOS 使用 ⌘+Enter。新账号只有主 Agent，没有预设的客户、团队或工作记录。需要长期重复的分工时，可以说「帮我建一位周报助理，负责整理进展、风险和下周计划」。核对档案，确认后才会保存。也可以从左侧「我的员工」创建、编辑、停用或移除员工。[员工和业务系统](employees.md)

## 自动协作

打开「自动协作」时，主 Agent 结合对话和已启用员工的职责判断要不要分工。普通问答由主 Agent 直接答复。信息不足时会追问。有合适人选就能派工。你可以在开头使用 `@名字` 限定本轮人选，也可以切换为「独立处理」。看不到协作卡时，先在「我的员工」核对员工是否启用、是否只允许点名，再确认所选模型支持工具调用。

![会话内的成本、风险和复核分工](images/desktop-auto-live.png)

- **看进度**。主 Agent 在左侧，每位员工有独立的连线。光点向员工移动时表示正在处理，回传时表示主 Agent 正在汇总。等待批准或等待上游的连线保持静止。点击员工查看分工、依赖和交付。
- **查看结果**。本轮全部交付后，协作卡默认展开。重新打开历史会话时，卡片默认折叠，查看交付不会重新执行任务。展开[员工动态分栏](images/desktop-auto-side.png)可同时阅读会话，按 Esc 返回。
- **控制动效**。点击卡片或分栏中的「动效」可以暂停或重新开启动画，任务继续执行。「偏好设置 → 协作动效」可以恢复「跟随系统」。系统开启减少动态效果时，默认以文字和状态图标显示进度。
- **接手**。停止后续自动执行，恢复问题供你修改。接手后的草稿默认由主 Agent 独立处理。已输入下一条时，先保留这份草稿。
- **停止**。按协作卡或输入框的停止键。尚未执行的工作和待批操作会取消。已执行的命令、文件变更、网站的自动保存和已经发送的模型请求无法撤回。
- **处理拒绝**。员工操作被拒绝后，依赖其交付的任务跳过，已经完成或互不依赖的工作保留。员工被停用、移除或改档后，原授权不能继续用于该员工的工具操作。

主 Agent 一次可向 1 到 4 位员工分工。独立工作可并发，有前置任务时等待指定的报告。模型可能判断不准确，每次调用都可能产生费用。参见[调度与工具契约](auto-team.md)。

## 当前会话权限

在输入框左下角的「＋」旁选择访问权限。初始为「请求批准」，可切到只读、工作区自动或完全访问。提升权限会打开桌面确认框，默认选取消。

[![当前会话的权限菜单](images/desktop-session-access.png)](local-tasks.md#当前目录的权限)

权限适用于当前会话主 Agent 和受派员工，从下一次发送起生效。正在执行的工作保持原权限，需要立即中止时点「停止」。新会话、会话分支、切换工作区、退出账号或重启后，新的会话或连接恢复「请求批准」。原会话在同一连接下仍使用自己的权限。

完全访问可直接修改文件和执行命令。命令以操作系统账号运行，可以访问目录外的内容或联网。创建员工、MCP 以及网页操作保留单独确认。文件和命令必须先在当前工作目录可用。详见[权限矩阵与本地工具](local-tasks.md)。

## 需要固定分工时使用协作看板

看板适合有明确负责人、工具范围、依赖关系和复核要求的工作。通过「工作空间」旁的加号新建任务，按需指派。个人会话的临时授权不会扩展到独立看板、业务面板或接入的外部 Java 服务。配置的业务服务可以提供自己的角色与工作流。

## 找回会话、草稿和回答

最近会话按更新时间排序。按 Ctrl+K 搜索首条用户消息中的关键词，或在「运行记录 → 已保存会话」里按标题、编号筛选。新建分支会附带短标记。回答支持表格、代码、列表、原文与复制。未发送的文字会在当前进程内按工作区和会话分别保存，切换回来后可从「草稿」继续。关闭窗口后草稿清空。参见[走查前后对比](ux-review.md)。

## 在桌面上切换模型

在「模型与服务」添加模型，确认服务地址、认证方式和模型 ID。读取列表失败时，可以手填服务商提供的 ID。测试连接会发出一条独立请求。保存前核对默认模型。会话输入框右侧可以切换已配置模型，下一次请求可能包含当前会话历史，请先确认目标服务适合接收这些信息。回答后的「工作记录」可用于核对模型与执行过程。已有业务服务通过 [allowedModels](configuration.md#角色和团队) 指定允许的模型。

## 处理本地文件

默认连接当前账号的「工作文件」。点击会话输入框的目录名，选择自己的项目目录。可另选技能目录和可信的 MCP 服务。外部目录和服务只在当前连接生效。可查看[目录选择、技能格式与 MCP 配置](local-tasks.md)。

## 动态指派

需要逐项设置负责人、工具和依赖时，点工作空间旁的「＋」新建空白协作。可选角色来自当前 Java 宿主的注册表。交互键在 macOS 上使用 Command。

- 用「指派 Agent」选择已注册的角色和模型绑定。确定任务目标、交付格式、预算和失败策略。每个角色可以从获准的模型中独立选择。只有一个模型时，界面只显示这个可用项。
- 在「工具与技能」中选择最小权限，按需补齐技能依赖。角色切换会保留各自的临时工具选择、技能和提示词，敏感能力需要重新确认。直接点选当前角色不会重置输入。内置技能目录只向模型提供本次选中的名称和简介。服务重新加载后如果技能内容有变化，原任务需要重新指派。
- 在「提示词」中插入允许的变量并查看展开结果。指定的提示词附加在宿主指令之后。工作区资料、前置结果和收到的最近消息以数据形式附在本次输入中。
- 在「依赖与通信」设置前置任务、双方可达范围和复核路由。提交后先进入待接收，点击「接收并执行」才参加调度。满足全部依赖后自动开始，多个就绪任务允许并发执行。超过六项自动切换到任务列表。
- 交付进入复核时，选定的收件人会收到复核请求。当前本地模式的最终通过或退回由工作区负责人操作。退回后恢复执行会带上意见。只有生效的交付结果能解除依赖。
- 一个任务只看到它本次指派版本的收件箱。负责人可以查看全局历史，发送时没有伪装其他任务的入口。历史筛选与收件人独立，输入、消息类型、附件按工作区、任务板、身份、收件任务版本和引用消息分别保留。草稿只在当前连接内有效。

![选择工具与技能时检查依赖、风险和执行上限](images/desktop-tools.png)

### 任务间问答

需要发起问题时，在「依赖与通信」授权收件范围。按需配置 `team_inbox`、`team_send`、`team_reply`、`ask_owner` 与 `ask_peer`。只有注册并获准使用的工具可以处理这些操作。任务会等待匹配的问题回复，不能用普通消息代替一次性批准。[验证代码](../desktop/tests/coordination.mjs)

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
