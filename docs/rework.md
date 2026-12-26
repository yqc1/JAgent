# Rework a dependency branch

[中文说明](#局部重做) · [Java walkthrough](../jagent-examples/src/main/java/dev/jagent/examples/ReviewTour.java) · [Tests](../jagent-examples/src/test/java/dev/jagent/examples/EvidenceReviewTest.java)

A travel request assigns a workshop to P-204 and a training notice mentions P-317. Both documents are valid. Only their owner can decide which budget pays. In the example, two Java workers return structured evidence and a third validates both, asks for a decision, and waits for human review. No remote model is needed.

```text
  T-01  Read trip request ──┐
                            ├── T-03  Compare → ask owner → await review
  T-02  Read event notice ──┘
```

When the event notice needs another look, keep T-01. Rerun T-02 and T-03. If the reviewer only needs a new summary, rerun T-03 alone. The simulator's source documents are immutable. A production system must check its own document versions before reusing a decision.

## The contract

1. A trusted [BoardLibrary](../jagent-team/src/main/java/dev/jagent/team/board/BoardLibrary.java) implements `allowsRework`. Default is false. The hook is read-only and runs both at preview and at commit. It should verify domain-specific preconditions, business versions, current permissions and safe repeatability.
2. Get `GET /v1/boards/{boardId}/tasks/{taskId}/impact`. The server walks downstream dependencies and returns `expectedVersion`, `root`, `rerun` and `retained`. Entries identify the task, its current file, the artifact version and the title. Detached or managed jobs, missing or superseded outputs, stale skills, nonrepeatable operations and unfinished affected branches block this action.
3. Display the plan. On explicit confirmation, POST a command with the unchanged `rerun` array to `/v1/boards/{boardId}/commands`. Pick one command ID for the intent, keeping it stable when reconciling an uncertain response.

```ts
const plan = await client.call('impact', { id: boardId, task: 'T-02' })
// Present plan.rerun and plan.retained. Only call this after review.
const requestId = crypto.randomUUID()
async function confirmRework(feedback: string) {
  return client.call('command', {
    id: plan.boardId,
    commandId: requestId,
    expectedVersion: plan.expectedVersion,
    type: 'rework',
    input: { task: plan.root, rerun: plan.rerun, feedback }
  })
}
```

4. [BoardRoom](../jagent-team/src/main/java/dev/jagent/team/board/BoardRoom.java) serializes commands per workspace. It checks the version and recent command receipt, then applies changes to a detached candidate. [ReworkPlan](../jagent-team/src/main/java/dev/jagent/team/board/ReworkPlan.java) recomputes the affected set. Every selected task must be opted in by the host. Only READ and DRAFT tools qualify. After the full candidate is saved, scheduling proceeds in dependency order. Each branch keeps its role and explicit grants, receives a new address and publishes a new file on success. Ordinary review gates still apply.
5. Subscribe to `/v1/boards/{boardId}/events` and read the new snapshot. A 409 requires reconciliation. Verify `task.output` before approving. Old artifacts remain in history, but old file references cannot approve the new delivery.

## Scope of the guarantee

- The graph is only as complete as the declared dependencies. Files from undeclared sources, changes in external APIs and implicit communication must be handled by your adapter. The impact list is a reachability set. Independent work can finish in either order.
- The atomic operation is the board state transition. External effects do not roll back. An opt-in worker that bypasses its tools can still perform arbitrary Java I/O. Never mark it repeatable without verifying this yourself.
- A board has one writer. Crash recovery pauses in-flight work. The receipt cache keeps the most recent 1,024 commands. Business commits still need host-level authorization, transactional revision checks and idempotency keys.
- Approval here concerns an artifact. A later business write has its own separate review. In the Vue example, acceptance fills a draft only when the current row and its expected value still match.

## 局部重做

在成都差旅示例中，两名成员并行核对出差申请和培训通知，财务汇总员读取两份结构化交付并向负责人询问归属。若选择退回费用复核，只重做费用和汇总两项。行程核对的运行编号与文件编号都不会改变。点击「查看交接记录」可以定位来源。

局部重做默认关闭。业务宿主在 `BoardLibrary.allowsRework` 中确认可重复性。服务端按声明的依赖关系预览影响范围，在工作区锁内校验版本、工具风险、当前交付和技能版本，一次性保存后才开始调度。旧审批不得用于新交付。样例凭证固定，已确认的项目在证据版本不变时可以复用。接入真实单据要单独检查原始数据、授权与幂等。
