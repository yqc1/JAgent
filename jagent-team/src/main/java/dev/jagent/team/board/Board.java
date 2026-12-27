package dev.jagent.team.board;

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

    /** Preserve the history, but deliver only live questions to running workers. */
    List<Post> liveInbox(String id) {
        return inbox(id).stream().filter(m -> {
            if (!m.kind().equals("question") || m.from().revision() == 0) return true;
            var source = task(m.from().id());
            return source.pendingQuestion != null && source.pendingQuestion.id().equals(m.id())
                    && !source.pendingQuestion.expired(System.currentTimeMillis());
        }).toList();
    }

    public List<Post> inbox(String id) {
        var actor = address(id);
        return messages.stream().filter(m -> m.audience().contains(actor) || m.from().equals(actor)).toList();
    }
}
