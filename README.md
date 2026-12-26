# JAgent

**Java agents that hand off evidence, ask for a decision, and rerun just the work that changed.**

[![CI](https://github.com/yqc1/JAgent/actions/workflows/ci.yml/badge.svg)](https://github.com/yqc1/JAgent/actions/workflows/ci.yml)
[![Java 21](https://img.shields.io/badge/Java-21-3065CC.svg)](pom.xml)
[![License: MIT](https://img.shields.io/badge/License-MIT-1a8977.svg)](LICENSE)
[![Release](https://img.shields.io/github/v/release/yqc1/JAgent)](https://github.com/yqc1/JAgent/releases/latest)

**[Try the interactive replay ↗](https://yqc1.github.io/JAgent/?lang=en)** · [Download the Java playground](https://github.com/yqc1/JAgent/releases/latest/download/jagent-playground.jar) · [中文文档](README.zh-CN.md) · [Vue SDK](docs/vue.md) · [Desktop](desktop/README.md)

A trip request charges a hotel stay to one project. The event notice names another. Two workers check the documents in parallel. A third compares their evidence and asks you once. Send back just the expense check and JAgent keeps the itinerary result, reruns the affected branch, and asks for approval on the new delivery.

<a href="https://yqc1.github.io/JAgent/?lang=en">
  <picture>
    <source media="(prefers-reduced-motion: no-preference)" srcset="https://github.com/yqc1/JAgent/releases/download/v0.5.0/JAgent-tour.gif">
    <img src="docs/images/team-replay.png" width="960" alt="Interactive team review. Resolve conflicting project codes, recheck expenses and keep the original itinerary.">
  </picture>
</a>

[Watch the 14-second demo](https://github.com/yqc1/JAgent/releases/download/v0.5.0/JAgent-tour.webm) · [Static view](docs/images/team-replay.png) · [Inspect the rerun plan](docs/images/review-impact.png)

The browser tour replays eight runs recorded by [a Java program](jagent-examples/src/main/java/dev/jagent/examples/ReviewTour.java). The downloadable app runs the same workflow locally with Java workers and synthetic data. Neither needs a model account.

## Try it with one JAR

Download [jagent-playground.jar](https://github.com/yqc1/JAgent/releases/latest/download/jagent-playground.jar) and use Java 21 or newer.

```sh
java -jar jagent-playground.jar --proof
```

The proof executes three roles, reopens the expense check, and verifies the new delivery. Look for **5 role executions**. A full second run would have used 6. The [test](jagent-examples/src/test/java/dev/jagent/examples/EvidenceReviewTest.java) checks exactly which run IDs and file IDs are preserved.

```text
T-01 + T-02 -> T-03
Recomputed [T-02, T-03]
Retained   [T-01]
Role executions: 5 | model calls: 0 | business submissions: 0
```

Use `--proof --json` for a machine-readable check. It exits with an error if the workflow violates its invariants.

Omit `--proof` to start a loopback web app. Open the printed URL, select **BX-1043**, click the blue droplet and choose **组队复核** (team review). The business app and desktop currently use Chinese labels. The [browser replay](https://yqc1.github.io/JAgent/?lang=en) is available in English and Chinese.

## What runs where

| Need | Starting point |
| --- | --- |
| Embed a review team in a Java service | [Branch rework](docs/rework.md) · [Domain adapter](jagent-examples/src/main/java/dev/jagent/examples/EvidenceReview.java) · [Regression test](jagent-examples/src/test/java/dev/jagent/examples/EvidenceReviewTest.java) |
| Connect Spring Boot | [Starter setup](docs/spring.md) · [Integration test](jagent-spring-boot-starter/src/test/java/dev/jagent/spring/SpringTest.java) |
| Give a model tools and enforce limits | [Java guide](docs/en.md) · [Runtime](jagent-core/src/main/java/dev/jagent/core/Agent.java) · [Model configuration](docs/configuration.md) |
| Add a floating assistant to a Vue 3.5 app | [Quick start](docs/vue.md) · [Working component](sdk/vue/example/TravelAssistant.vue) · [Full contract](sdk/vue/README.md) |
| Turn a Java method into a tool and a form | [Annotated purchase request](jagent-server/src/main/java/dev/jagent/server/PurchaseRequests.java) · [Spring Boot](jagent-spring-boot-starter) |
| Work with local files, skills and MCP | [Windows desktop](https://github.com/yqc1/JAgent/releases/latest) · [Practice workspace](examples/daily) · [Access model](SECURITY.md) |

## Rework one branch

Use the same service API as the Vue panel. `impact` is read-only. It returns a vertex set and exact delivery versions to show the reviewer. The command below is for the moment **after** the user confirms.

```java
var plan = service.impact(boardId, "T-02");
var input = Json.object().put("task", plan.root())
        .put("feedback", "Verify the source document again.");
input.set("rerun", Json.parse(Json.write(plan.rerun())));
var command = new BoardService.Command(requestId, plan.expectedVersion(), "rework", input);
var updated = service.execute(boardId, command);
```

- **Versioned handoffs.** Task addresses include the assignment revision. Files and approval requests point to a specific delivery. Late replies cannot approve a replacement.
- **Constrained reruns.** The host opts in per task. Java walks declared dependencies, validates tools and skill versions, and checks the preview under the board lock. Rework refuses write, execution and external capabilities.
- **Explicit human boundaries.** Choosing a project answers the team's question. Accepting the report can fill an editable draft. Submitting that draft uses a separate server-side preview and approval.
- **Runtime choice.** Compose deterministic Java workers, model-backed agents or both. The runtime includes streaming, tool budgets, sessions, cancellation, MCP stdio and scoped skills. The [example](jagent-examples/src/main/java/dev/jagent/examples/EvidenceReview.java) intentionally uses deterministic workers so the behavior is testable offline.

See the [rework contract and limits](docs/rework.md) for stale versions, replay receipts, undeclared inputs and failure recovery.

## Bring a business operation

```java
@AgentAction(name = "Quote", risk = Tool.Risk.READ, approval = false)
public String quote(@Field(id = "quantity", value = "Quantity") int quantity,
                    @Field(id = "price", value = "Unit price") BigDecimal price) {
    return price.multiply(BigDecimal.valueOf(quantity)).toPlainString();
}
```

Register the service with `Catalog.builder().actions(service).build()`. Give individual agents only the tools they need. Use the same field definitions to render a panel or replace it with a Vue slot. [Runnable Java example](examples/Quote.java) · [Approval preview](docs/images/desktop-purchase-review.png).

## Add the assistant to Vue

```sh
npm install https://github.com/yqc1/JAgent/releases/download/v0.5.1/jagent-vue-0.5.1.tgz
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

## Build from source

```sh
git clone https://github.com/yqc1/JAgent.git
cd JAgent
./mvnw -B -ntp clean verify
./jagent demo --worker lead --json
```

On Windows, use `.\mvnw.cmd` and `.\jagent.cmd`. Use `./mvnw install` to install `dev.jagent` modules into your local Maven repository. Java artifacts are currently distributed through GitHub Releases and source builds. [Build the one-JAR demo](docs/playground.md) · [Verification](docs/verification.md).

<details>
<summary>Desktop workbench, in-app review and approvals</summary>

![Desktop team and dependencies](docs/images/desktop-workbench.png)

[Water assistant](docs/images/widget-water.png) · [Disagreement and evidence](docs/images/review-dispute.png) · [Preview a branch rerun](docs/images/review-impact.png) · [Permission editor](docs/images/vue-plan-permissions.png)

</details>

## Contributing

A useful first contribution is a small business case with two conflicting inputs and an executable acceptance test. Please use synthetic data. [Contributing](CONTRIBUTING.md) · [Community guidelines](CODE_OF_CONDUCT.md) · [Security and limitations](SECURITY.md) · [Report a reproducible issue](https://github.com/yqc1/JAgent/issues/new/choose).

JAgent is an independent project under the [MIT license](LICENSE). Third-party notices are [listed here](third-party).
