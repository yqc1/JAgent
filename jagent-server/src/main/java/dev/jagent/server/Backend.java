package dev.jagent.server;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.knowledge.KnowledgeSpace;
import dev.jagent.core.*;
import dev.jagent.business.*;
import dev.jagent.team.AutoTeam;
import dev.jagent.team.Team;
import dev.jagent.team.board.*;

import java.io.IOException;
import java.util.*;

/** Transport-independent application service shared by CLI, desktop and HTTP hosts. */
public final class Backend implements AutoCloseable {
    /** Public connection metadata. Never serialize configuration objects, provider URLs or environment variables. */
    public record ModelInfo(String alias, String provider, String model) {}
    public record Profile(String mode, String workspace, List<ModelInfo> models) {
        public Profile { models = List.copyOf(models); }
    }
    private Profile profile = new Profile("embedded", "", List.of());

    Backend profile(Profile profile) { this.profile = Objects.requireNonNull(profile); return this; }
    public Profile profile() { return profile; }

    public record WorkerInfo(String name, String kind, List<String> tools, Map<String, List<String>> graph) {}
    public record RunInfo(String id, String worker, String session, String status,
                          RunResult.Usage usage, List<RunHandle.Approval> approvals, String model) {
        public RunInfo(String id, String worker, String session, String status,
                       RunResult.Usage usage, List<RunHandle.Approval> approvals) {
            this(id, worker, session, status, usage, approvals, null);
        }
    }
    record RunView(RunInfo run, RunResult result) {}

    private record Active(String worker, String session, RunHandle handle, String model) {
        RunInfo info() { return info(handle.result().orElse(null)); }

        RunInfo info(RunResult result) {
            if (result != null) {
                return new RunInfo(handle.id(), worker, session, result.status().name(), result.usage(), List.of(), model);
            }
            var approvals = handle.approvals();
            String state = approvals.isEmpty() ? "RUNNING" : "WAITING_APPROVAL";
            return new RunInfo(handle.id(), worker, session, state, handle.usage(), approvals, model);
        }
    }

    private final Catalog catalog;
    private final Map<String, Worker> workers;
    private final SessionStore sessions;
    private final RunOptions options;
    private final Map<String, Active> runs = new LinkedHashMap<>();
    private final int maxActive;
    private final int retention;
    private boolean closed;
    private BoardLibrary library;
    private BoardService collaboration;
    private EmployeeDirectory directory;
    private KnowledgeSpace knowledge;

    public Backend knowledge(KnowledgeSpace value) {
        if (knowledge != null) throw new IllegalStateException("Knowledge space already configured");
        knowledge = Objects.requireNonNull(value);
        return this;
    }

    public KnowledgeSpace knowledge() {
        if (knowledge == null) throw new NoSuchElementException();
        return knowledge;
    }

    RunHandle submitKnowledge(String task, String session, String model, DesktopAccess access, JsonNode scope)
            throws Exception {
        if (directory == null || !(library instanceof ConfiguredLibrary bindings) || session == null)
            throw new IllegalArgumentException("A personal workspace and session are required");
        Names.check(session);
        String alias = model == null ? bindings.defaultModel("assistant") : Names.check(model);
        if (!(bindings.bound("assistant",alias) instanceof Agent assistant))
            throw new IllegalArgumentException("Expected a main agent");
        var turn = knowledge().forTurn(access.scope(assistant), scope, session, alias, access != DesktopAccess.READ);
        Worker target;
        if (turn.employee().isEmpty()) target = turn.reader();
        else {
            var employee = directory.read().entries().stream()
                    .filter(e -> e.active() && e.id().equals(turn.employee())).findFirst().orElseThrow();
            var assignment = employee.assignment();
            String brief = assignment.brief() + "\n\n" + turn.summary();
            if (brief.length() > 2400) throw new IllegalStateException("员工职责与授权摘要合计超过 2400 字，请缩短摘要");
            target = new AutoTeam(turn.agent(),List.of(new AutoTeam.Employee(assignment.id(),assignment.name(),brief)));
        }
        return start("assistant",target,task,session,options.withPolicy(access.policy(options.policy())),alias);
    }

    Backend directory(EmployeeDirectory value) {
        this.directory = value;
        return this;
    }

    EmployeeDirectory directory() {
        if (directory == null) throw new NoSuchElementException();
        return directory;
    }

