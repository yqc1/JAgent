# JAgent Desktop

**One conversation for the work you do every day.** Create a Git reporter, a cost analyst or an order specialist. Tell the main agent what you need. It can answer directly or delegate to the people you have approved, show their progress and bring their work back into the conversation.

[![CI](https://github.com/yqc1/JAgent/actions/workflows/ci.yml/badge.svg)](https://github.com/yqc1/JAgent/actions/workflows/ci.yml)
[![Java 21](https://img.shields.io/badge/Java-21-3065CC.svg)](pom.xml)
[![License: MIT](https://img.shields.io/badge/License-MIT-1a8977.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/yqc1/JAgent)](https://github.com/yqc1/JAgent/releases/latest)

**[Download JAgent Desktop for Windows x64](https://github.com/yqc1/JAgent/releases/download/v0.12.0/JAgent-Desktop-0.12.0-windows-x64-portable.zip)** · [中文文档](README.zh-CN.md) · [Desktop guide](docs/en.md) · [Java and Vue integration](#integrate-with-a-business-system)

[![Two assistants compare costs and risks while the reviewer waits for their reports](docs/images/desktop-auto-live.png)](docs/images/desktop-auto-result.png)

[Watch a handoff](https://yqc1.github.io/JAgent/?lang=en&watch=motion) · [Open the side panel](docs/images/desktop-auto-side.png) · [Inspect session permissions](docs/images/desktop-session-access.png) · [See how delegation works](docs/auto-team.md)

The screenshot shows a real desktop window with three user-created profiles. The clip shows the same collaboration component with scripted data. A new workspace starts with the main agent.

Extract the full ZIP and run `JAgent\JAgent.exe`. It includes Java, Electron and GitHub CLI. Windows preview builds are unsigned. Verify the [SHA-256 checksum](https://github.com/yqc1/JAgent/releases/download/v0.12.0/JAgent-Desktop-0.12.0-windows-x64-portable.zip.sha256) before opening. [All artifacts](https://github.com/yqc1/JAgent/releases/tag/v0.12.0)

## Open your first workspace

1. [Sign in through your browser](docs/images/desktop-signin.png). Click **通过 GitHub 网页登录**, review the [CLI permissions](docs/github.md#english), then paste the one-time code on `github.com/login/device`. You can also reuse a signed-in GitHub CLI account.
2. On the [model setup screen](docs/images/desktop-provider.png), try **体验办公室** to explore a local example before entering a key. For your own tasks, choose DeepSeek, OpenAI, Anthropic or a compatible endpoint, enter **your own API key**, then enter a model ID or fetch the available models.
3. Click **验证并进入工作台** to verify the model and enter. This sends one short request that may incur charges. The key is encrypted locally for your GitHub profile. [Sign-in and storage](docs/github.md)
4. Send your first message to the **main agent** on the [chat home screen](docs/images/desktop-start.png). Use Ctrl+Enter to send. Switch models independently in the composer.
5. Ask for an assistant in your own words or create one in **我的员工**. Review its name, duties and instructions before confirming. The desktop UI is currently in Chinese.

## Try it with a local Git project

1. Ask **“Create a Git reporter who groups changes by topic and cites each short commit ID.”** Review the [proposed profile](docs/images/desktop-hiring.png). The employee is saved only after confirmation. No timer starts.
2. Use the folder control to select a trusted local repository. Disable writes and the terminal if you only need a report.
3. Ask **“What changed in this project today? Give me something I can send to the team.”** The main agent can recognize the assignment without a trigger phrase. Ask **“What is a Git report?”** and it can simply explain. Use `@Name` to limit who can help, or switch off automatic collaboration to work with the main agent alone.

## Keep control in one conversation

| What you need | How it works |
| --- | --- |
| Divide a task | The model can call `delegate_tasks` once to assign one to four approved employees. Java validates each choice and dependency. Independent work can run in parallel. |
| See what happened | Open the inline card or a side panel to inspect work and handoffs. A rejected operation stops that branch. Dependent steps are skipped. |
| Change direction | **接手** stops future work and restores an editable request for the main agent. **停止** requests cancellation. Neither reverses earlier effects or provider charges. |
| Work with a business website | Select a site, sign in personally and choose the fields. A [web employee](docs/employees.md#english) can read a table, prepare a draft or transfer a row. Check the preview before filling. Websites can autosave or submit as soon as a field changes. |
| Set a boundary | Choose read-only, ask for approval, automatic workspace edits or full access. The default is **请求批准**. A session grant never expands the folder's available tools. [Permission matrix](docs/local-tasks.md#english) |

**Full access lets terminal commands run as your OS user.** They can affect files outside the folder and use the network. Full access requires confirmation, follows only this chat's main agent and assigned employees, and resets for a new chat, a fork or a restarted app. Employee creation, MCP and website actions keep their own checks.

The model receives your request and relevant context. Tool calls may send file excerpts, paths and other results to the selected provider. Keep secrets out of prompts and workspaces. [Security and storage](SECURITY.md) · [Verification](docs/verification.md)

## Follow a chat or board from the office

In personal chat, select **办公室** on the delegation card. Pick a workstation to see who the employee is waiting for and follow an upstream name to its report. Select **分工图** to return. Both views show the same turn, including when you reopen a conversation.

For ongoing assignments, open **协作看板** (**协作** in business workspaces) and select **办公室**. Use **交接回放** to open the exact artifact version a teammate received. The **记忆** tab lets the owner save a note for the next dispatch and inspect the sources used on the last one. See the [board API](docs/collaboration.md#任务记忆与交接记录).

## Check a claim against the original evidence

In the source preview, open **知识库** and select a repository, branch and folders. Search a local snapshot, click through to the exact lines, then send just the selected excerpts to your model. Review changes to linked Wiki pages and compare rules on the same records before publishing them. Employees need a separate, scoped summary grant.

The [knowledge guide and reproducible checks](docs/knowledge.md) follow [PR #2](https://github.com/yqc1/JAgent/pull/2) from a Java method to a release note. They cover source updates, revocation, a dated business rule and a Vue 3 review panel. Build the preview from this checkout.

## Integrate with a business system

Use the same Java runtime behind a custom operation panel, an existing web app, or a standalone service.

| Goal | Start here |
| --- | --- |
| Run a separate Spring Boot and Vue application | [Download the starter ZIP](https://github.com/yqc1/JAgent/releases/download/v0.12.0/JAgent-Spring-Vue-0.12.0.zip) · [Example and setup](examples/spring-vue) |
| Add a Java dependency | [Maven repository instructions](docs/spring.md) · [Download artifacts and sources](https://github.com/yqc1/JAgent/releases/download/v0.12.0/jagent-maven-0.12.0.zip) |
| Embed a floating Vue 3 assistant | [Quick start](docs/vue.md) · [Component API](sdk/vue/README.md) · [Travel review](https://yqc1.github.io/JAgent/?case=travel&lang=en) · [Supplier delay](https://yqc1.github.io/JAgent/?case=stock&lang=en) |
| Verify the workflow locally | [Single JAR](https://github.com/yqc1/JAgent/releases/download/v0.12.0/jagent-playground.jar) · [Commands and persistence](docs/playground.md) |
| Add your own review | [Java review builder](jagent-team/src/main/java/dev/jagent/team/review/ReviewFlow.java) · [Example adapter](jagent-server/src/main/java/dev/jagent/server/samples/StockReview.java) |

<details>
<summary>Small examples for Java and Vue</summary>

### Bring a business operation

```java
@AgentAction(name = "Quote", risk = Tool.Risk.READ, approval = false)
public String quote(@Field(id = "quantity", value = "Quantity") int quantity,
                    @Field(id = "price", value = "Unit price") BigDecimal price) {
    return price.multiply(BigDecimal.valueOf(quantity)).toPlainString();
}
```

Register the service with `Catalog.builder().actions(service).build()`. Give individual agents only the tools they need. Use the same field definitions to render a panel or replace it with a Vue slot. [Runnable Java example](examples/Quote.java) · [Approval preview](docs/images/desktop-purchase-review.png).

### Add the assistant to Vue

```sh
npm install https://github.com/yqc1/JAgent/releases/download/v0.12.0/jagent-vue-0.12.0.tgz
```

```vue
<script setup lang="ts">
import { JAgentWidget } from '@jagent/vue'
import '@jagent/vue/style.css'
</script>

<template>
  <JAgentWidget worker="finance" title="Travel desk" />
</template>
```

This expects your gateway at `/api/jagent` and an authorized worker named `finance`. The [integration guide](docs/vue.md) covers custom headers, context, the team component and lifecycle hooks. Provider keys and the local API bearer token stay server-side.

</details>

## Build from source

Use JDK 21 and Node.js 24. The desktop launcher downloads Electron on first use.

```sh
git clone https://github.com/yqc1/JAgent.git
cd JAgent
./mvnw -B -ntp clean verify
./jagent desktop
```

On Windows use `.\mvnw.cmd` and `.\jagent.cmd`. For headless use, run `./jagent demo --worker lead --json`. Java artifacts are available via the project Maven feed or a local `./mvnw install`. [Desktop source](desktop) · [Local protocol](docs/api.md) · [Tests](docs/verification.md)

## Contributing

Try a reproducible business scenario, an integration, or a desktop interaction improvement. Include synthetic data and a test. [Contributing](CONTRIBUTING.md) · [Community guidelines](CODE_OF_CONDUCT.md) · [Report an issue](https://github.com/yqc1/JAgent/issues/new/choose) · [MIT license](LICENSE)
