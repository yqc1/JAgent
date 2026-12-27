# JAgent Desktop

**Talk to one main agent on your desktop.** It answers routine questions directly and can split a complex goal into parallel tasks, pass findings between them and bring one answer back to the same chat.

[![CI](https://github.com/yqc1/JAgent/actions/workflows/ci.yml/badge.svg)](https://github.com/yqc1/JAgent/actions/workflows/ci.yml)
[![Java 21](https://img.shields.io/badge/Java-21-3065CC.svg)](pom.xml)
[![License: MIT](https://img.shields.io/badge/License-MIT-1a8977.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/yqc1/JAgent)](https://github.com/yqc1/JAgent/releases/latest)

**[Download for Windows x64](https://github.com/yqc1/JAgent/releases/download/v0.9.0/JAgent-Desktop-0.9.0-windows-x64-portable.zip)** · [Watch the 30-second demo](https://yqc1.github.io/JAgent/?lang=en&watch=1) · [Desktop guide](docs/en.md) · [中文文档](README.zh-CN.md)

[![The main agent runs cost and risk analyses in parallel, then checks both before replying](docs/images/desktop-auto-team.png)](https://yqc1.github.io/JAgent/?lang=en)

Use Windows **Extract All** or PowerShell `Expand-Archive` to extract the entire ZIP to a user applications folder such as `%LOCALAPPDATA%\Programs`, then open `JAgent/JAgent.exe`. The portable build includes Java, Electron and GitHub CLI. The interface is currently in Chinese. The [website](https://yqc1.github.io/JAgent/?lang=en) has an English walkthrough. The Windows preview is unsigned. [Check the SHA-256 digest](https://github.com/yqc1/JAgent/releases/download/v0.9.0/JAgent-Desktop-0.9.0-windows-x64-portable.zip.sha256) or [browse all downloads](https://github.com/yqc1/JAgent/releases/tag/v0.9.0).

## Open your first workspace

1. [Sign in through your browser](docs/images/desktop-signin.png). Click **通过 GitHub 网页登录**, review the [CLI permissions](docs/github.md#english), then paste the one-time code on `github.com/login/device`. You can also reuse a signed-in GitHub CLI account.
2. [Choose a provider](docs/images/desktop-provider.png) and enter **your own API key**. Choose DeepSeek, OpenAI, Anthropic or a compatible endpoint. Enter a model ID or fetch the available models.
3. Click **验证并进入工作台** to verify the model and enter. This sends one short request that may incur charges. The key is encrypted locally for your GitHub profile. [Sign-in and storage](docs/github.md)
4. Send your first message to the **main agent** on the [chat home screen](docs/images/desktop-start.png). Use Ctrl+Enter to send. Switch models independently in the composer.
5. Leave **自动协作** on. Try “Compare monthly and annual plans for 30 seats. Check the costs and the risks of headcount changes, then make a recommendation.” Use the [progress card](docs/images/desktop-auto-result.png) to review each contribution.

The model decides when to split a request. A batch of 2–4 analyses uses the selected model and can incur additional charges. Switch to **独立处理** to turn off delegation. For a persistent board with custom tools, roles and approval steps, open **协作 → 一句话组队**. [How automatic collaboration works](docs/auto-team.md)

Want to explore before connecting a model? [Open the interactive browser replay](https://yqc1.github.io/JAgent/?case=stock&lang=en) without a login or key.

## Try the supplier delay exercise

After setup, open **偏好设置 → 返回离线示例**. The two exercises use synthetic records and run on the local Java service without additional model calls.

1. Choose **协作演练** in the sidebar, then **供应商延期** (supplier delay). Two agents check inventory and an inbound shipment. A third recommends ordering **70** units.
2. Click **模拟供应商延期**. The delivery slips beyond the planning window. Approval of the old recommendation stops.
3. Click **预览局部重做** to inspect the [affected tasks](docs/images/desktop-impact.png). Confirm **只重做 2 项**. The team keeps the original inventory check, refreshes the shipment and revises the proposal to **94**.
4. Compare the two versions and click **验收本次交付** to accept the review. No purchase is sent. Open **差旅归属** to try a conflicting-document decision you can answer after restarting the app.

[![Desktop comparison of the original 70-unit order and revised 94-unit proposal, with the first inventory delivery retained](docs/images/desktop-changes.png)](https://yqc1.github.io/JAgent/?lang=en#practice)

## Take control of the team

| In the workbench | What you can do |
| --- | --- |
| **自动协作** · Chat | Follow parallel work and dependencies as they run. Open the completed card later without repeating any model calls. |
| **一句话组队** · Plan | Preview the roles, their dependencies and handoffs. Adjust each agent’s [tools, skills, prompt and limits](docs/images/desktop-permissions.png) before dispatch. |
| **任务通信** · Coordinate | Ask a peer, broadcast, quote a reply or hand off a versioned file. Switch between scheduling, dependencies and messages. |
| **待我处理** · Decide | Compare [conflicting sources](docs/images/desktop-evidence.png), answer a question, review a delivery or approve a specific tool action. |
| **模型与服务** · Configure | Connect your own model, including DeepSeek or a local GGUF through llama-server. Choose a model per role. [Configuration guide](docs/en.md) |
| **本地任务** · Work with files | Choose a folder and add skills or trusted MCP servers. Turn meeting notes into actions or reconcile an expense table. [Local walkthrough](docs/local-tasks.md) |

Local tasks require a configured model. Remote providers can receive prompts and file contents returned by tools, and may charge for use. File writes are opt-in. Review the [security boundaries](SECURITY.md) before enabling tools or plugins. The desktop requires GitHub sign-in. Java and Vue integrations run independently. [How it works](docs/github.md)

### Why a partial rerun is different

The Java service follows declared dependencies and checks current deliveries, skill versions, permissions and source revisions before accepting a rerun. The user gets an impact preview. The server validates it again under the board lock. Affected tasks receive a new revision. Independent results keep their original file and run IDs.

A host must mark tasks repeatable. Only read and draft tools qualify. A pending decision at a saved pre-dispatch checkpoint can survive a restart. Interrupted workers and external writes need explicit recovery. [Design and limits](docs/rework.md) · [Test the stock scenario](jagent-examples/src/test/java/dev/jagent/examples/StockReviewTest.java) · [Verification](docs/verification.md)

## Integrate with a business system

Use the same Java runtime behind a custom operation panel, an existing web app, or a standalone service.

| Goal | Start here |
| --- | --- |
| Run a separate Spring Boot and Vue application | [Download the starter ZIP](https://github.com/yqc1/JAgent/releases/download/v0.9.0/JAgent-Spring-Vue-0.9.0.zip) · [Example and setup](examples/spring-vue) |
| Add a Java dependency | [Maven repository instructions](docs/spring.md) · [Download artifacts and sources](https://github.com/yqc1/JAgent/releases/download/v0.9.0/jagent-maven-0.9.0.zip) |
| Embed a floating Vue 3 assistant | [Quick start](docs/vue.md) · [Component API](sdk/vue/README.md) · [Travel review](https://yqc1.github.io/JAgent/?case=travel&lang=en) · [Supplier delay](https://yqc1.github.io/JAgent/?case=stock&lang=en) |
| Verify the workflow locally | [Single JAR](https://github.com/yqc1/JAgent/releases/download/v0.9.0/jagent-playground.jar) · [Commands and persistence](docs/playground.md) |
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
npm install https://github.com/yqc1/JAgent/releases/download/v0.9.0/jagent-vue-0.9.0.tgz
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