    public Backend(Map<String, ? extends Worker> workers, SessionStore sessions, RunOptions options) {
        this(workers, sessions, options, 8, 128);
    }

    public Backend(Map<String, ? extends Worker> workers, SessionStore sessions, RunOptions options,
                   int maxActive, int retention) {
        this(Catalog.builder().workers(workers).build(), sessions, options, maxActive, retention);
    }

    public Backend(Catalog catalog, SessionStore sessions, RunOptions options) {
        this(catalog, sessions, options, 8, 128);
    }

    public Backend(Catalog catalog, SessionStore sessions, RunOptions options, int maxActive, int retention) {
        this.catalog = Objects.requireNonNull(catalog);
        this.workers = Collections.unmodifiableMap(new TreeMap<>(catalog.workers()));
        if (workers.isEmpty() && catalog.panels().isEmpty()) throw new IllegalArgumentException("Empty catalog");
        this.sessions = Objects.requireNonNull(sessions);
        this.options = Objects.requireNonNull(options);
        if (maxActive < 1 || retention < maxActive) throw new IllegalArgumentException("Invalid retention settings");
        this.maxActive = maxActive;
        this.retention = retention;
    }

    public synchronized Backend library(BoardLibrary value) {
        if (collaboration != null) throw new IllegalStateException("Collaboration already initialized");
        library = Objects.requireNonNull(value);
        return this;
    }

    public synchronized BoardService collaboration(BoardStore store) throws IOException {
        if (closed) throw new IllegalStateException("Backend closed");
        if (collaboration == null) {
            if (library == null) library = new ConfiguredLibrary(workers, null, Map.of());
            collaboration = new BoardService(library, store, this::dispatch);
        }
        return collaboration;
    }

    public synchronized BoardService collaboration() throws IOException {
        return collaboration(BoardStore.memory());
    }

    public synchronized List<String> planners() {
        return library instanceof ConfiguredLibrary configured ? configured.planners() : List.of();
    }

    /** Explicitly choosing a model may incur one model call. Local proposals do not contact a provider. */
    public TeamPlan plan(String boardId, String goal, OperationPanel.Reference record, String model) throws IOException {
        return plan(boardId, goal, record, model, null);
    }

    public TeamPlan plan(String boardId, String goal, OperationPanel.Reference record, String model,
                         String preset) throws IOException {
        if (goal == null || goal.isBlank() || goal.length() > 2000) throw new IllegalArgumentException("请输入 1 至 2000 字的协作目标");
        var service = collaboration();
        if (boardId != null) Names.check(boardId);
        String id = null;
        if (record != null) {
            var source = catalog.panel(record.panelId());
            if (source.spec().assistant() == null) throw new IllegalArgumentException("记录未开放协作");
            id = source.record(record.recordId()).id();
        }
        var boundRecord = boardId != null ? service.get(boardId).board().binding :
                preset != null ? service.requirePreset("blank", preset) : null;
        // Offline exercises have no external record endpoint. Only trust an existing server-side binding.
        if (boundRecord != null && boardId != null && record == null && model == null && preset == null
                && "demo".equals(profile.mode())) return service.plan(boardId, goal, boundRecord.recordId());
        if (boundRecord != null && (record == null || !record.panelId().equals(boundRecord.panelId())
                || !boundRecord.recordId().equals(id))) throw new IllegalArgumentException("预设与当前单据不匹配");
        if (model == null) return service.plan(boardId, goal, id, "local", null, preset);
        if (preset != null) throw new IllegalArgumentException("业务预设使用业务系统提供的规划规则");
        if (!(library instanceof ConfiguredLibrary binding)) throw new IllegalArgumentException("当前工作区未配置规划模型");
        var planner = binding.planner(Names.check(model), TeamPlan.requestedSteps(goal));
        var roles = service.catalog().roles().stream().map(r ->
                Map.of("id", r.id(), "label", r.label(), "specialty", r.specialty())).toList();
        var base = options.limits();
        var time = java.time.Duration.ofSeconds(40);
        if (time.compareTo(base.timeout()) > 0) time = base.timeout();
        var limits = new Limits(1, 0, 0, 1, base.tokens(), base.toolResultChars(), time);
        var result = start("planner", planner, Json.write(Map.of("goal", goal, "roles", roles)),
                null, options.withLimits(limits).withPolicy(Policy.readOnly()), model).await();
        if (result.status() != RunResult.Status.SUCCEEDED) throw new IllegalStateException("规划未完成，请检查模型连接或选择本地规划");
        try {
            return service.plan(boardId, goal, id, model, result.text());
        } catch (TeamPlan.StepCountMismatch e) {
            throw e;
        } catch (IllegalArgumentException e) {
            throw new IllegalArgumentException("规划结果未通过角色或依赖校验，请修改目标或选择本地规划");
        }
    }

