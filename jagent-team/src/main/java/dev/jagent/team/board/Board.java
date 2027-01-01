package dev.jagent.team.board;

import com.fasterxml.jackson.annotation.JsonInclude;
import dev.jagent.core.Json;
import java.util.*;

/**
 * A detached board snapshot. Only BoardRoom holds the authoritative instance.
 * Identifiers are board-local. A reference in history is pinned to an assignment revision.
 */
public final class Board {
    public String id;
    public String title;
    public String template;
    /** Optional host-defined identifier for creating a board from a specific business record. */
    public String preset = "";
    /** Set by a trusted preset, never copied from a client. A BoardService is a single host scope. */
    public Binding binding;
    public long version;
    public long updated;
    public long sequence;
    public Map<String, String> data = new LinkedHashMap<>();
    public List<Task> tasks = new ArrayList<>();
    public List<Post> messages = new ArrayList<>();
    public List<Artifact> files = new ArrayList<>();
    public List<Event> events = new ArrayList<>();
    public List<Revision> history = new ArrayList<>();

    public static final class Task {
        public String id;
        public Assignment spec;
        public String status;
        public String summary = "";
        public String resolved;
        public Map<String, String> skillVersions;
        public int revision;
        public int attempts;
        public String feedback = "";
        public String run;
        public String output;
        public boolean accepted;
        public boolean managed;
        public PendingQuestion pendingQuestion;
        public OwnerDecision decision;
        @JsonInclude(JsonInclude.Include.NON_NULL) public TaskMemory memory;
        /** Board version of the last explicit edit, even when the note was cleared. */
        @JsonInclude(JsonInclude.Include.NON_DEFAULT) public long memoryVersion;
        @JsonInclude(JsonInclude.Include.NON_NULL) public Handoff handoff;
        public List<String> waitingFor = new ArrayList<>();

        public boolean openTo(String peer) {
            return spec.channel().equals("team") || spec.recipients().contains(peer);
        }

        public boolean is(String... states) { return Arrays.asList(states).contains(status); }
    }

    public record Binding(String panelId, String recordId) {
        public Binding {
            panelId = dev.jagent.core.Names.check(panelId);
            recordId = Assignment.text(recordId, 256);
        }
    }

    /** Only this post may wake the task. A revision denotes a durable pre-dispatch checkpoint. */
    public record PendingQuestion(String id, long expiresAt, String revision, List<String> choices) {
        public PendingQuestion { choices = List.copyOf(choices); }
        public boolean durable() { return revision != null; }
        public boolean expired(long now) { return expiresAt > 0 && now >= expiresAt; }
    }

    public record OwnerDecision(String questionId, String revision, List<String> choices, String value) {
        public OwnerDecision { choices = List.copyOf(choices); }
    }

    /** An explicit user note, scoped to this board and assignment. Rework keeps it, reassignment does not. */
    public record TaskMemory(String id, String text, int revision, long at) {}

    /** A receipt for the last actual dispatch, not a recomputation against today's inbox. */
    public record Handoff(int revision, long beforeChars, int afterChars, List<Dependency> dependencies,
                          List<String> messages, List<String> memory, int omitted, String memoryId,
                          @JsonInclude(JsonInclude.Include.NON_EMPTY) List<MessageExcerpt> excerpts,
                          @JsonInclude(JsonInclude.Include.NON_EMPTY) List<String> omittedMessages) {
        public Handoff {
            dependencies = List.copyOf(dependencies);
            messages = List.copyOf(messages);
            memory = List.copyOf(memory);
            excerpts = excerpts == null ? List.of() : List.copyOf(excerpts);
            omittedMessages = omittedMessages == null ? List.of() : List.copyOf(omittedMessages);
        }
        // Source and snapshot compatibility with count-only receipts.
        public Handoff(int revision, long beforeChars, int afterChars, List<Dependency> dependencies,
                       List<String> messages, List<String> memory, int omitted, String memoryId) {
            this(revision, beforeChars, afterChars, dependencies, messages, memory, omitted, memoryId,
                    List.of(), List.of());
        }
    }
    /** UTF-16 offsets in the original post. A zero-width cut preserves the entire text. */
    public record MessageExcerpt(String message, int prefixEnd, int suffixStart) {}
    public record Dependency(String task, int revision, String file, boolean excerpt,
                             @JsonInclude(JsonInclude.Include.NON_NULL) FileExcerpt cut) {
        public Dependency(String task, int revision, String file, boolean excerpt) {
            this(task, revision, file, excerpt, null);
        }
    }
    /** Offsets and separator from this dispatch, without another copy of the business document. */
    public record FileExcerpt(int prefixEnd, int suffixStart, String marker) {}

