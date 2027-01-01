package dev.jagent.core;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.CancellationException;

import static dev.jagent.core.RunEvent.Type.*;

/** Per-worker view of shared lifecycle, budgets and event log. Children start with private history. */
public final class RunContext {
    private final RunHandle run;
    private final String path;
    private final int depth;
    private final List<Message> history;
    private List<Message> turn;
    private SessionStore.HistoryReduction reduction;
    private final Runnable assignmentGuard;

    /** A denied assignment cannot satisfy a dependency, even if the model would reply with text. */
    public static final class ToolDeniedException extends IllegalStateException {
        private ToolDeniedException() { super("Tool denied by policy or user"); }
    }

    RunContext(RunHandle run, String path, int depth, List<Message> history) {
        this(run, path, depth, history, null);
    }

    private RunContext(RunHandle run, String path, int depth, List<Message> history, Runnable assignmentGuard) {
        this.assignmentGuard = assignmentGuard;
        this.run = run;
        this.path = path;
        this.depth = depth;
        this.history = history;
    }

    /** Restrict one employee branch. Approval does not freeze the employee's membership. */
    public RunContext forAssignment(Runnable guard) {
        Objects.requireNonNull(guard);
        Runnable previous = assignmentGuard;
        return new RunContext(run, path, depth, history, previous == null ? guard : () -> {
            previous.run();
            guard.run();
        });
    }

    private void verifyAssignment() {
        if (assignmentGuard != null) assignmentGuard.run();
    }

    public String runId() { return run.id(); }
    public String path() { return path; }
    public Duration remaining() { return run.remaining(); }
    public List<Message> history() { return history; }
    public Limits limits() { return run.options.limits(); }
    /** Current consumption across this run. Reservations are still enforced by the run handle. */
    public RunResult.Usage usage() { return run.usage(); }
    public int remainingDepth() { return limits().depth() - depth; }

    public void check() {
        if (remaining().isZero()) run.stop(RunResult.Status.TIMED_OUT, "Run deadline exceeded");
        if (run.stopped() || Thread.currentThread().isInterrupted()) throw new CancellationException("Run stopped");
    }

    public String child(String name, Worker worker, String task) throws Exception {
        check();
        if (depth >= limits().depth()) run.limit("Delegation depth exceeded");
        return new RunContext(run, path + "/" + Names.check(name), depth + 1, List.of(), assignmentGuard).invoke(worker, task);
    }

    /** Public task labels and dependencies for progress views. No prompts, arguments or outputs. */
    public record PlannedTask(String id, String title, List<String> after) {
        public PlannedTask {
            Names.check(id);
            if (title == null || title.isBlank() || title.length() > 80) throw new IllegalArgumentException("Invalid task title");
            after = List.copyOf(after);
            after.forEach(Names::check);
        }
    }

    public void announceTeam(String name, List<PlannedTask> steps) {
        check();
        run.events.publish(path + "/" + Names.check(name), TEAM_PLANNED, Map.of("steps", List.copyOf(steps)));
    }

    public void skipped(String name, String reason) {
        run.events.publish(path + "/" + Names.check(name), NODE_SKIPPED, Map.of("reason", reason));
    }

    String invoke(Worker worker, String task) throws Exception {
        check();
        emit(WORKER_STARTED, Map.of("name", worker.name()));
        try {
            String text = Objects.requireNonNull(worker.execute(task, this), "Worker returned null");
            check();
            run.outputs.add(new RunResult.Output(path, text));
            emit(WORKER_FINISHED, Map.of("characters", text.length()));
            return text;
        } catch (Exception e) {
            emit(WORKER_FAILED, Map.of("error", RunHandle.errorMessage(e)));
            throw e;
        }
    }

    void emit(RunEvent.Type type, Map<String, Object> data) {
        run.events.publish(path, type, data);
    }

