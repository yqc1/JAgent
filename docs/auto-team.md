# One chat, an approved roster

[Desktop walkthrough in Chinese](desktop.md#自动协作) · [Create an assistant](employees.md#english) · [Runnable Java tests](../jagent-team/src/test/java/dev/jagent/team/AutoTeamTest.java)

A personal workspace starts with the main agent. Users create assistants through **我的员工** or approve a proposal in chat. The desktop matches a name or a keyword locally. The model only plans work for the approved assistants selected for this turn.

| Approved assistants | Execution | Minimum model calls for completion |
| --- | --- | --- |
| None | The main agent handles the request directly | Usually 1, plus any normal tool turns |
| One | The assistant works from its brief and the current request. The main agent reviews it. | 2 |
| Two to four | The main agent proposes an ordered plan, workers run with the declared dependencies, and the main agent reviews their reports. | Number of people + 2 |

[![Two parallel workers, then a review of both reports](images/desktop-auto-live.png)](images/desktop-auto-result.png)

For the example above, the user created a cost analyst, a risk adviser and a reviewer. The fixture replies to two parallel requests. The reviewer waits for both results. The main agent then answers in the original conversation. An invalid plan starts no employees. A failed branch skips its dependents, and independent work can still finish. Cancellation stops further work and does not refund calls already sent.

## Desktop tools

Personal desktop chat exposes `create_employee` and `list_employees` to the main agent. A creation request displays a profile preview. The server validates the approved snapshot and checks its revision again at save time. If you prefer, open **我的员工 → 创建员工** and enter the same fields yourself. An employee starts work when you ask. Creation does not schedule a job.

The host checks that each assignment matches an active entry in the current account. It passes an allowlist drawn from the main agent’s available workspace tools to the workers. They can inspect the environment, search and read files and check local Git history. Each write or terminal command requires separate approval. The read-only option removes both. Hiring, roster access, arbitrary MCP tools and browser sessions are excluded from this grant. Planner and final reviewer steps have no tools. Tool calls can add model turns. [Folder and shell boundaries](local-tasks.md#english)

## Java

Add `dev.jagent:jagent-team:0.11.0` using the [project Maven feed](spring.md). Use stable, host-approved profile UUIDs. This example accepts your existing model-bound agent and session policy.

```java
import dev.jagent.core.Agent;
import dev.jagent.core.RunHandle;
import dev.jagent.core.RunOptions;
import dev.jagent.team.AutoTeam;
import java.util.List;

class CostReview {
    RunHandle start(Agent main, RunOptions options) {
        var cost = new AutoTeam.Employee("597b7b90-4883-4ad8-8a6a-798b3cdae0e7",
                "Cost analyst", "Calculate annual totals from the supplied prices.");
        var check = new AutoTeam.Employee("501bf74a-282d-41c8-8827-adcc98179c2f",
                "Reviewer", "Review the analyst's report and identify missing assumptions.");
        return new AutoTeam(main, List.of(cost, check)).start(
                "30 seats, $100 monthly or $960 yearly per seat. Calculate first, then review.", options);
    }
}
```

Use `handle.cancel()` to stop the run and `handle.await()` to obtain its result. Only successful turns commit to the configured session. The main agent can use the session history for synthesis. The planner receives this request and roster, with no prior messages. Each worker has a separate context containing its own brief, assignment and declared upstream reports. Host system instructions still apply. This two-argument constructor keeps workers tool-free. Library hosts can opt into a specific subset with `new AutoTeam(main, approvedEmployees, List.of("read_file"))` if the main agent has that tool. Authorize that list in your host. Never derive it from employee text or a client request.

## Configured server

Grant `"autoTeam": true` on an authorized agent in the [workspace configuration](configuration.md). The authenticated host can then submit a roster for one turn with `POST /v1/runs`.

```json
{
  "worker": "assistant",
  "session": "cost-1",
  "task": "Calculate the annual cost for 30 seats at $100 per month per seat.",
  "autoTeam": true,
  "employees": [
    {
      "id": "597b7b90-4883-4ad8-8a6a-798b3cdae0e7",
      "name": "Cost analyst",
      "brief": "Show the calculation. Use only the supplied rates."
    }
  ]
}
```

**Upgrading from 0.9**

Upgrade the server before sending `employees` from the SDK. A 0.9 server can ignore the new list and run its previous automatic team behavior. For a rolling upgrade, omit `autoTeam` until all servers support 0.10. The portable desktop includes the matching server.

Passing only `autoTeam: true` or calling `new AutoTeam(main)` now keeps the main agent working alone. Omit `employees` when there is no match. An explicit list must contain 1–4 distinct IDs and names. No employee tool grants, provider credentials, model overrides or record references are accepted inside this DTO. The host may choose an allowed model alias at the top level.

- The server validates the agent grant and the shape of this request. The caller owns profile authorization. Construct the final list server-side from allowed tenant records, check enabled state at dispatch, and never accept arbitrary browser-supplied identity claims. Editing a profile changes future dispatches. Stop an active run separately.
- The `delegate_tasks` policy check receives the selected IDs, names and minimum number of model calls before planning. Planning, workers and synthesis share run budgets. A submitted roster cannot add tools to a worker. [Plan validation](../jagent-team/src/main/java/dev/jagent/team/EmployeePlan.java) rejects invented employees, unknown keys, duplicates, self-dependencies and forward references.
- A selected model sees the assignment data. A model can be wrong about relevance or include excess context in an assignment. Keep confidential material out of requests and briefs unless the chosen provider is authorized for it. Human-readable progress uses `TEAM_PLANNED` and worker events. Completed reports use an audited call/result pair in the session. The model receives the host result as structured input without an invented provider call.
- The standard configured HTTP host keeps automatic workers text-only. Desktop personal profiles use the additional local grants described above. For per-task tools, skill grants, messages, owner review or durable handoffs use the [collaboration board](collaboration.md). For websites use [the desktop's separate business windows](employees.md#english). The JAgent client supports this request contract. The generic AG-UI adapter rejects unsupported delegation before making an HTTP request.