    public record Revision(String id, int revision, Assignment spec, String resolved, Map<String, String> skills,
                           long at) {}
    public record Address(String id, String agent, int revision) {}
    public record Artifact(String id, String title, String text, Address by, int version, long at) {}
    public record Post(String id, long at, Address from, String to, List<Address> audience,
                       String kind, String text, String quote, String file) {}
    public record Event(long sequence, long at, String actor, String text, String kind) {}

    Board copy() { return Json.convert(Json.parse(Json.write(this)), Board.class); }

    public Task task(String id) {
        return tasks.stream().filter(t -> t.id.equals(id)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("未知任务"));
    }

    public Address address(String id) {
        if ("me".equals(id) || "atlas".equals(id)) return new Address(id, id, 0);
        var task = task(id);
        return new Address(id, task.spec.agent(), task.revision);
    }

    public Artifact file(String id) {
        return files.stream().filter(f -> f.id().equals(id)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("未知交付物"));
    }

    public Post message(String id) {
        return messages.stream().filter(m -> m.id().equals(id)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("未知消息"));
    }

    public Artifact publish(Task task, String name, String text) {
        var number = (int) files.stream().filter(f -> f.by.id.equals(task.id)).count() + 1;
        var file = new Artifact("F-" + (files.size() + 1), name, Assignment.text(text, 128000),
                address(task.id), number, System.currentTimeMillis());
        files.add(file);
        task.output = file.id;
        return file;
    }

    public void invalidateDownstream(String id) {
        BoardCommands.invalidateChildren(this, id);
    }

    public void event(String actor, String text, String kind) {
        events.add(new Event(++sequence, System.currentTimeMillis(), actor, text, kind));
        if (events.size() > 2048) events.removeFirst();
    }

    public void deliver(String from, String to, String kind, String text, String quote, String file) {
        Routing.post(this, from, to, kind, text, quote, file);
    }

    /** One view for dispatch and later mailbox reads. History keeps its original addresses. */
    List<Post> liveInbox(String id) {
        var worker = task(id);
        var sources = new HashMap<String, Post>();
        var posts = new ArrayList<Post>();
        for (var m : inbox(id)) {
            boolean own = m.from().id().equals(id);
            if (!current(m)) continue;
            boolean live = live(m);
            // An answered question may be the worker's own source for a valid reply.
            // Keep it as a reference, without presenting it as a pending question.
            if (!own && !live) continue;
            var quote = sources.get(m.quote());
            if (m.quote() != null && quote == null) continue;
            if (worker.decision != null && "reply".equals(m.kind()) && "me".equals(m.from().id())
                    && quote != null && "question".equals(quote.kind())
                    && !worker.decision.questionId().equals(quote.id())) continue;
            sources.put(m.id(), m);
            if (live) posts.add(m);
        }
        return List.copyOf(posts);
    }

    private boolean current(Post m) {
        if (!m.from().equals(address(m.from().id()))) return false;
        if (m.file() == null) return true;
        var source = file(m.file()).by();
        return source.equals(address(source.id())) && m.file().equals(task(source.id()).output);
    }

    private boolean live(Post m) {
        if (!m.kind().equals("question") || m.from().revision() == 0) return true;
        var source = task(m.from().id());
        return source.pendingQuestion != null && source.pendingQuestion.id().equals(m.id())
                && !source.pendingQuestion.expired(System.currentTimeMillis());
    }

    public List<Post> inbox(String id) {
        var actor = address(id);
        return messages.stream().filter(m -> m.audience().contains(actor) || m.from().equals(actor)).toList();
    }
}
