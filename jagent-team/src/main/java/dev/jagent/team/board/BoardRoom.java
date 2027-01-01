package dev.jagent.team.board;

import dev.jagent.core.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;

import static dev.jagent.team.board.BoardService.*;

/** Single-board lock. No model completion, approval or question is awaited while holding it. */
final class BoardRoom {
    private final BoardLibrary library;
    private final BoardStore store;
    private final Dispatcher dispatcher;
    private final BoardCommands commands;
    private final AssignmentRules rules;
    private final Map<String, Running> running = new HashMap<>();
    private final Map<String, CompletableFuture<String>> questions = new HashMap<>();
    private Map<String, String> receipts;
    private Board board;
    private boolean closed;
    private record Running(RunHandle handle, BoundMailbox mailbox) {}

    BoardRoom(BoardLibrary library, BoardStore store, Dispatcher dispatcher, BoardStore.Entry entry) {
        this.library = library;
        this.store = store;
        this.dispatcher = dispatcher;
        this.commands = new BoardCommands(library);
        this.rules = new AssignmentRules(library);
        board = entry.board();
        receipts = entry.receipts();
        boolean changed = board.version == 0;
        for (var t : board.tasks) {
            if (t.managed) continue;
            if (changed && board.version == 0) {
                t.resolved = rules.resolve(board, t.spec);
                t.skillVersions = rules.versions(t.spec);
            } else if (t.is("waiting") && t.pendingQuestion != null && t.pendingQuestion.durable()) {
                // No live worker or thread stack is needed for a pre-dispatch owner decision.
                continue;
            } else if (t.is("active", "waiting", "blocked") && t.accepted) {
                t.status = "paused";
                t.run = null;
                t.summary = "上次执行中断，请核对已完成的操作后再恢复";
                board.event("atlas", t.id + " " + t.summary, "pause");
                changed = true;
            }
        }
        if (changed) {
            AssignmentRules.validateGraph(board);
            save(board, receipts);
        }
    }

    /** Expiration is checked by readers, commands and event subscriptions, even after a restart. */
    private void expireDecisions() {
        if (closed) return;
        long now = System.currentTimeMillis();
        Board next = null;
        for (var t : board.tasks) {
            var q = t.pendingQuestion;
            if (q == null || !q.durable() || !q.expired(now)) continue;
            if (next == null) next = board.copy();
            fail(next, next.task(t.id), "等待负责人答复已超时，请重新发起确认");
        }
        if (next != null) save(next, receipts);
    }

    synchronized Info info() {
        expireDecisions();
        return new Info(board.id, board.title, board.template, board.version, board.updated, board.tasks.size(),
                board.tasks.stream().filter(t -> t.is("waiting", "review", "failed", "queued")).count(),
                board.preset, board.binding);
    }

    synchronized View view() {
        expireDecisions();
        var snapshot = board.copy();
        return new View(snapshot, library.variables(snapshot), Map.copyOf(library.projections(snapshot)),
                ReworkPlan.candidates(snapshot, library));
    }

    synchronized long awaitVersion(long after, long timeoutMillis) throws InterruptedException {
        expireDecisions();
        if (!closed && board.version == after && timeoutMillis > 0) {
            long now = System.currentTimeMillis();
            for (var task : board.tasks) {
                var q = task.pendingQuestion;
                if (q != null && q.durable()) timeoutMillis = Math.min(timeoutMillis, Math.max(1, q.expiresAt() - now));
            }
            wait(timeoutMillis);
            expireDecisions();
        }
        if (closed) throw new InterruptedException();
        return board.version;
    }