    private RunHandle dispatch(String name, Worker target, String input, Assignment spec) {
        var l = options.limits();
        var timeout = java.time.Duration.ofMinutes(spec.deadline());
        var budget = new Limits(l.modelCalls(), Math.min(l.toolCalls(), spec.maxCalls()), l.depth(),
                l.parallelModels(), l.tokens(), l.toolResultChars(),
                timeout.compareTo(l.timeout()) > 0 ? l.timeout() : timeout);
        return start(name, target, input, null, options.withLimits(budget), spec.model());
    }

    public List<WorkerInfo> workers() {
        var result = new ArrayList<WorkerInfo>();
        workers.forEach((name, worker) -> {
            var tools = worker instanceof Agent a ? a.tools().stream().map(Tool.Spec::name).toList() : List.<String>of();
            var graph = worker instanceof Team t ? t.graph() : Map.<String, List<String>>of();
            result.add(new WorkerInfo(name, worker instanceof Team ? "team" : worker instanceof Agent ? "agent" : "worker",
                    tools, graph));
        });
        return List.copyOf(result);
    }

    public List<OperationPanel.Spec> panels() { return catalog.panels(); }

    public OperationPanel.View panel(String id) { return catalog.panel(id).view(); }

    public RunHandle act(String panel, String action, Map<String, String> input, String session) {
        return act(panel, action, input, session, null);
    }

    public RunHandle act(String panel, String action, Map<String, String> input, String session,
                         OperationPanel.Reference record) {
        var submission = catalog.panel(panel).prepare(action, input, record);
        return start(panel + "/" + action, submission.worker(), submission.task(), session);
    }

    public RunHandle submit(String worker, String task, String session) {
        return submit(worker, task, session, null);
    }

    /** A caller supplies an authorized model alias only. Provider configuration stays with the host. */
    public RunHandle submit(String worker, String task, String session, String model) {
        return submit(worker, task, session, model, null);
    }

    public RunHandle submit(String worker, String task, String session, String model, OperationPanel.Reference reference) {
        return submit(worker, task, session, model, reference, false);
    }

    /** Automatic delegation needs both a trusted role grant and an explicit per-turn request. */
    public RunHandle submit(String worker, String task, String session, String model,
                            OperationPanel.Reference reference, boolean autoTeam) {
        return submit(worker, task, session, model, reference, autoTeam, List.of());
    }

    public RunHandle submit(String worker, String task, String session, String model,
                            OperationPanel.Reference reference, boolean autoTeam, List<AutoTeam.Employee> employees) {
        return submit(worker, task, session, model, reference, autoTeam, employees, DesktopAccess.ASK, List.of());
    }

