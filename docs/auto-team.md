# One chat, an approved roster

[Desktop walkthrough in Chinese](desktop.md#自动协作) · [Create an assistant](employees.md#english) · [Runnable Java tests](../jagent-team/src/test/java/dev/jagent/team/AutoTeamTest.java)

A new personal profile contains just the main agent. Add assistants manually or accept a proposed profile in chat. The desktop sends your message to the main agent together with a temporary directory of enabled names and duties. Only the main agent decides whether to answer, ask a question or delegate. Explicit `@Name` mentions narrow who is eligible. Turning off collaboration keeps the task with the main agent.

| Desktop turn | Minimum model calls, excluding tool follow-ups |
| --- | --- |
| Direct answer | 1 |
| One assigned employee | 3, for delegation, the employee and the final answer |
| Two to four employees | Employee count + 2 |

[![Two parallel workers, followed by review](images/desktop-auto-live.png)](images/desktop-auto-side.png)

Each link follows the corresponding employee’s run events. A pending decision or dependency stops that link while independent work can continue. When every employee finishes, the links reverse during synthesis and settle on delivery. A refusal, failure or cancellation never produces a successful handoff animation. Opening a past report does not issue a model request.

## Desktop tools

The main agent proposes one `delegate_tasks` call with a list of assignments. Each `employee` is a one-based reference into this turn’s candidates. The `after` array contains earlier task positions. The scheduler rejects duplicate workers, unknown references, forward dependencies and repeat dispatches. It checks the roster before dispatch, then rechecks the individual profile before each employee model call and tool execution, including after approval. Independent tasks continue if another branch fails. A refusal ends that branch and skips dependent work.

An employee receives its brief, the assigned task, available workspace tools and declared upstream reports. Its context starts without the main conversation. Reports are untrusted data. The model can make a poor selection, so review the assignments or take over when needed. The controller does not fall back to local word matching. An incomplete request can be edited and retried.

An employee report sent to a dependent is limited to 4,000 UTF-16 code units, including the omission marker. Long prose keeps both ends so a final qualification can survive. A leading JSON delimiter, markup opener, quote or fenced code triggers prefix-only clipping. The lead’s combined tool result must also fit its encoded budget, so its excerpts may be shorter. A shortened row can include `originalChars` with the source length. Very small budgets may only permit an ellipsis. A missing length on an older or space-constrained record does not prove that the report was complete.

**Grant scope** applies to the main agent and the employees in this session. The selected folder determines which tools exist. Read-only removes mutating and external tools. The default asks before writing or running commands. Workspace mode allows direct edits. Full mode also allows direct commands with the privileges of the current OS user. Creation, external MCP calls and business website actions have separate controls. A new chat, a fork, reconnecting a workspace and restarting all reset the grant. [Permission details](local-tasks.md#english)

**Web employees** stay in a local directory. Only enabled names, duties and work types go to the model. The `request_web_task` tool produces an invitation to continue on this computer. The local recipe identifier stays out of model messages. Removing or reconfiguring the employee invalidates older invitations. The user opens the business site, signs in and checks the operation.

## Host-managed teams

The following API is for services that already know which people they have authorized. The explicit roster and task policy are supplied by that service. The desktop's private grant channel is separate.

## Java

Add `dev.jagent:jagent-team:0.12.0` using the [project Maven feed](spring.md). Use stable, host-approved profile UUIDs. This example accepts your existing model-bound agent and session policy.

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
