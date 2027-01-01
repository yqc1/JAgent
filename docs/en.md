# JAgent Desktop

[Download Windows x64](https://github.com/yqc1/JAgent/releases/download/v0.12.0/JAgent-Desktop-0.12.0-windows-x64-portable.zip) · [View the walkthrough](https://yqc1.github.io/JAgent/?lang=en) · [GitHub identity](github.md#english)

Use Windows **Extract All** or PowerShell `Expand-Archive` to extract the whole ZIP into a user applications folder such as `%LOCALAPPDATA%\Programs`, then open `JAgent/JAgent.exe`. Java, Electron and GitHub CLI are included. The preview is unsigned. The interface is in Chinese.

### Sign in and connect your model

1. [Sign in](images/desktop-signin.png) with **通过 GitHub 网页登录**. Review the [GitHub CLI permissions](github.md#english). Choose **获取网页授权码**, then **复制并打开 GitHub**. Paste the code only on `github.com/login/device` and complete authorization. The desktop continues automatically. **使用 GitHub CLI 登录** reuses an existing CLI account.
2. On the [model setup screen](images/desktop-provider.png), **体验办公室** opens a local walkthrough without an API key. Close it to return to setup. Pick a provider, check the destination, enter your own API key, then select or enter a model. **验证并进入工作台** sends a short model request that may incur charges. Verification failure keeps the workspace locked.
3. On return, automatic verification checks the model catalog. If the key expired or the provider has no catalog, replace the key or verify manually. Change models under **模型与服务**. You can sign out via **偏好设置 → 退出登录**. This keeps GitHub CLI signed in.
4. Send your first message to the [main agent](images/desktop-start.png). Choose a trusted directory with the folder control. Use Ctrl+Enter to send. Ask for a Git report assistant and [review the proposed profile](images/desktop-hiring.png). You decide whether it joins **我的员工**. No timer is created.
5. Ask what changed this week. With **自动协作** enabled the main agent may answer, ask for missing context or call `delegate_tasks` for up to four available assistants. Start with `@name` to restrict candidates, or turn off collaboration for a solo response. The model makes this decision in the normal chat turn.
6. [Watch progress in chat](images/desktop-auto-live.png). Click an assistant to see the assignment, or use **分栏** for the [side panel](images/desktop-auto-side.png). **接手** requests cancellation and lets you edit the original request. **停止** leaves completed changes in place.

The links move toward active assistants and back to the main agent during synthesis. A waiting assistant has a still, dashed link. The current successful handoff opens in chat. Restored conversations keep the reports folded. Press Esc to close the side panel. **动效** pauses the animation while the work continues. Set **偏好设置 → 协作动效** to **跟随系统** to respect reduced motion again.

Keys are encrypted on this device and bound to the GitHub account and endpoint. Desktop 0.7 profiles carry over. For older, unbound profiles, enter your key again. The [browser replay](https://yqc1.github.io/JAgent/?case=stock&lang=en) remains available without a key.

## Chat permissions

Open the [access menu](images/desktop-session-access.png) beside **+**. The workspace determines which tools exist. Each chat can restrict them further.

| Mode | File changes in the selected directory | Commands |
| --- | --- | --- |
| 只读 · Read only | Blocked | Blocked |
| 请求批准 · Ask first (default) | Ask | Ask |
| 工作区自动 · Workspace | Automatic | Ask |
| 完全访问 · Full access | Automatic | Automatic |

Increasing access requires native confirmation. A change applies on the next send, only to this chat’s main agent and assigned assistants. To interrupt the current run use **停止**. New chats and forks start with approval requests. Reconnecting, switching workspace or restarting clears the grant.

**Commands run as your OS user and may reach other folders or the network.** Creation of an employee and MCP calls still need separate approval and are blocked in read-only mode. The main agent can [suggest a local web handoff](images/desktop-web-handoff.png) in eligible chats. Sign in yourself and review the fields before filling. JAgent leaves submission to you. Some sites autosave.

Assigned assistants have access to the allowed file, Git, terminal and skill tools. They cannot recruit, delegate again or invoke MCP directly. A rejected action ends that assignment, skips dependent work and leaves independent reports available. See [local tools](local-tasks.md#english), [employees](employees.md#english) and [how delegation works](auto-team.md).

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

For the desktop source build, install Node.js 24 and run `./jagent desktop` after the Maven build. Sign in and connect a model. A configured Java host can also provide a board with explicit task assignments, tools, skills, prompts, dependencies, clarification requests and deliverables.

Run `npm run example:expense` from the `desktop` directory after installing dependencies with `npm ci`. This starts [an independent Java business service](../jagent-examples/src/main/java/dev/jagent/examples/ExpenseWorkspace.java) with a temporary profile. After sign-in and provider verification, open **偏好设置 → 返回启动配置** for the finance agent and expense panel. The sample stores one synthetic expense in memory. See [desktop integration](desktop.md) and the [collaboration API](collaboration.md) for more details in Chinese.

Open **模型与服务** in the sidebar to configure a provider, endpoint, credentials, model ID, streaming and optional generation parameters. Use **读取列表** to discover models or enter an ID directly. **测试连接** sends one short request through Java and may incur usage charges. **Agent 绑定** sets the default for the main agent. **保存并应用** loads your personal workspace. Session and task model selectors honor the Java host’s allowed models. The desktop settings panel shows the connected Java runtime, port and registered models. To run a local GGUF, point `JAGENT_LLAMA_SERVER` and `JAGENT_GGUF_MODEL` at absolute paths to a trusted llama-server binary and model. Optionally set `JAGENT_LOCAL_MODEL_ID`. Launch `JAgent.exe --local-model` to make that model available alongside your verified provider in a separate profile. Sign in and verify a keyed default first. Select the local model for a chat or assign it to a role. The client manages loopback inference with a temporary key and releases the model on exit. The Windows bundle excludes weights and llama-server.

Personal chats start in **工作文件**. Choose a trusted directory and manage skills, shell access and MCP servers in **本地任务**. Only run trusted programs. The current provider can receive file contents returned by tools. Conversations and task artifacts are scoped to the selected workspace. See [verification](verification.md).

For an existing model endpoint, configure JAGENT_MODEL and JAGENT_API_KEY, optionally JAGENT_PROVIDER and JAGENT_ENDPOINT. Use a complete Chat Completions URL for compatible services. Start with examples/local.json or examples/team.json. Configuration paths are relative to the JSON file.

```sh
./jagent run --config examples/local.json --task "Explain this test failure" --session review
```

Run ./mvnw install to install the dev.jagent artifacts into your local Maven repository. QuickStart.java in jagent-examples shows how to test a team offline. Choose the core module for custom workers and add integrations only when needed.

## Floating assistant

Use the Vue 3 `JAgentWidget` component or call `mountJAgentWidget({ worker: 'finance' })` at application startup. Import `@jagent/vue/style.css` and use your own authorized worker name. The [example](../sdk/vue/example/TravelAssistant.vue) adds a record-aware chat launcher and a custom expense panel. The default Water skin includes its transparent launcher. Set `skin="classic"` for the previous look. The widget initializes chat on first open, preserves drafts while minimized and supports host-defined actions, slots and an asynchronous send hook.

## Embed in a Vue 3 application

Use the native [Vue SDK](../sdk/vue/README.md) with Vue 3.5 or later in the 3.x series. The package exports a workbench, chat, business panel, collaboration board, activity list and run details. After building the Java project, run `npm ci` and `npm run demo` under `sdk/vue`. Open the loopback address printed by the launcher. The [example](../sdk/vue/example/App.vue) uses synthetic expense records and Java workers. No model credential is needed.

Run `npm pack` to produce the local installable archive. In a host application, install the archive and import `@jagent/vue/style.css` and the desired components. Your gateway maps the default `/api/jagent` prefix to Java's `/v1` API and must enforce resource ownership, access checks and user isolation. Keep provider credentials and the local bearer token server-side.

## Scope

Java hosts define which tools are available. Enabling confirmChanges requires per-call approval for mutations, commands and external tools. The process is a single-user development tool. Use a separate workspace and trusted configuration. Sessions, local templates and board snapshots can contain plaintext code, prompts and tool results. Use trusted extensions and configurations. Cancellation cannot undo completed side effects. The optional HTTP server binds to IPv4 loopback and requires a bearer token. See the [architecture](architecture.md), [HTTP API](api.md) and [security notes](../SECURITY.md).

MIT license. Dependencies keep their original notices.
