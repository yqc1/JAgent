# One chat, optional parallel analysis

[Desktop walkthrough in Chinese](desktop.md#自动协作) · [Desktop guide in English](en.md) · [Runnable tests](../jagent-team/src/test/java/dev/jagent/team/AutoTeamTest.java)

Open a personal chat and send your goal to the main agent. With **自动协作** enabled, the same model request can answer immediately, call an existing tool, or ask for a small set of analyses. Ordinary replies require no separate planning request. The model decides whether the work benefits from a split. It needs tool calling support. **独立处理** turns off automatic delegation for that workspace, including after a restart.

For example, ask for the annual cost of 30 software seats on two plans, the risk of fluctuating headcount, and a recommendation that takes both into account. One possible run looks like this.

| Step | Receives | Returns |
| --- | --- | --- |
| 1. Compare costs | Rates, seat count and billing periods | Annual totals |
| 2. Assess headcount changes | Seat limits, flexibility and known uncertainties | Risk assessment |
| 3. Cross-check | Reports 1 and 2 plus its own assignment | Break-even point and caveats |
| Main agent | The conversation and all available reports | One answer in the original chat |

[![Example automatic collaboration in a desktop conversation](images/desktop-auto-team.png)](images/desktop-auto-result.png)

The first two analyses can run at the same time. Step 3 waits for both. This example uses five model calls when the initial decision, each analysis and the synthesis each take one call. Additional tools or retries can increase that number. The selected provider can charge for every request. The desktop can cancel a run, including work waiting on prerequisites. Calls already sent may still be billed.

## Java

Add `dev.jagent:jagent-team:0.9.0` using the [project Maven feed](spring.md). Wrap an existing `dev.jagent.core.Agent` for the turns where you want the model to decide.

```java
import dev.jagent.core.Agent;
import dev.jagent.core.RunOptions;
import dev.jagent.core.RunResult;
import dev.jagent.team.AutoTeam;

class Chat {
    RunResult ask(Agent main, String goal, RunOptions options, boolean allowTeam) {
        return allowTeam
                ? new AutoTeam(main).run(goal, options)
                : main.run(goal, options);
    }
}
```

Use the same `RunOptions` session store and ID on subsequent turns. The original agent stays unchanged. A turn can launch at most one batch of 2–4 tasks. The scheduler checks dependencies and shares model limits, concurrency, timeout and cancellation across the entire run. Leave room for synthesis in the call budget. A failed analysis skips only downstream work. The main agent can report the gap alongside successful branches.

## Configured server

First grant the capability in the relevant entry of `agents` in a [trusted configuration](configuration.md). Here `local` refers to an existing model alias.

```json
{
  "assistant": {
    "model": "local",
    "autoTeam": true
  }
}
```

Then pass a boolean to `POST /v1/runs` through the authenticated backend or host gateway.

```json
{
  "worker": "assistant",
  "session": "subscription-review",
  "task": "Compare the cost of 30 seats at 100 per month versus 960 per year. Assess headcount risk and check the break-even point before recommending a plan.",
  "autoTeam": true
}
```

Omit the field or pass `false` to use the original role. An unapproved role, a static team or a record-scoped request cannot enable automatic delegation. The backend applies the existing model allowlist first. Keep `delegate_tasks` free as a tool name on enabled roles. Existing, explicitly configured delegates are independent of this setting.

## What crosses a boundary

- Every temporary analyst uses the selected model and the base role instructions. It receives its own assignment and only the requested prerequisite reports. It has no tools, direct session history or ability to spawn more agents.
- A main agent may include excerpts it gathered in an assignment. Check that the model endpoint may process that material. Existing approval checks still govern the main agent’s tool use.
- A `TEAM_PLANNED` event carries short task titles and dependency IDs. Track `WORKER_STARTED`, `WORKER_FINISHED`, `WORKER_FAILED` and `NODE_SKIPPED` by path. Treat titles, reports and tool results as untrusted conversation data. Keep them private to the requesting user.
- A successful session contains a matching `delegate_tasks` call and a `jagent.team.v1` tool result with bounded reports. Expanding a saved card is a local read. It does not replay the task.
- Use **协作 → 一句话组队** for durable task boards, per-person tool or skill grants, human checkpoints, messages and selective rework. Temporary analyses stay in chat and do not create board records.
