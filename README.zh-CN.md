# JAgent

**用 Java 21 构建能交接证据、请求人工判断、按依赖局部重做的智能体团队。**

**[免安装交互体验](https://yqc1.github.io/JAgent/?lang=zh)** · [Java 单文件试玩](https://github.com/yqc1/JAgent/releases/latest/download/jagent-playground.jar) · [全部下载](https://github.com/yqc1/JAgent/releases/latest) · [English](README.md) · [Vue 3 SDK](sdk/vue/README.md)

一张 1,260 元的成都报销单，出差申请写着青岚交付，培训通知写着云帆培训。两名 Agent 同时核对材料，财务汇总员把分歧交给你一次决定。验收时可以只退回费用复核，保留行程结论，最后把建议填回原表单。

[![小岚交互回放](docs/images/team-replay-zh.png)](https://yqc1.github.io/JAgent/?lang=zh)

[14 秒操作演示](https://github.com/yqc1/JAgent/releases/download/v0.5.0/JAgent-tour.webm) · [局部重做预览](docs/images/review-impact.png) · [Spring Boot 接入](docs/spring.md)

## 两种体验方式

**先体验**　上方链接是由 8 条真实 Java 执行记录生成的浏览器回放。无需模型或注册。选择项目后，点「退回一项」，查看受影响的分支与保留的交付。

**本机运行**　用 Java 21 启动 [jagent-playground.jar](https://github.com/yqc1/JAgent/releases/latest/download/jagent-playground.jar)。单文件已包含 Java 服务、Vue 页面和合成数据。打开终端打印的本机地址，选择成都 BX-1043，点击右下角水滴和「组队复核」。Java 规则执行这次演练，不调用云模型。

```sh
java -jar jagent-playground.jar
```

只看执行结果时加 `--proof`，持续集成可加 `--proof --json`。初次执行 3 项，退回费用核对后只增加 2 次执行，行程交付的文件编号保持不变。选择项目、采纳意见和送审是三个独立动作。

[Java 协作实例](jagent-examples/src/main/java/dev/jagent/examples/ReviewTour.java) · [局部重做契约](docs/rework.md) · [水滴协作设计](design/reviews/water-team-collaboration.md) · [验收与边界](docs/verification.md)

[Vue 集成](sdk/vue/README.md) · [业务接入](docs/business-workflows.md) · [协作 API](docs/collaboration.md) · [配置](docs/configuration.md) · [本地任务](docs/local-tasks.md) · [运行边界](SECURITY.md)

## 水滴悬浮助手

在现有 Vue 3.5 页面中导入 `JAgentWidget` 与 `@jagent/vue/style.css`，放入 `<JAgentWidget worker="finance" />`。也可在应用入口调用 `mountJAgentWidget({ worker: 'finance' })`。悬浮入口支持贴边拖动，宿主可替换形象、传入当前记录、拦截发送、添加快捷操作和业务面板。

默认显示透明水滴和蓝白对话窗。需要此前的机器人外观，可切换到 `skin="classic"`。差旅示例支持把选中的项目填入原单草稿并撤销，业务送审仍需单独确认。

[核对项目](docs/images/widget-answer.png) · [草稿回填](docs/images/widget-filled.png) · [接入说明](sdk/vue/README.md) · [业务组件示例](sdk/vue/example/TravelAssistant.vue) · [收起状态](docs/images/widget-closed.png) · [展开对话](docs/images/widget-open.png) · [自定义面板](docs/images/widget-slot.png)

## 功能概览

- **一个 Java 方法**　使用 `@AgentAction` 将方法同时注册为 Agent 工具和桌面、Vue 表单。[查看采购申请代码](jagent-server/src/main/java/dev/jagent/server/PurchaseRequests.java)和[实际审批页面](docs/images/desktop-purchase-review.png)。
- **当前单据**　切换记录时分别保留提问和草稿。审批前检查业务条件，展示服务端提供的变更和依据，提交前重验版本。
- **一句话组队**　先生成可编辑的分工，检查角色、提示词、工具、技能、预算和依赖。选择仅创建或立即执行。[按差旅单体验完整流程](docs/business-workflows.md)。

## 从示例上手

**Windows x64 便携包**　将 `JAgent-Desktop-*-windows-x64.zip` 完整解压到用户应用目录，例如 `%LOCALAPPDATA%\Programs`，打开 `JAgent\JAgent.exe`。包内已包含 Java 和 Electron。首次启动进入离线工作台，示例无需 API 密钥。详见[启动和打包](desktop/README.md)。

- 打开侧栏[模型与服务](desktop/README.md#在界面中配置模型)，添加 DeepSeek、OpenAI、Anthropic、兼容 API 或本机 GGUF，测试连接并按 Agent 绑定模型。可在会话与单次指派中另选模型。「偏好设置 → 后端连接」显示 Java 与本地推理状态。[查看桌面实测记录](docs/verification.md)。
- 用个人模型打开「会话 → 本地任务 → 载入练习示例」，从会议纪要生成行动清单，用 MCP 核对报销金额，或让三名 Agent 协作交接。参见[本地文件、技能、MCP 和改派示例](docs/local-tasks.md)。云模型可能收到所读资料并产生费用。
- 在离线工作区的「协作」中点 T-03，选择是否计入 24 件在途货品，在「业务面板」查看 14 天补货量与提交前检查。通过 Ctrl+N 选择「补货示例」并切换仓库商品，核对不同的采购单、库存和草稿。示例数据只在本地处理。
- 用 Ctrl+N 创建空白协作，点「指派 Agent」设置角色、工具、技能、提示词、依赖和复核人。确认后点击「接收并执行」。参见[任务间问答示例](docs/desktop.md#在本机复现任务间问答)。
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

离线演示使用确定性规则。需要完全基于 Java 的轻量客户端时，完整构建后也可通过 `java -jar jagent-desktop/target/jagent-desktop-0.5.1-all.jar` 启动 [Swing 版](docs/images/studio.png)。

## 在已有 Vue 3 应用中使用

[`@jagent/vue`](sdk/vue/README.md) 提供工作台、会话、业务面板、团队协作、执行列表和审批详情。按需嵌入其中任一组件，或使用工作台组合多个页面。适用于 Vue 3.5+ 的 3.x 应用。

在项目根目录用 JDK 21 完成 `./mvnw package` 后，在 `sdk/vue` 目录运行 `npm ci` 和 `npm run demo`。跟随终端中的本机地址打开差旅系统。切换单据、填写说明、拒绝或允许写入，观察宿主同步更新。转到协作页可核对任务依赖与复核。示例采用合成记录和 Java 业务规则，无需模型凭据。

![Vue 3 业务系统中的报销复核页](docs/images/vue-expense.png)

运行 `npm pack` 生成本地包。在业务应用中执行 `npm install ./jagent-vue-0.5.1.tgz` 后调用组件。示例中 `/api/jagent` 由业务网关转发到 Java 服务 `/v1`，网关负责登录与数据权限。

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

- 桌面工作台通过「偏好设置」载入可信 JSON，或从源码执行 `.\jagent.cmd desktop --config examples/business.json`。先修改示例的模型 ID 和接口，按需配置密钥环境变量。[business.json](examples/business.json) 适合业务面板，[team.json](examples/team.json) 适合代码审查。切换连接前请结束正在运行的任务。
- Swing 版可通过「模型设置」在本次进程中手动配置供应商，也可通过「加载配置」接入已有角色。
- CLI 使用环境变量传入凭据。下面命令假定已经配置 `JAGENT_API_KEY`，并且账户能够使用示例指定的模型。请按实际情况替换模型 ID。

```powershell
.\jagent.cmd list --config examples/team.json
.\jagent.cmd run --config examples/team.json --worker review --session trial --task "审查 Catalog.java 并列出回归测试"
.\jagent.cmd serve --config examples/team.json --port 7071
```

本地模型可从 [local.json](examples/local.json) 开始，按本机服务修改模型标识与完整的 Chat Completions URL。云端调用会按供应商计费，团队可能发出多次请求。授权工具前阅读[使用边界](SECURITY.md)。

## Java 接入

在根目录执行 `./mvnw install`，当前版本以本地 Maven 仓库分发。基础依赖为 `dev.jagent:jagent-core:0.5.1`。需要内置模型和协作模块时再加入同版本的 `jagent-models` 与 `jagent-team`。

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
- 目前是单 JVM、单用户的本地开发版本。模型适配器以文本和工具调用为主。未提供跨主机调度、崩溃后继续执行或系统级沙箱。
- 项目采用 [MIT](LICENSE) 许可。第三方组件保留[各自的许可与声明](third-party/)。桌面包内附前端依赖及 Electron 的许可，Java 许可位于 `resources/runtime/legal`。
