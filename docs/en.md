# JAgent Desktop

[Download Windows x64](https://github.com/yqc1/JAgent/releases/download/v0.11.0/JAgent-Desktop-0.11.0-windows-x64-portable.zip) · [View the walkthrough](https://yqc1.github.io/JAgent/?lang=en) · [GitHub identity](github.md#english)

Use Windows **Extract All** or PowerShell `Expand-Archive` to extract the whole ZIP into a user applications folder such as `%LOCALAPPDATA%\Programs`, then open `JAgent/JAgent.exe`. Java, Electron and GitHub CLI are included. The preview is unsigned. The interface is in Chinese.

### Sign in and connect your model

1. [Sign in](images/desktop-signin.png) with **通过 GitHub 网页登录**. Review the [GitHub CLI permissions](github.md#english). Choose **获取网页授权码**, then **复制并打开 GitHub**. Paste the code only on `github.com/login/device` and complete authorization. The desktop continues automatically. **使用 GitHub CLI 登录** reuses an existing CLI account.
2. [Pick a provider](images/desktop-provider.png), enter your own API key, then select or enter a model. Check the destination before entering a key for a compatible service. **验证并进入工作台** sends a short model request that may incur charges. Verification failure keeps the workspace locked.
3. On return, automatic verification checks the model catalog. If the key expired or the provider has no catalog, replace the key or verify manually. Change models under **模型与服务**. You can sign out via **偏好设置 → 退出登录**. This keeps GitHub CLI signed in.
4. [Personal chat](images/desktop-start.png) sends messages directly to the main agent (`assistant`). Use Ctrl+Enter to send. Pick a model from the composer without changing the recipient. The customer support team is an optional example. Custom Java workspaces can still expose their own agents and teams.
5. Open **我的员工** to create a named assistant, or type `帮我建个周报助理` and review the proposed brief and approve it. Local rules match names and keywords in personal chat. With **自动协作** on, check the participants and minimum call count before sending. **本次主 Agent 独立处理** skips them once. **接手编辑** stops further work and lets you edit. [How handoffs work](auto-team.md) · [Browser assistants](employees.md#english)
6. Use **任务分工** in a configured board to review each task's capabilities and dependencies. You may enable the customer example explicitly under **模型与服务 → Agent 绑定** and open **＋ → 手动分工**. **仅创建任务** saves a plan, while **创建并执行** dispatches ready tasks and may incur charges. Verify paused work before resuming it.
7. To try the exercises below, choose **偏好设置 → 返回离线示例**. To return to your models, use **返回启动配置** on a standard launch.

Keys are encrypted on this device and bound to the GitHub account and endpoint. Desktop 0.7 profiles carry over. For older, unbound profiles, enter your key again. The [browser replay](https://yqc1.github.io/JAgent/?case=stock&lang=en) remains available without a key.

Some Windows `tar.exe` versions skip Chinese filenames on systems using other language settings. If practice files are missing, re-extract the portable ZIP to a fresh folder with the Windows ZIP reader.

| Label | Action |
| --- | --- |
| 协作演练 → 供应商延期 | Start an offline exercise with a 70-unit restock proposal. |
| 模拟供应商延期 → 预览局部重做 | Change the delivery date and inspect the tasks that need another run. |
| 只重做 2 项 | Refresh the shipment check and the order. Keep the original inventory count. |
| 验收本次交付 | Accept the 94-unit proposal locally. This places no order. |
| 切换演练 → 差旅归属 | Compare two documents. Exit before answering and restart to resume the same decision. |
| 再次演练 | Start a new round after approval. Keep the previous files and messages. |
| 任务分工 | Describe a goal, preview roles and limits, and decide when to dispatch. |
| 偏好设置 | Change appearance, sign out or switch to the offline workspace. |

## Architecture

JAgent includes an independent Java 21 runtime for tool-using agents and teams. Compose workers into a dependency graph or give a supervisor explicit delegation tools. The same backend powers embedded Java applications, the command line, a loopback HTTP/SSE service and an Electron desktop workbench. A Java-only Swing client remains available.

## Business workflows

Annotate a Java method with `@AgentAction` and its inputs with `@Field`. The same declaration can expose a tool and a form in the desktop and Vue clients. The [purchase example](../jagent-server/src/main/java/dev/jagent/server/PurchaseRequests.java) demonstrates decimal arithmetic, approval previews and idempotent writes.

Pass a record reference to the [Vue workbench](../sdk/vue/README.md) to keep questions scoped to the selected item. A user can preview a small team, edit each task's instructions, tools, skills and limits, then create the tasks or start execution. Local planning uses host rules. Remote planning requires a configured model and an explicit selection. The server checks capabilities, dependencies and versions before accepting the batch. See the [walkthrough](business-workflows.md) and [verification report](verification.md).

## Run from source

Install a JDK 21 distribution. From the source tree run the following commands.

```sh
chmod +x mvnw jagent
./mvnw clean verify
./jagent demo --worker lead --trace
./jagent serve --demo
```

Use mvnw.cmd and jagent.cmd on Windows. The command-line demo checks Java patterns with deterministic rules. It needs no model key. The portable Windows x64 bundle includes Electron and a Java runtime. Extract the whole archive into a directory under your user profile and open JAgent.exe. This development build is unsigned.

For the desktop source build, install Node.js 24 and run `./jagent desktop` after the Maven build. After sign-in and model setup, switch to the offline example and choose a task or create a blank workspace. Assign a registered agent, select its tools and skills, configure its prompt and dependencies, then accept the task to start it. A task can request clarification, exchange messages and deliver an artifact for review.

Run `npm run example:expense` from the `desktop` directory after installing dependencies with `npm ci`. This starts [an independent Java business service](../jagent-examples/src/main/java/dev/jagent/examples/ExpenseWorkspace.java) with a temporary profile. After sign-in and provider verification, open **偏好设置 → 返回启动配置** for the finance agent and expense panel. The sample stores one synthetic expense in memory. See [desktop integration](desktop.md) and the [collaboration API](collaboration.md) for more details in Chinese.

Open **模型与服务** in the sidebar to configure a provider, endpoint, credentials, model ID, streaming and optional generation parameters. Use **读取列表** to discover models or enter an ID directly. **测试连接** sends one short request through Java and may incur usage charges. **Agent 绑定** sets individual defaults for the chat assistant and the three customer care roles. **保存并应用** loads your personal workspace. Session and task model selectors honor the Java host’s allowed models. The desktop settings panel shows the connected Java runtime, port and registered models. To run a local GGUF, point `JAGENT_LLAMA_SERVER` and `JAGENT_GGUF_MODEL` at absolute paths to a trusted llama-server binary and model. Optionally set `JAGENT_LOCAL_MODEL_ID`. Launch `JAgent.exe --local-model` to make that model available alongside your verified provider in a separate profile. Sign in and verify a keyed default first. Select the local model for a chat or assign it to a role. The client manages loopback inference with a temporary key and releases the model on exit. The Windows bundle excludes weights and llama-server.

Personal chats and their assigned assistants share **工作文件**, a dedicated folder. Use the folder control to select a trusted Git project or another directory. [Create a Git reporter](local-tasks.md#english) and review a proposed file from chat. The **载入练习示例** button prepares synthetic meeting notes, a travel expense table, two skills and a Java stdio MCP server. The practice setup starts read-only. In personal folders JAgent asks for approval before each file change, shell command or MCP call. Commands run under your OS account and can access the network and other directories. Only run trusted servers. A cloud provider may receive file contents returned by tools. Reopen the same configuration to see saved conversations, tasks and artifacts. See the [local work and handoff guide](local-tasks.md) and [verification report](verification.md) in Chinese.

For an existing model endpoint, configure JAGENT_MODEL and JAGENT_API_KEY, optionally JAGENT_PROVIDER and JAGENT_ENDPOINT. Use a complete Chat Completions URL for compatible services. Start with examples/local.json or examples/team.json. Configuration paths are relative to the JSON file.

```sh
./jagent run --config examples/local.json --task "Explain this test failure" --session review
```

Run ./mvnw install to install the dev.jagent artifacts into your local Maven repository. QuickStart.java in jagent-examples shows how to test a team offline. Choose the core module for custom workers and add integrations only when needed.

## Floating assistant

Use the Vue 0.4.0 `JAgentWidget` component or call `mountJAgentWidget({ worker: 'finance' })` at application startup. Import `@jagent/vue/style.css` and use your own authorized worker name. The [example](../sdk/vue/example/TravelAssistant.vue) adds a record-aware chat launcher and a custom expense panel. The default Water skin includes its transparent launcher. Set `skin="classic"` for the previous look. The widget initializes chat on first open, preserves drafts while minimized and supports host-defined actions, slots and an asynchronous send hook.

## Embed in a Vue 3 application

Use the native [Vue SDK](../sdk/vue/README.md) with Vue 3.5 or later in the 3.x series. The package exports a workbench, chat, business panel, collaboration board, activity list and run details. After building the Java project, run `npm ci` and `npm run demo` under `sdk/vue`. Open the loopback address printed by the launcher. The [example](../sdk/vue/example/App.vue) uses synthetic expense records and Java workers. No model credential is needed.

Run `npm pack` to produce the local installable archive. In a host application, install the archive and import `@jagent/vue/style.css` and the desired components. Your gateway maps the default `/api/jagent` prefix to Java's `/v1` API and must enforce resource ownership, access checks and user isolation. Keep provider credentials and the local bearer token server-side.

## Scope

Default permissions allow registered read-only tools. Enabling confirmChanges requires per-call approval for mutations, commands and external tools. The process is a single-user development tool. Use a separate workspace and trusted configuration. Sessions, local templates and board snapshots can contain plaintext code, prompts and tool results. Use trusted extensions and configurations. Cancellation cannot undo completed side effects. The optional HTTP server binds to IPv4 loopback and requires a bearer token. See the [architecture](architecture.md), [HTTP API](api.md) and [security notes](../SECURITY.md).

MIT license. Dependencies keep their original notices.
