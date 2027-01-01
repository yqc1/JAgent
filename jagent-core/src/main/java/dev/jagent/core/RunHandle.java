package dev.jagent.core;

import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

import static dev.jagent.core.RunEvent.Type.*;
import static dev.jagent.core.RunResult.Status.*;

/** Live control plane for one execution. Runs are supervised independently of worker threads. */
public final class RunHandle {
    public record Approval(String id, String path, String tool, Tool.Risk risk, String arguments, Tool.Preview preview) {
        public Approval(String id, String path, String tool, Tool.Risk risk, String arguments) {
            this(id, path, tool, risk, arguments, null);
        }
    }
    private record Pending(Approval approval, CompletableFuture<Boolean> answer) {}
    private record Stop(RunResult.Status status, String reason) {}

    private final String id = UUID.randomUUID().toString();
    private final long started = System.nanoTime();
    final RunOptions options;
    final EventLog events;
    final Semaphore models;
    final List<RunResult.Output> outputs = new CopyOnWriteArrayList<>();
    private final CompletableFuture<RunResult> result = new CompletableFuture<>();
    private final ConcurrentMap<String, Pending> pending = new ConcurrentHashMap<>();
    private volatile boolean committing;
    private volatile Stop stop;
    private volatile FutureTask<String> work;
    private int modelCalls;
    private int toolCalls;
    private long inputTokens;
    private long outputTokens;
    private long pausedNanos;
    private boolean waitingForOwner;
    private long waitStarted;
    private long waitLimit;

    private RunHandle(RunOptions options) {
        this.options = options;
        this.events = new EventLog(id, options.listener());
        this.models = new Semaphore(options.limits().parallelModels(), true);
    }

    static RunHandle start(Worker worker, String task, RunOptions options) {
        Objects.requireNonNull(worker);
        Names.check(worker.name());
        if (task == null || task.isBlank()) throw new IllegalArgumentException("Empty task");
        var handle = new RunHandle(options);
        Thread.ofVirtual().name("jagent-" + handle.id).start(() -> handle.supervise(worker, task));
        return handle;
    }

    public String id() { return id; }
    public boolean done() { return result.isDone(); }
    public Optional<RunResult> result() { return Optional.ofNullable(result.getNow(null)); }
    public CompletionStage<RunResult> completion() { return result.minimalCompletionStage(); }
    public long firstSequence() { return events.first(); }

    public RunResult await() {
        try {
            return result.get();
        } catch (InterruptedException e) {
            cancel();
            Thread.currentThread().interrupt();
            throw new CancellationException("Caller interrupted");
        } catch (ExecutionException e) {
            throw new IllegalStateException(e.getCause());
        }
    }

    /** Exclusive cursor. A gap before the first event means the replay buffer wrapped. */
    public List<RunEvent> eventsAfter(long cursor, Duration wait) throws InterruptedException {
        if (cursor < 0 || wait.isNegative()) throw new IllegalArgumentException("Invalid event cursor or wait");
        return events.after(cursor, wait.toMillis());
    }

    public List<Approval> approvals() {
        return pending.values().stream().filter(p -> !p.answer().isDone()).map(Pending::approval).toList();
    }

    public boolean approve(String approvalId, boolean allow) {
        var request = pending.get(approvalId);
        return request != null && !stopped() && request.answer().complete(allow);
    }

    public boolean cancel() {
        return stop(CANCELLED, "Cancelled");
    }

    synchronized boolean stop(RunResult.Status status, String reason) {
        if (committing || stop != null) return false;
        stop = new Stop(status, reason);
        if (work != null) work.cancel(true);
        notifyAll();
        return true;
    }

    boolean stopped() { return stop != null || committing; }

    synchronized Duration remaining() {
        long now = waitingForOwner ? waitStarted : System.nanoTime();
        long nanos = options.limits().timeout().toNanos() - (now - started - pausedNanos);
        return Duration.ofNanos(Math.max(0, nanos));
    }

    public synchronized boolean waitingForOwner() { return waitingForOwner && !stopped(); }

    /**
     * For a host-bound question on a live worker. Only the wait is excluded from the shared
     * execution deadline. Tool approvals, peer replies and actual computation keep their budgets.
     * Use a board checkpoint before dispatch when an answer must survive process exit.
     */
    public <T> T awaitOwner(CompletableFuture<T> answer, Duration limit)
            throws ExecutionException, InterruptedException, TimeoutException {
        Objects.requireNonNull(answer);
        long nanos = limit.toNanos();
        if (nanos <= 0) throw new IllegalArgumentException("Invalid owner wait");
        synchronized (this) {
            if (stopped() || remaining().isZero()) throw new CancellationException("Run stopped");
            if (waitingForOwner) throw new IllegalStateException("Already waiting for an owner");
            waitStarted = System.nanoTime();
            waitLimit = nanos;
            waitingForOwner = true;
        }
        try {
            return answer.get(nanos, TimeUnit.NANOSECONDS);
        } catch (TimeoutException e) {
            stop(TIMED_OUT, "等待负责人答复已超时，请重新发起确认");
            throw e;
        } finally {
            synchronized (this) {
                pausedNanos += System.nanoTime() - waitStarted;
                waitingForOwner = false;
                notifyAll();
            }
        }
    }