    Model.Reply complete(Model model, Model.Request request) throws Exception {
        check();
        run.models.acquire();
        try {
            check();
            verifyAssignment();
            run.reserve(true);
            emit(MODEL_STARTED, Map.of("messages", request.messages().size()));
            var streamed = new java.util.concurrent.atomic.AtomicBoolean();
            Model.Reply reply = model.complete(request, delta -> {
                check();
                if (!delta.isEmpty()) {
                    streamed.set(true);
                    emit(TEXT_DELTA, Map.of("text", delta));
                }
            });
            check();
            run.account(reply);
            if (!streamed.get() && !reply.message().text().isEmpty()) {
                emit(TEXT_DELTA, Map.of("text", reply.message().text()));
            }
            emit(MODEL_FINISHED, Map.of("inputTokens", reply.inputTokens(), "outputTokens", reply.outputTokens()));
            return reply;
        } finally {
            run.models.release();
        }
    }

    /** Invoke a declared business operation with the same controls as model-generated tool calls. */
    public String call(Tool tool, com.fasterxml.jackson.databind.JsonNode arguments) throws Exception {
        var call = new Message.Call(UUID.randomUUID().toString(), tool.spec().name(), Json.write(arguments));
        return invokeTool(call, tool, true);
    }

    static final String HOST_CALL = "jagent_host_";

    List<Message> callForTurn(Tool tool, com.fasterxml.jackson.databind.JsonNode arguments) throws Exception {
        var call = new Message.Call(HOST_CALL + UUID.randomUUID(), tool.spec().name(), Json.write(arguments));
        String result = invokeTool(call, tool, true);
        return List.of(new Message(Message.Role.ASSISTANT, "", List.of(call), null, null),
                Message.tool(call.id(), result));
    }

    String tool(Message.Call call, Tool tool) throws Exception {
        return invokeTool(call, tool, false);
    }

    private String invokeTool(Message.Call call, Tool tool, boolean strict) throws Exception {
        check();
        run.reserve(false);
        emit(TOOL_REQUESTED, Map.of("id", call.id(), "tool", call.name()));
        String value;
        String status = "ok";
        try {
            verifyAssignment();
            if (tool == null) throw new IllegalArgumentException("No such tool");
            var args = Json.parse(call.arguments());
            if (!args.isObject()) throw new IllegalArgumentException("Arguments must be an object");
            var spec = tool.spec();
            Arguments.validate(spec.schema(), args);
            var decision = Objects.requireNonNull(run.options.policy().decide(path, spec, args.deepCopy()));
            var prepared = decision == Policy.Decision.DENY ? null : tool.prepare(args.deepCopy());
            check();
            boolean allowed = prepared != null && (decision == Policy.Decision.ALLOW && !prepared.requireApproval()
                    || run.ask(path, spec, Json.write(args), prepared.preview()));
            check();
            if (allowed) {
                verifyAssignment();
                value = Objects.requireNonNull(prepared.handler().invoke(args, this), "Tool returned null");
            } else {
                status = "denied";
                value = "Tool denied by policy or user";
            }
        } catch (InterruptedException | CancellationException e) {
            throw e;
        } catch (Exception e) {
            check();
            status = "error";
            value = "Tool failed: " + RunHandle.errorMessage(e);
        }
        check();
        int max = limits().toolResultChars();
        if (value.length() > max) value = value.substring(0, max - 16) + "\n...[truncated]";
        emit(TOOL_FINISHED, Map.of("id", call.id(), "tool", call.name(), "status", status, "characters", value.length()));
        if (assignmentGuard != null && "denied".equals(status)) throw new ToolDeniedException();
        if ((strict || assignmentGuard != null) && !"ok".equals(status)) throw new IllegalStateException(value);
        return value;
    }

    void remember(List<Message> messages, SessionStore.HistoryReduction reduction) {
        turn = messages.stream().map(Message::forHistory).toList();
        this.reduction = reduction;
    }

    SessionStore.HistoryReduction historyReduction() { return reduction; }

    List<Message> turn(String task, String answer) {
        return turn == null ? List.of(Message.user(task), Message.assistant(answer)) : turn;
    }
}