    RunHandle submit(String worker, String task, String session, String model, OperationPanel.Reference reference,
                     boolean autoTeam, List<AutoTeam.Employee> employees, DesktopAccess access,
                     List<DesktopCollaboration.WebProfile> web) {
        if (!web.isEmpty() && (!autoTeam || directory == null || session == null || !"assistant".equals(worker)))
            throw new IllegalArgumentException("Web employees require a personal chat with collaboration enabled");
        if (access != DesktopAccess.ASK && (directory == null || reference != null || session == null
                || !"assistant".equals(worker))) throw new IllegalArgumentException("Use a personal chat session");
        employees = List.copyOf(employees);
        if (!employees.isEmpty() && !autoTeam) throw new IllegalArgumentException("Employee work requires autoTeam");
        var target = workers.get(Names.check(worker));
        if (target == null) throw new IllegalArgumentException("Unknown worker");
        if (autoTeam && (reference != null || !(library instanceof ConfiguredLibrary bindings)
                || !bindings.permitsAutoTeam(worker))) throw new IllegalArgumentException("当前角色未启用自动协作");
        if (reference != null) {
            if (model != null) throw new IllegalArgumentException("Record assistant uses the registered host model");
            if (session != null) throw new IllegalArgumentException("Record questions require an isolated run");
            var assistant = catalog.panel(reference.panelId()).assistant(worker, reference.recordId());
            var readOnly = options.withPolicy((path, spec, args) -> spec.risk() == Tool.Risk.READ
                    ? options.policy().decide(path, spec, args) : Policy.Decision.DENY);
            return start(worker, assistant, task, null, readOnly, null);
        }
        if (library instanceof ConfiguredLibrary bindings) {
            if (model == null) model = bindings.defaultModel(worker);
            else target = bindings.bound(worker, Names.check(model));
        } else if (model != null) {
            throw new IllegalArgumentException("当前工作区不支持切换模型");
        }
        var turnOptions = options;
        if (directory != null && "assistant".equals(worker) && target instanceof Agent assistant) {
            var scoped = access.scope(assistant);
            target = autoTeam ? new DesktopCollaboration(scoped, directory, employees,
                    access == DesktopAccess.READ ? List.of() : web) : scoped;
            turnOptions = options.withPolicy(access.policy(options.policy()));
        } else if (!employees.isEmpty()) {
            // Embedders without a personal roster may explicitly supply a per-turn, tool-free team.
            if (directory != null) throw new IllegalArgumentException("Only the main agent may delegate");
            target = new AutoTeam((Agent) target, employees);
        }
        return start(worker, target, task, session, turnOptions, model);
    }

    private RunHandle start(String worker, Worker target, String task, String session) {
        return start(worker, target, task, session, options, null);
    }

    private synchronized RunHandle start(String worker, Worker target, String task, String session,
                                         RunOptions options, String model) {
        if (closed) throw new IllegalStateException("Backend closed");
        if (session != null) Names.check(session);
        if (task == null || task.isBlank() || task.length() > 128_000) throw new IllegalArgumentException("Invalid task length");
        int active = 0;
        for (var run : runs.values()) {
            if (run.handle().done()) continue;
            active++;
            if (session != null && session.equals(run.session())) throw new IllegalStateException("Session is busy");
        }
        if (active >= maxActive) throw new IllegalStateException("Too many active runs");
        for (var it = runs.values().iterator(); runs.size() >= retention && it.hasNext();) {
            if (it.next().handle().done()) it.remove();
        }
        var settings = session == null ? options.withSession(null, null) : options.withSession(sessions, session, worker);
        var handle = target.start(task, settings);
        runs.put(handle.id(), new Active(worker, session, handle, model));
        return handle;
    }

    public synchronized List<RunInfo> runs() {
        return runs.values().stream().map(Active::info).toList().reversed();
    }

    public synchronized RunInfo info(String id) { return find(id).info(); }

    // Completion can race even a synchronized read of the registry. Derive the
    // status, final usage and response body from one read of the result.
    synchronized RunView runView(String id) {
        var active = find(id);
        var result = active.handle().result().orElse(null);
        return new RunView(active.info(result), result);
    }

    public synchronized RunHandle handle(String id) { return find(id).handle(); }

    private Active find(String id) {
        var active = runs.get(id);
        if (active == null) throw new NoSuchElementException("Unknown run");
        return active;
    }

    public List<String> sessions() throws IOException { return sessions.list(); }

    public List<SessionStore.Summary> sessionSummaries() throws IOException { return sessions.summaries(); }

    public SessionStore.Snapshot session(String id) throws IOException {
        var snapshot = sessions.get(id);
        if (snapshot.revision() == 0) throw new NoSuchElementException("Unknown session");
        return snapshot;
    }

    public synchronized void fork(String id, String destination) throws IOException {
        idle(destination);
        sessions.fork(id, destination);
    }

    public synchronized void delete(String id) throws IOException {
        idle(id);
        sessions.delete(id);
    }

    private void idle(String session) {
        Names.check(session);
        if (runs.values().stream().anyMatch(r -> !r.handle().done() && session.equals(r.session()))) {
            throw new IllegalStateException("Session is busy");
        }
    }

    @Override public void close() {
        BoardService boards;
        synchronized (this) {
            closed = true;
            boards = collaboration;
        }
        if (boards != null) boards.close();
        if (knowledge != null) knowledge.close();
        synchronized (this) {
            runs.values().forEach(r -> r.handle().cancel());
        }
    }
}