    private String awaitWork() throws InterruptedException, ExecutionException, TimeoutException {
        while (true) {
            try {
                return work.get(remaining().toNanos(), TimeUnit.NANOSECONDS);
            } catch (TimeoutException deadline) {
                // A human wait can begin or finish while Future.get is blocked. Re-read the clock.
                synchronized (this) {
                    while (waitingForOwner && !stopped()) {
                        long left = waitLimit - (System.nanoTime() - waitStarted);
                        if (left <= 0) {
                            stop(TIMED_OUT, "等待负责人答复已超时，请重新发起确认");
                            throw deadline;
                        }
                        TimeUnit.NANOSECONDS.timedWait(this, left);
                    }
                    if (remaining().isZero() || stopped()) throw deadline;
                }
            }
        }
    }

    synchronized void reserve(boolean model) {
        if (stopped()) throw new CancellationException("Run stopped");
        var limits = options.limits();
        if (model && modelCalls >= limits.modelCalls()) limit("Model call limit reached");
        if (!model && toolCalls >= limits.toolCalls()) limit("Tool call limit reached");
        if (model) modelCalls++;
        else toolCalls++;
    }

    synchronized void account(Model.Reply reply) {
        inputTokens = Math.addExact(inputTokens, reply.inputTokens());
        outputTokens = Math.addExact(outputTokens, reply.outputTokens());
        if (outputTokens > options.limits().tokens() - inputTokens) limit("Token budget exceeded");
    }

    public synchronized RunResult.Usage usage() {
        return new RunResult.Usage(modelCalls, toolCalls, inputTokens, outputTokens);
    }

    void limit(String message) {
        stop(LIMIT_REACHED, message);
        throw new CancellationException(message);
    }

    boolean ask(String path, Tool.Spec spec, String arguments, Tool.Preview preview) throws InterruptedException, ExecutionException {
        var approval = new Approval(UUID.randomUUID().toString(), path, spec.name(), spec.risk(), arguments, preview);
        var request = new Pending(approval, new CompletableFuture<>());
        pending.put(approval.id(), request);
        try {
            if (stopped()) throw new CancellationException();
            events.publish(path, APPROVAL_REQUESTED, Map.of("approval", approval));
            boolean allowed = request.answer().get();
            events.publish(path, APPROVAL_RESOLVED, Map.of("approvalId", approval.id(), "allowed", allowed));
            return allowed;
        } finally {
            pending.remove(approval.id());
        }
    }

    private void supervise(Worker worker, String task) {
        String path = worker.name();
        events.publish(path, RUN_STARTED, Map.of());
        String text = "";
        Stop outcome = null;
        try (var lease = options.sessions() == null ? null : options.sessions().acquire(options.sessionId())) {
            var past = lease == null ? List.<Message>of() : lease.read().messages();
            var context = new RunContext(this, path, 0, past);
            work = new FutureTask<>(() -> context.invoke(worker, task));
            if (stop != null) throw new CancellationException();
            Thread.ofVirtual().name("jagent-worker-" + id).start(work);
            text = awaitWork();
            synchronized (this) {
                if (stop != null) throw new CancellationException();
                committing = true;
            }
            if (lease != null) {
                var next = new ArrayList<>(past);
                next.addAll(context.turn(task, text));
                var publicWorker = Objects.requireNonNullElse(options.receiptWorker(), path);
                lease.saveTurn(next, new SessionStore.TurnReceipt(id, publicWorker, past.size(),
                        next.size() - past.size(), System.currentTimeMillis(), usage(), context.historyReduction()));
            }
        } catch (TimeoutException e) {
            stop(TIMED_OUT, "Run deadline exceeded");
        } catch (Exception e) {
            Throwable cause = e instanceof ExecutionException ? e.getCause() : e;
            outcome = new Stop(FAILED, errorMessage(cause));
        } finally {
            synchronized (this) {
                committing = true;
                if (stop != null) outcome = stop;
            }
            pending.values().forEach(p -> p.answer().cancel(true));
            pending.clear();
            var status = outcome == null ? SUCCEEDED : outcome.status();
            var finished = new RunResult(id, status, status == SUCCEEDED ? text : "",
                    outcome == null ? null : outcome.reason(), usage(),
                    TimeUnit.NANOSECONDS.toMillis(System.nanoTime() - started), outputs);
            events.publish(path, RUN_FINISHED, Map.of("status", status, "usage", finished.usage()));
            result.complete(finished);
        }
    }

    static String errorMessage(Throwable error) {
        String message = error.getMessage();
        if (message == null || message.isBlank()) return error.getClass().getSimpleName();
        return message.substring(0, Math.min(1000, message.length()));
    }
}
