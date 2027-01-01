# JAgent Desktop

**告诉主 Agent 你要的结果，随时看进度、接手或停止。** 把经常重复的工作交给自己创建的数字员工。一个人能做的工作直接交付，需要协作时并行处理，复核人员等上游结果到齐再开始。

**[下载 Windows x64 桌面端](https://github.com/yqc1/JAgent/releases/download/v0.12.0/JAgent-Desktop-0.12.0-windows-x64-portable.zip)** · [桌面手册](docs/desktop.md) · [Java 和 Vue 接入](#给集成人员) · [English](README.md)

[![成本和风险分析并行处理，复核员等待两份结果](docs/images/desktop-auto-live.png)](docs/images/desktop-auto-result.png)

[观看协作过程](https://yqc1.github.io/JAgent/?lang=zh&watch=motion) · [查看分栏](docs/images/desktop-auto-side.png) · [查看权限菜单](docs/images/desktop-session-access.png) · [创建员工](docs/employees.md)

截图来自真实桌面窗口，短片使用同一套协作组件和固定测试数据。三位员工由测试人员创建，新账号只有主 Agent。

用 Windows「全部解压」或 PowerShell `Expand-Archive` 将完整 ZIP 解压到用户应用目录（如 `%LOCALAPPDATA%\Programs`），打开 `JAgent\JAgent.exe`。内置 Java、Electron 和 GitHub CLI，无需安装开发环境。当前 Windows 预览包未签名，请核对 [SHA-256](https://github.com/yqc1/JAgent/releases/download/v0.12.0/JAgent-Desktop-0.12.0-windows-x64-portable.zip.sha256)。

## 首次进入工作台

1. 点「[通过 GitHub 网页登录](docs/images/desktop-signin.png)」，核对[授权范围](docs/github.md)，获取验证码并在 `github.com/login/device` 完成授权。也可直接用本机已登录的 GitHub CLI 账号。
2. 在[连接模型](docs/images/desktop-provider.png)页，点「体验办公室」可先用本地示例试一次分工和复核。要处理自己的任务，请选择 DeepSeek、OpenAI、Anthropic 或兼容服务，填写**你自己的 API Key**，再输入模型 ID 或点「读取模型列表」。
3. 点「验证并进入工作台」。首次验证会发送一次简短请求，可能产生少量费用。密钥按 GitHub 账号加密保存在本机。[登录与数据说明](docs/github.md)
4. 在[会话首页](docs/images/desktop-start.png)直接给**主 Agent** 发消息。用 `Ctrl + Enter` 发送，输入区下方可以切换已配置的模型。
5. 输入「帮我建个周报助理，负责整理进展、风险和下周计划」。核对名称、职责和工作要求后点「确认创建员工」。也可以直接在「我的员工」中创建。

## 让员工读一下今天的提交

1. 告诉主 Agent「帮我创建一位 Git 日报员工，按主题整理改动，每一项附上提交编号」。检查[员工档案](docs/images/desktop-hiring.png)后再确认。创建员工不会开启定时任务。
2. 在输入框右下角选择可信的本地仓库。只需要查看记录时，可以关闭写入和终端。
3. 说「今天这个项目都改了什么？帮我整理一份给同事看。」主 Agent 结合上下文、已启用员工的职责和可用工具选择分工。问「Git 日报是什么意思」时可以直接解释。不需要设置关键词。

## 在会话里掌握进度

| 想做的事 | 怎么操作 |
| --- | --- |
| 把工作交给合适的人 | 开启「自动协作」。主 Agent 可以直接处理、追问或指派 1 到 4 位员工。用 `@员工名` 限定人选，关闭协作即可独立处理。 |
| 一边看材料一边跟进 | 在协作卡里查看分工和交付，也可以展开「分栏」。Java 校验人员和依赖，被拒绝的操作不会算成交付，依赖它的任务会跳过。 |
| 中途改主意 | 「接手」保留原问题供编辑并切换为本轮独立处理。「停止」取消后续工作。已发生的改动和模型费用不会自动撤销。 |
| 处理业务网页 | [从业务系统创建网页员工](docs/employees.md#接入自己的系统)。本人登录，选取允许读取或填入的字段。网页转填先核对预览，注意网站可能自动保存。 |
| 控制本地操作 | 输入框左下角可选「只读」「请求批准」「工作区自动」「完全访问」。默认逐次确认写文件和终端命令。查看[四档权限边界](docs/local-tasks.md#当前目录的权限)。 |

完全访问需二次确认，终端命令会以你的系统账户执行，可能修改其他目录或访问网络。授权只覆盖此次会话的主 Agent 和受派员工。新会话、分支或重启恢复「请求批准」。创建员工、MCP 和网页操作保留各自的确认步骤。读取的文件和工具结果可能发送给所选模型。详见[使用边界](SECURITY.md)。

## 在办公室查看协作

个人会话里，主 Agent 派工后，点[自动协作卡](docs/desktop.md#自动协作)上的「办公室」。点工位能看到这位员工在等谁，也能沿着名字查看上游的交付。点「分工图」返回。两种视图共用本轮任务。

需要固定分工和验收时，打开已有任务的「协作看板」（业务工作区为「协作」），切到「办公室」。打开「交接回放」可核对接收人和当时交付的文件版本。任务详情的「记忆」页可以保存下次执行要参考的备注，也能查看上次实际带入了哪些依据。详见[办公室与任务记忆](docs/desktop.md#办公室与任务记忆)。

## 让回答能回到原文

源码预览版的「知识库」可以收录文件、网页选段、结构化记录和指定分支的代码。先在本机检索，再选择发给模型的片段。更新前能看到受影响的 Wiki、草稿和员工授权。规则调整时，用同一批记录核对新旧判断。

[从真实 PR 核对一条版本说明](docs/knowledge.md) · [在业务系统里嵌入核对面板](sdk/vue/README.md#嵌入知识核对面板)

## 给集成人员

| 目标 | 入口 |
| --- | --- |
| 接入独立 Spring Boot 和 Vue 3 应用 | [下载示例工程](https://github.com/yqc1/JAgent/releases/download/v0.12.0/JAgent-Spring-Vue-0.12.0.zip) · [源码与启动步骤](examples/spring-vue/) |
| 添加 Java 依赖 | [项目 Maven 源](docs/spring.md) · [依赖与源码压缩包](https://github.com/yqc1/JAgent/releases/download/v0.12.0/jagent-maven-0.12.0.zip) |
| 在业务页面放入悬浮助手 | [Vue SDK](sdk/vue/README.md) · [差旅回放](https://yqc1.github.io/JAgent/?case=travel&lang=zh) · [补货回放](https://yqc1.github.io/JAgent/?case=stock&lang=zh) |
| 用单个 JAR 验证真实后端 | [下载 Java 试玩包](https://github.com/yqc1/JAgent/releases/download/v0.12.0/jagent-playground.jar) · [运行与保存进度](docs/playground.md) |
| 声明业务操作和复核流程 | [业务面板](docs/business-workflows.md) · [补货示例](jagent-server/src/main/java/dev/jagent/server/samples/StockReview.java) |

<details>
<summary>水滴悬浮助手与集成设计</summary>

## 水滴悬浮助手

在现有 Vue 3.5 页面中导入 `JAgentWidget` 与 `@jagent/vue/style.css`，放入 `<JAgentWidget worker="finance" />`。也可在应用入口调用 `mountJAgentWidget({ worker: 'finance' })`。悬浮入口支持贴边拖动，宿主可替换形象、传入当前记录、拦截发送、添加快捷操作和业务面板。

默认显示透明水滴和蓝白对话窗。需要此前的机器人外观，可切换到 `skin="classic"`。差旅示例支持把选中的项目填入原单草稿并撤销，业务送审仍需单独确认。

[核对项目](docs/images/widget-answer.png) · [草稿回填](docs/images/widget-filled.png) · [接入说明](sdk/vue/README.md) · [业务组件示例](sdk/vue/example/TravelAssistant.vue) · [收起状态](docs/images/widget-closed.png) · [展开对话](docs/images/widget-open.png) · [自定义面板](docs/images/widget-slot.png)

</details>

## 从示例上手

**Windows x64 便携包**　将 `JAgent-Desktop-*-windows-x64-portable.zip` 完整解压到用户应用目录，例如 `%LOCALAPPDATA%\Programs`，打开 `JAgent\JAgent.exe`。包内已包含 Java 和 Electron。首次启动需登录 GitHub 并验证个人 API Key。进入会话后选择自己的工作目录。详见[启动和打包](desktop/README.md)。

- 打开侧栏[模型与服务](desktop/README.md#在界面中配置模型)，添加 DeepSeek、OpenAI、Anthropic、兼容 API 或本机 GGUF，测试连接并按 Agent 绑定模型。可在会话与单次指派中另选模型。「偏好设置 → 后端连接」显示 Java 与本地推理状态。[查看桌面实测记录](docs/verification.md)。
- 在「本地任务」中选择自己的工作目录、技能和 MCP 服务。参见[本地文件与扩展](docs/local-tasks.md)。
- 在离线工作区的「协作」中点 T-03，选择是否计入 24 件在途货品，在「业务面板」查看 14 天补货量与提交前检查。通过 Ctrl+N 选择「补货示例」并切换仓库商品，核对不同的采购单、库存和草稿。示例数据只在本地处理。
- 需要长期跟踪任务时，点侧栏工作空间右侧的「＋」创建空白协作，再点「指派 Agent」设置角色、工具、技能、提示词、依赖和复核人。确认后点击「接收并执行」。参见[任务间问答示例](docs/desktop.md#任务间问答)。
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

离线演示使用确定性规则。需要完全基于 Java 的轻量客户端时，完整构建后也可通过 `java -jar jagent-desktop/target/jagent-desktop-0.12.0-all.jar` 启动 [Swing 版](docs/images/studio.png)。

## 在已有 Vue 3 应用中使用

[`@jagent/vue`](sdk/vue/README.md) 提供工作台、会话、业务面板、团队协作、执行列表和审批详情。按需嵌入其中任一组件，或使用工作台组合多个页面。适用于 Vue 3.5+ 的 3.x 应用。

在项目根目录用 JDK 21 完成 `./mvnw package` 后，在 `sdk/vue` 目录运行 `npm ci` 和 `npm run demo`。跟随终端中的本机地址打开差旅系统。切换单据、填写说明、拒绝或允许写入，观察宿主同步更新。转到协作页可核对任务依赖与复核。示例采用合成记录和 Java 业务规则，无需模型凭据。

![Vue 3 业务系统中的报销复核页](docs/images/vue-expense.png)

运行 `npm pack` 生成本地包。在业务应用中执行 `npm install ./jagent-vue-0.12.0.tgz` 后调用组件。示例中 `/api/jagent` 由业务网关转发到 Java 服务 `/v1`，网关负责登录与数据权限。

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

在根目录执行 `./mvnw install`，或按[项目 Maven 源说明](docs/spring.md)添加仓库地址。基础依赖为 `dev.jagent:jagent-core:0.12.0`。需要内置模型和协作模块时再加入同版本的 `jagent-models` 与 `jagent-team`。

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

这里的 `sourceCode` 由调用方提供。Java 集成代码见 [QuickStart.java](jagent-examples/src/main/java/dev/jagent/examples/QuickStart.java)。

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