    synchronized View execute(Command command) {
        if (closed) throw new IllegalStateException("工作区已关闭");
        expireDecisions();
        var hash = fingerprint(command);
        var previous = receipts.get(command.commandId());
        if (previous != null) {
            if (!previous.equals(hash)) throw new IllegalStateException("命令编号重复");
            return view();
        }
        if (command.expectedVersion() != board.version) throw new IllegalStateException("任务有新进展，已刷新，请核对后重试");
        var next = board.copy();
        commands.apply(next, command.type(), command.input());
        var updated = new LinkedHashMap<>(receipts);
        updated.put(command.commandId(), hash);
        if (updated.size() > 1024) updated.pollFirstEntry();
        var post = "post".equals(command.type()) ? next.messages.getLast() : null;
        commitPost(next, post, updated);
        // Editing an annotation must never release ready work or invoke a model.
        if (!"taskMemory".equals(command.type())) reconcile();
        return view();
    }

    private void commitPost(Board next, Board.Post post, Map<String,String> updated) {
        CompletableFuture<String> answer = null;
        if (post != null && "reply".equals(post.kind())) {
            var source = next.message(post.quote());
            if (source.kind().equals("question") && source.from().revision() > 0) {
                var t = next.task(post.to());
                var q = t.pendingQuestion;
                if (!t.is("waiting") || q == null || !post.quote().equals(q.id()) || q.expired(System.currentTimeMillis()))
                    throw new IllegalStateException("本次提问已失效，请查看最新待办");
                if (q.durable()) {
                    var gate = library.ownerGate(next, t);
                    var decision = new Board.OwnerDecision(q.id(), q.revision(), q.choices(), post.text());
                    if (!q.choices().contains(post.text())) throw new IllegalArgumentException("请选择有效的答复");
                    if (gate == null || !gate.accepts(next, decision))
                        throw new IllegalStateException("决策依据已更新，请先重新核对");
                    t.decision = decision;
                    t.status = "blocked";
                } else {
                    answer = questions.get(q.id());
                    var current = running.get(t.id);
                    if (answer == null || answer.isDone() || current == null || current.handle().done()
                            || !current.handle().id().equals(t.run)) throw new IllegalStateException("提问已失效");
                    t.status = "active";
                }
                t.summary = "已收到回复，继续执行";
            }
        }
        save(next, updated);
        if (answer != null) answer.complete(post.text());
    }

