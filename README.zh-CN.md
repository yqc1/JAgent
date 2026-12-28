# JAgent Desktop

**把重复的工作交给一名员工。** 跟主 Agent 说「帮我建个 Git 日报助理」。确认职责后，员工能读取本地提交、附上提交编号，写日报前先让你核对。也可以让多位员工分工，或教网页员工把订单转成回访单。

**[下载 Windows x64 桌面端](https://github.com/yqc1/JAgent/releases/download/v0.11.0/JAgent-Desktop-0.11.0-windows-x64-portable.zip)** · [免登录体验转填](https://yqc1.github.io/JAgent/?lang=zh#try) · [观看 30 秒看板实录](https://yqc1.github.io/JAgent/?lang=zh&watch=1) · [桌面手册](docs/desktop.md) · [English](README.md)

[![成本分析师和风险顾问并行工作，决策复核员等两份报告到齐后再复核](docs/images/desktop-auto-team.png)](docs/desktop.md#自动协作)

上图来自桌面端测试，使用三位手动创建的员工和模拟模型回复。新个人工作区只有主 Agent。[查看交接过程](docs/images/desktop-auto-live.png) · [员工指南](docs/employees.md) · [Java 和 Vue 接入](#给集成人员)

用 Windows「全部解压」或 PowerShell `Expand-Archive` 将完整 ZIP 解压到用户应用目录（如 `%LOCALAPPDATA%\Programs`），打开 `JAgent\JAgent.exe`。内置 Java、Electron 和 GitHub CLI，无需安装开发环境。当前 Windows 预览包未签名，请核对 [SHA-256](https://github.com/yqc1/JAgent/releases/download/v0.11.0/JAgent-Desktop-0.11.0-windows-x64-portable.zip.sha256)。

## 首次进入工作台

1. 点「[通过 GitHub 网页登录](docs/images/desktop-signin.png)」，核对[授权范围](docs/github.md)，获取验证码并在 `github.com/login/device` 完成授权。也可直接用本机已登录的 GitHub CLI 账号。
2. [连接模型](docs/images/desktop-provider.png)。选择 DeepSeek、OpenAI、Anthropic 或兼容服务，填写**你自己的 API Key**。输入模型 ID 或点「读取模型列表」。
3. 点「验证并进入工作台」。首次验证会发送一次简短请求，可能产生少量费用。密钥按 GitHub 账号加密保存在本机。[登录与数据说明](docs/github.md)
4. 在[会话首页](docs/images/desktop-start.png)直接给**主 Agent** 发消息。用 `Ctrl + Enter` 发送，输入区下方可以切换已配置的模型。
5. 输入「帮我建个周报助理，负责整理进展、风险和下周计划。」核对职责、关键词、工作要求后，点「确认创建员工」。也可以在「我的员工」里手动创建。

## 用自己的 Git 项目试一次

1. 对主 Agent 说「帮我创建一个 Git 日报助理，听到『今日提交』就按主题整理当天的提交，附短哈希。」使用支持工具调用的模型，核对[创建提案](docs/images/desktop-hiring.png)并确认。
2. 点输入框里的「工作文件」，选择有独立 `.git` 目录的项目根目录，点「进入工作区」。只要看日报，可以取消「允许申请修改文件」。
3. 输入「今日提交，帮我整理一份日报」。发送前查看匹配到的员工。允许申请修改时，也可以要求「新建 日报.md」，先看完整内容，再决定是否写入。

主 Agent 和员工默认共用当前工作目录，能列目录、搜内容、读文件和查 Git。修改文件、运行 Bash 或 PowerShell 都要逐次确认。命令使用你的系统账号，能访问工作目录之外的文件和网络。创建员工后按需接活，不会自动开启定时任务。[本地工具与权限](docs/local-tasks.md)

## 再试两件日常工作

| 要做什么 | 怎么试 | 你可以控制什么 |
| --- | --- | --- |
| **把周报交给员工** | 创建周报助理后，说「整理一下这周的进展，周一上线搜索，周五复盘。」 | 发送前看匹配的人和最少调用次数。可以本次独立处理、接手编辑或取消执行。[分工和费用](docs/desktop.md#自动协作) |
| **把订单转成回访单** | 在「我的员工 → 用示例试一遍」确认允许读取的列和填入的字段，选一笔订单，预览后填入。 | 网页内容不发给模型。JAgent 不会点击提交，实际网站可能在输入时保存或提交。[网址接入和限制](docs/employees.md) |

[![订单跟进助理展示客户、渠道和备注，等你确认后再填入](docs/images/desktop-web-review.png)](https://yqc1.github.io/JAgent/?lang=zh#try)

**如果确认前，客户改了主意呢？** [直接在浏览器试一次](https://yqc1.github.io/JAgent/?lang=zh#try)。点「预览填入 → 模拟订单变更 → 确认填入」，旧确认会失效，目标表单保持空白。演示使用虚构数据，免安装、免登录、无需密钥。

个人会话用本地规则匹配员工名称和关键词。没有匹配时由主 Agent 自己处理。匹配到 2–4 位员工时，主 Agent 先规划依赖，Java 校验名单和执行顺序，再并行或依次完成工作。每次模型调用都可能产生费用。

## 试试供应商延期

完成设置后，点「偏好设置 → 返回离线示例」。以下演练在本机使用示例数据，不再调用模型。

1. 打开侧栏「协作演练」，选择「供应商延期」。库存和在途两项核对并行完成后，团队建议补货 **70 件**。
2. 点「模拟供应商延期」。原本第 3 天到的 24 件货推迟至第 18 天，超出了备货周期。旧建议暂停验收。
3. 点「预览局部重做」。在[影响范围](docs/images/desktop-impact.png)中确认只更新在途核查和补货建议。库存核对保留原运行记录和交付物。
4. 点「只重做 2 项」，对比 **70 → 94 件**，查看新回执并验收。演练只记录审核结果，不会下单。

[![新版建议与原版对比，库存沿用 v1，另两项更新至 v2](docs/images/desktop-changes.png)](https://yqc1.github.io/JAgent/?lang=zh#practice)

再试试「差旅归属」。两份凭证指向不同的费用项目，Agent 交给你判断。关掉工作台后再打开，仍能从[原来的问题](docs/images/desktop-evidence.png)继续。已经执行中的任务若中断，需要先核对现场再恢复。

## 从演练走向日常任务

- **任务分工**　在已配置角色的看板里预览分工、依赖和通信范围，逐项设置[工具、技能、提示词和执行上限](docs/images/desktop-permissions.png)。可以只创建任务，也可以立即执行。
- **任务通信**　支持定向提问、广播、引用、文件交接和反馈。查看依赖图时可以定位阻塞任务。
- **本地任务**　在「模型与服务」配置模型后可直接使用「工作文件」，按需切换目录或连接技能和 MCP 服务。可以用会议纪要生成行动清单，或在练习中按需加入两名示例角色。详见[本地任务指南](docs/local-tasks.md)。
- **权限与身份**　桌面端需登录 GitHub 并验证个人密钥，工作区按账号分开。服务权限、模型密钥和文件授权独立管理。[GitHub 连接说明](docs/github.md) · [使用边界](SECURITY.md)
- **按依赖重做**　只允许宿主明确开放、且仅使用读取与草稿工具的任务。服务端在预览和确认时检查版本、授权与依赖。详见[局部重做契约](docs/rework.md)。

## 给集成人员

| 目标 | 入口 |
| --- | --- |
| 接入独立 Spring Boot 和 Vue 3 应用 | [下载示例工程](https://github.com/yqc1/JAgent/releases/download/v0.11.0/JAgent-Spring-Vue-0.11.0.zip) · [源码与启动步骤](examples/spring-vue/) |
| 添加 Java 依赖 | [项目 Maven 源](docs/spring.md) · [依赖与源码压缩包](https://github.com/yqc1/JAgent/releases/download/v0.11.0/jagent-maven-0.11.0.zip) |
| 在业务页面放入悬浮助手 | [Vue SDK](sdk/vue/README.md) · [差旅回放](https://yqc1.github.io/JAgent/?case=travel&lang=zh) · [补货回放](https://yqc1.github.io/JAgent/?case=stock&lang=zh) |
| 用单个 JAR 验证真实后端 | [下载 Java 试玩包](https://github.com/yqc1/JAgent/releases/download/v0.11.0/jagent-playground.jar) · [运行与保存进度](docs/playground.md) |
| 声明业务操作和复核流程 | [业务面板](docs/business-workflows.md) · [补货示例](jagent-server/src/main/java/dev/jagent/server/samples/StockReview.java) |

<details>
<summary>水滴悬浮助手与集成设计</summary>

## 水滴悬浮助手

在现有 Vue 3.5 页面中导入 `JAgentWidget` 与 `@jagent/vue/style.css`，放入 `<JAgentWidget worker="finance" />`。也可在应用入口调用 `mountJAgentWidget({ worker: 'finance' })`。悬浮入口支持贴边拖动，宿主可替换形象、传入当前记录、拦截发送、添加快捷操作和业务面板。

默认显示透明水滴和蓝白对话窗。需要此前的机器人外观，可切换到 `skin="classic"`。差旅示例支持把选中的项目填入原单草稿并撤销，业务送审仍需单独确认。

[核对项目](docs/images/widget-answer.png) · [草稿回填](docs/images/widget-filled.png) · [接入说明](sdk/vue/README.md) · [业务组件示例](sdk/vue/example/TravelAssistant.vue) · [收起状态](docs/images/widget-closed.png) · [展开对话](docs/images/widget-open.png) · [自定义面板](docs/images/widget-slot.png)

</details>

## 从示例上手

**Windows x64 便携包**　将 `JAgent-Desktop-*-windows-x64-portable.zip` 完整解压到用户应用目录，例如 `%LOCALAPPDATA%\Programs`，打开 `JAgent\JAgent.exe`。包内已包含 Java 和 Electron。首次启动需登录 GitHub 并验证个人 API Key，之后可切换到离线示例。详见[启动和打包](desktop/README.md)。

- 打开侧栏[模型与服务](desktop/README.md#在界面中配置模型)，添加 DeepSeek、OpenAI、Anthropic、兼容 API 或本机 GGUF，测试连接并按 Agent 绑定模型。可在会话与单次指派中另选模型。「偏好设置 → 后端连接」显示 Java 与本地推理状态。[查看桌面实测记录](docs/verification.md)。
- 用个人模型打开「会话 → 本地任务 → 载入练习示例」，从会议纪要生成行动清单，用 MCP 核对报销金额，或让三名 Agent 协作交接。参见[本地文件、技能、MCP 和改派示例](docs/local-tasks.md)。云模型可能收到所读资料并产生费用。
- 在离线工作区的「协作」中点 T-03，选择是否计入 24 件在途货品，在「业务面板」查看 14 天补货量与提交前检查。通过 Ctrl+N 选择「补货示例」并切换仓库商品，核对不同的采购单、库存和草稿。示例数据只在本地处理。
- 需要长期跟踪任务时，点侧栏工作空间右侧的「＋」创建空白协作，再点「指派 Agent」设置角色、工具、技能、提示词、依赖和复核人。确认后点击「接收并执行」。参见[任务间问答示例](docs/desktop.md#在本机复现任务间问答)。
- 在「会话」中载入示例代码，运行审查团队，查看并行分支与最终汇总。
- 开发者可在完成源码构建和桌面依赖安装后，在 `desktop` 目录执行 `npm run example:expense`，体验[独立 Java 业务系统](jagent-examples/src/main/java/dev/jagent/examples/ExpenseWorkspace.java)提供的 Agent 与费用复核面板。

**后端 JAR**　安装 Java 21 后，运行 `java -jar jagent-server.jar demo --worker lead --trace`。启动本地 API 用 `java -jar jagent-server.jar serve --demo`。

**源码**　将 JDK 21 设为 JAVA_HOME，用 IDE 打开根 pom.xml，或在项目目录执行下列命令。第一次构建需要下载 Maven 和依赖。桌面工作台额外需要 Node.js 24 和 npm，首次运行会下载 Electron。

```powershell
# Windows PowerShell
.\mvnw.cmd clean verify
.\jagent.cmd demo --worker lead --trace
.\jagent.cmd desktop
```

```bash
# Linux / macOS
chmod +x mvnw jagent
./mvnw clean verify
./jagent demo --worker lead --trace
./jagent desktop
```

启动脚本首次执行时可自动构建缺失的后端 JAR。源码有修改时请重新构建。只需要后端可以执行 `./mvnw -pl jagent-server -am verify`。

离线演示使用确定性规则。需要完全基于 Java 的轻量客户端时，完整构建后也可通过 `java -jar jagent-desktop/target/jagent-desktop-0.11.0-all.jar` 启动 [Swing 版](docs/images/studio.png)。

## 在已有 Vue 3 应用中使用

[`@jagent/vue`](sdk/vue/README.md) 提供工作台、会话、业务面板、团队协作、执行列表和审批详情。按需嵌入其中任一组件，或使用工作台组合多个页面。适用于 Vue 3.5+ 的 3.x 应用。

在项目根目录用 JDK 21 完成 `./mvnw package` 后，在 `sdk/vue` 目录运行 `npm ci` 和 `npm run demo`。跟随终端中的本机地址打开差旅系统。切换单据、填写说明、拒绝或允许写入，观察宿主同步更新。转到协作页可核对任务依赖与复核。示例采用合成记录和 Java 业务规则，无需模型凭据。

![Vue 3 业务系统中的报销复核页](docs/images/vue-expense.png)

运行 `npm pack` 生成本地包。在业务应用中执行 `npm install ./jagent-vue-0.11.0.tgz` 后调用组件。示例中 `/api/jagent` 由业务网关转发到 Java 服务 `/v1`，网关负责登录与数据权限。

```vue
<script setup lang="ts">
import { JAgentPanel } from '@jagent/vue'
import '@jagent/vue/style.css'
</script>

<template>
  <JAgentPanel panel-id="travel" record-id="BX-1042" :readonly-fields="['claimId']" />
</template>
```

[接入与插槽说明](sdk/vue/README.md) · [完整 Vue 示例](sdk/vue/example/App.vue) · [Java 宿主](jagent-examples/src/main/java/dev/jagent/examples/TravelDesk.java) · [实际走查结果](docs/ux-review.md)

## 连接模型

- 桌面工作台通过「偏好设置」载入可信 JSON，或从源码执行 `.\jagent.cmd desktop --config examples/business.json`。先修改示例的模型 ID 和接口，按需配置密钥环境变量。使用启动参数时，完成登录和模型验证后在「偏好设置」点「返回启动配置」。[business.json](examples/business.json) 适合业务面板，[team.json](examples/team.json) 适合代码审查。切换连接前请结束正在运行的任务。
- Swing 版可通过「模型设置」在本次进程中手动配置供应商，也可通过「加载配置」接入已有角色。
- CLI 使用环境变量传入凭据。下面命令假定已经配置 `JAGENT_API_KEY`，并且账户能够使用示例指定的模型。请按实际情况替换模型 ID。

```powershell
.\jagent.cmd list --config examples/team.json
.\jagent.cmd run --config examples/team.json --worker review --session trial --task "审查 Catalog.java 并列出回归测试"
.\jagent.cmd serve --config examples/team.json --port 7071
```

本地模型可从 [local.json](examples/local.json) 开始，按本机服务修改模型标识与完整的 Chat Completions URL。云端调用会按供应商计费，团队可能发出多次请求。授权工具前阅读[使用边界](SECURITY.md)。

## Java 接入

在根目录执行 `./mvnw install`，或按[项目 Maven 源说明](docs/spring.md)添加仓库地址。基础依赖为 `dev.jagent:jagent-core:0.11.0`。需要内置模型和协作模块时再加入同版本的 `jagent-models` 与 `jagent-team`。

```java
import dev.jagent.core.*;
import dev.jagent.models.ChatModel;
import dev.jagent.team.Team;

var model = ChatModel.openAI(System.getenv("JAGENT_MODEL"))
        .apiKey(System.getenv("JAGENT_API_KEY")).build();
var analyst = Agent.builder().name("api").model(model).instructions("检查接口契约").build();
var tester = Agent.builder().name("qa").model(model).instructions("设计边界用例").build();
var lead = Agent.builder().name("lead").model(model).instructions("汇总两组意见").build();

var review = Team.builder()
        .node("api", analyst)
        .node("qa", tester)
        .node("report", lead, "api", "qa")
        .build();
var result = review.run("审查这个方法 " + sourceCode);
System.out.println(result.requireText());
```

这里的 `sourceCode` 由调用方提供。可直接运行的离线示例见 [QuickStart.java](jagent-examples/src/main/java/dev/jagent/examples/QuickStart.java)。

使用 `start` 获取可取消的 RunHandle。单个 Agent 与团队共用生命周期接口。

```java
var sessions = new FileSessions(java.nio.file.Path.of("sessions"));
var settings = RunOptions.defaults().withSession(sessions, "review-1")
        .onEvent(event -> System.out.println(event.path() + " " + event.type()));
var handle = review.start("优先列出空值相关用例", settings);
handle.completion().thenAccept(answer -> System.out.println(answer.status()));
var outcome = handle.await();
```

把角色注册成委派工具后，主 Agent 可以决定何时调用它。

```java
var supervisor = Agent.builder().model(model)
        .tools(dev.jagent.team.Delegation.to("qa", "为代码设计测试", tester))
        .build();
```

## 模块

| 模块 | 功能 |
|---|---|
| jagent-core | Agent 循环、权限、事件、预算、会话、上下文压缩和插件 |
| jagent-business | AgentModule、业务目录、操作面板、字段校验与动作 |
| jagent-team | 依赖图、并行汇总、按需委派、动态指派、任务通信、复核与快照 |
| jagent-models | OpenAI 兼容、DeepSeek、Anthropic 文本和工具协议 |
| jagent-tools | 工作区、命令别名、注解工具和 SKILL.md |
| jagent-mcp | MCP stdio 工具客户端 |
| jagent-testing | 脚本模型、内存回放和运行断言 |
| jagent-spring-boot-starter | Spring Boot 自动配置与工具 Bean |
| jagent-server | CLI、JSON 配置、HTTP/SSE 和嵌入式 Backend |
| jagent-examples | 可执行代码和接入示例 |
| desktop | Electron、React、TypeScript 桌面工作台，支持声明式面板与可信 React 扩展 |
| jagent-desktop | 可选 Swing 客户端，直接使用同一 Backend |

## 贡献与分发

- [贡献指南](CONTRIBUTING.md) · [后端设计](docs/architecture.md) · [配置](docs/configuration.md) · [本地 API](docs/api.md) · [验收记录](docs/verification.md)
- Windows x64 下先构建 Java，再在 `desktop` 目录执行 `npm ci` 和 `npm run package:win`。脚本会打包 Electron 工作台与 Java 运行时，解压自检，并在根目录 `dist` 下输出 ZIP 和 SHA-256。原 `.\scripts\package-windows.ps1` 仍用于 Swing 与 CLI 分发。
- 目前是单 JVM、单用户的本地开发版本。模型适配器以文本和工具调用为主。预派发决策支持恢复。运行中断的任务需人工检查后再恢复。当前未提供跨主机调度或系统级沙箱。
- 项目采用 [MIT](LICENSE) 许可。第三方组件保留[各自的许可与声明](third-party/)。桌面包内附前端依赖及 Electron 的许可，Java 许可位于 `resources/runtime/legal`。