    private static String fingerprint(Command command) {
        try {
            var bytes = Json.write(command).getBytes(StandardCharsets.UTF_8);
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));
        } catch (NoSuchAlgorithmException impossible) {
            throw new AssertionError(impossible);
        }
    }

    private synchronized void save(Board next, Map<String, String> updated) {
        for (var task : next.tasks) if (!task.is("waiting")) task.pendingQuestion = null;
        library.afterChange(next);
        for (var t : next.tasks) {
            t.waitingFor = t.spec.deps().stream().filter(d -> !next.task(d).is("done")).toList();
            if (!t.managed && t.is("blocked") && !t.waitingFor.isEmpty()) {
                t.summary = "等待 " + String.join("、", t.waitingFor);
            }
        }
        next.version++;
        next.updated = System.currentTimeMillis();
        try {
            store.save(new BoardStore.Entry(next, updated));
        } catch (IOException e) {
            throw new IllegalStateException("未能保存工作区，请检查磁盘和目录权限", e);
        }
        board = next;
        receipts = updated;
        notifyAll();
    }

    private void reconcile() {
        questions.forEach((key, future) -> {
            if (future.isDone()) return;
            var question = board.message(key);
            var source = board.task(question.from().id());
            if (!source.is("waiting") || source.pendingQuestion == null || !source.pendingQuestion.id().equals(key)) {
                future.cancel(false);
            } else if (!question.to().equals("me")) {
                var target = board.task(question.to());
                if (!target.is("active", "queued", "blocked", "waiting")
                        || !question.audience().contains(board.address(target.id))) {
                    future.completeExceptionally(new IllegalStateException("收件任务已结束或已改派，请重新确认"));
                }
            }
        });
        running.entrySet().removeIf(entry -> {
            var t = board.task(entry.getKey());
            var handle = entry.getValue().handle();
            if (t.is("active", "waiting") && handle.id().equals(t.run)) return false;
            handle.cancel();
            return true;
        });
        for (var candidate : board.tasks) {
            if (!candidate.managed && candidate.is("blocked") && candidate.accepted && candidate.waitingFor.isEmpty()) {
                start(candidate.id);
            }
        }
    }

    private void start(String id) {
        var next = board.copy();
        var t = next.task(id);
        t.handoff = null;
        OwnerGate gate;
        try {
            gate = library.ownerGate(next, t);
            if (gate != null && !gate.accepts(next, t.decision)) {
                rules.work(next, t); // Check retained dependencies and capabilities before asking.
                gate.park(next, t);
            }
            if (gate == null) t.decision = null;
        } catch (RuntimeException invalid) {
            fail(next, t, Objects.toString(invalid.getMessage(), "复核依据不可用"));
            save(next, receipts);
            return;
        }
        if (t.is("waiting")) {
            save(next, receipts);
            return;
        }
        var mailbox = new BoundMailbox(id);
        t.attempts++;
        t.run = null;
        t.status = "active";
        t.summary = "正在执行";
        next.event(t.spec.agent(), id + " 开始执行", "start");
        // A crash after dispatch must not cause an automatic second invocation.
        save(next, receipts);
        RunHandle handle;
        AssignmentRules.Dispatch dispatch;
        try {
            dispatch = rules.work(board, t);
            var work = dispatch.work();
            handle = dispatcher.start("board/" + board.id + "/" + id,
                    library.worker(work, mailbox), work.input(), work.spec());
        } catch (RuntimeException e) {
            var failed = board.copy();
            fail(failed, failed.task(id), Objects.toString(e.getMessage(), "启动失败"));
            save(failed, receipts);
            return;
        }
        var started = board.copy();
        started.task(id).run = handle.id();
        started.task(id).handoff = dispatch.handoff();
        try {
            save(started, receipts);
        } catch (RuntimeException e) {
            handle.cancel();
            throw e;
        }
        running.put(id, new Running(handle, mailbox));
        handle.completion().thenAcceptAsync(result -> finish(id, result));
    }

    private synchronized void finish(String id, RunResult result) {
        if (closed || !result.id().equals(board.task(id).run) || running.remove(id) == null) return;
        var next = board.copy();
        var t = next.task(id);
        if (result.status() == RunResult.Status.SUCCEEDED && !result.text().isBlank() && result.text().length() <= 128000) {
            var name = t.spec.title() + switch (t.spec.format()) {
                case "json" -> ".json";
                case "table" -> ".csv";
                case "markdown" -> ".md";
                default -> ".txt";
            };
            var artifact = next.publish(t, name, result.text());
            boolean review = !"none".equals(t.spec.reviewer());
            t.status = review ? "review" : "done";
            t.summary = "交付待复核";
            if (!review) {
                try {
                    t.summary = firstLine(library.deliverySummary(next, t, result.text()));
                } catch (RuntimeException unavailable) {
                    t.summary = "已交付";
                }
            }
            t.feedback = "";
            next.deliver(id, review ? t.spec.reviewer() : "atlas", review ? "review" : "delivery",
                    t.summary, null, artifact.id());
            if (!review) deliverDependencies(next, id);
            next.event(t.spec.agent(), id + " " + t.summary, t.status);
        } else if (result.status() == RunResult.Status.FAILED && t.spec.onError().equals("retry")
                && t.attempts == 1 && !rules.sensitive(t.spec) && result.usage().toolCalls() == 0) {
            t.status = "blocked";
            t.summary = "首次执行失败，自动重试一次";
            next.event(t.spec.agent(), id + " " + t.summary, "retry");
        } else {
            fail(next, t, Objects.toString(result.error(), "结果为空或超出长度限制"));
        }
        save(next, receipts);
        reconcile();
    }

    static void deliverDependencies(Board b, String id) {
        for (var next : b.tasks) {
            if (next.spec.deps().contains(id) && !next.is("stopped")) {
                b.deliver(id, next.id, "delivery", b.task(id).summary, null, b.task(id).output);
            }
        }
    }

    private static String firstLine(String text) {
        var line = text.strip().lines().findFirst().orElse("已交付");
        return line.substring(0, Math.min(80, line.length()));
    }

    private static void fail(Board b, Board.Task t, String reason) {
        t.status = "failed";
        t.summary = firstLine(reason);
        b.event(t.spec.agent(), t.id + " 运行失败 · " + t.summary, "failed");
        b.deliver(t.id, "notify".equals(t.spec.onError()) ? "atlas" : "me", "message", t.summary, null, null);
    }

    synchronized void close() {
        closed = true;
        running.values().forEach(r -> r.handle().cancel());
        running.clear();
        questions.values().forEach(future -> future.cancel(false));
        questions.clear();
        notifyAll();
    }

    private final class BoundMailbox implements BoardLibrary.Mailbox {
        private final String id;

        private BoundMailbox(String id) { this.id = id; }

        private void check() {
            var execution = running.get(id);
            if (closed || execution == null || execution.mailbox() != this || execution.handle().done()
                    || !board.task(id).is("active", "waiting")) throw new IllegalStateException("指派已失效");
        }

        public List<Board.Post> receive() {
            synchronized (BoardRoom.this) {
                check();
                return board.liveInbox(id);
            }
        }

        public void send(String to, String text, String replyTo) {
            synchronized (BoardRoom.this) {
                check();
                var next = board.copy();
                next.deliver(id, to, replyTo == null ? ("all".equals(to) ? "broadcast" : "message") : "reply",
                        text, replyTo, null);
                next.event(next.task(id).spec.agent(), id + " 发给 " + to, "message");
                commitPost(next, next.messages.getLast(), receipts);
            }
        }

        public String askOwner(String question) throws Exception { return ask("me", question); }

        public String askPeer(String recipient, String question) throws Exception {
            if ("me".equals(recipient) || "atlas".equals(recipient)) throw new IllegalArgumentException("请选择其他任务");
            return ask(recipient, question);
        }

        private String ask(String recipient, String question) throws Exception {
            var answer = new CompletableFuture<String>();
            String key;
            var wait = "me".equals(recipient) ? library.ownerWaitTimeout() : null;
            if ("me".equals(recipient)) OwnerGate.expiry(wait, 0);
            RunHandle handle;
            synchronized (BoardRoom.this) {
                check();
                var next = board.copy();
                var task = next.task(id);
                if (!task.is("active")) throw new IllegalStateException("已有待回答问题");
                if (!"me".equals(recipient)) {
                    var peer = next.task(recipient);
                    if (peer.managed || !peer.is("active", "queued", "blocked")) {
                        throw new IllegalStateException("收件任务当前无法回答问题");
                    }
                    if (AssignmentRules.reaches(next, recipient, id, new HashSet<>())) {
                        throw new IllegalStateException("收件任务正在等待当前任务");
                    }
                    for (var pending : questions.entrySet()) {
                        if (pending.getValue().isDone()) continue;
                        var other = next.message(pending.getKey());
                        if (other.to().equals(id)) throw new IllegalStateException("请先回答已收到的任务提问");
                    }
                }
                task.status = "waiting";
                task.summary = firstLine(question);
                next.deliver(id, recipient, "question", question, null, null);
                next.event(task.spec.agent(), id + " 等待回复", "question");
                handle = running.get(id).handle();
                key = next.messages.getLast().id();
                long until = wait == null ? 0L : OwnerGate.expiry(wait, System.currentTimeMillis());
                task.pendingQuestion = new Board.PendingQuestion(key, until, null, List.of());
                save(next, receipts);
                questions.put(key, answer);
            }
            try {
                return wait == null ? answer.get() : handle.awaitOwner(answer, wait);
            } finally {
                synchronized (BoardRoom.this) { questions.remove(key); }
            }
        }
    }
}
