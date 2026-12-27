package dev.jagent.team.board;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.*;

import java.io.*;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Public collaboration entry point for Java applications or an HTTP host.
 * Each board serializes commands, while worker calls can execute concurrently.
 */
public final class BoardService implements AutoCloseable {
    @FunctionalInterface
    public interface Dispatcher {
        RunHandle start(String name, Worker worker, String task, Assignment budget);
    }

    public record Info(String id, String title, String template, long version, long updated, int tasks, long pending,
                       String preset, Board.Binding binding) {
        public Info(String id, String title, String template, long version, long updated, int tasks, long pending) {
            this(id, title, template, version, updated, tasks, pending, "", null);
        }
    }
    private record RecordKey(String template, String preset, Board.Binding binding) {}
    public record View(Board board, Map<String, String> variables, Map<String, ?> projections, List<String> reworkable) {
        public View(Board board, Map<String, String> variables, Map<String, ?> projections) {
            this(board, variables, projections, List.of());
        }
        public View(Board board, Map<String, String> variables) { this(board, variables, Map.of()); }
    }
    public record Command(String commandId, long expectedVersion, String type, JsonNode input) {
        public Command {
            Names.check(commandId);
            Assignment.text(type, 32);
            if (input == null || !input.isObject() || expectedVersion < 1) throw new IllegalArgumentException("命令格式错误");
        }
    }

    private final BoardLibrary library;
    private final BoardStore store;
    private final Dispatcher dispatcher;
    private final Map<String, BoardRoom> rooms = new ConcurrentHashMap<>();
    private final Map<RecordKey, BoardRoom> records = new HashMap<>();
    private boolean closed;

    public BoardService(BoardLibrary library, BoardStore store, Dispatcher dispatcher) throws IOException {
        this.library = Objects.requireNonNull(library);
        this.store = Objects.requireNonNull(store);
        this.dispatcher = Objects.requireNonNull(dispatcher);
        for (var entry : store.load()) {
            var room = new BoardRoom(library, store, dispatcher, entry);
            rooms.put(entry.board().id, room);
            var b = entry.board();
            if (b.binding != null && records.putIfAbsent(new RecordKey(b.template, b.preset, b.binding), room) != null)
                throw new IOException("Duplicate board binding for the same record and preset");
        }
    }

    public BoardLibrary.Library catalog() { return library.catalog(); }

    /** Plan against a detached snapshot. Passing no id previews a fresh blank board without creating it. */
    private static String defaultTeamTitle(String goal) {
        String line = Assignment.text(goal, 2000).lines().findFirst().orElseThrow();
        return line.substring(0, line.offsetByCodePoints(0, Math.min(36, line.codePointCount(0, line.length()))));
    }

    public TeamPlan plan(String id, String goal, String record) {
        return plan(id, goal, record, "local", null);
    }

    public TeamPlan plan(String id, String goal, String record, String engine, String outline) {
        return plan(id, goal, record, engine, outline, null);
    }

    public TeamPlan plan(String id, String goal, String record, String engine, String outline, String preset) {
        if (id != null && preset != null) throw new IllegalArgumentException("已有工作区不能更改业务预设");
        Board candidate;
        if (id == null) {
            candidate = new Board();
            candidate.id = "preview";
            candidate.title = defaultTeamTitle(goal);
            candidate.template = "blank";
            candidate.preset = Objects.requireNonNullElse(preset, "");
            candidate.binding = requirePreset(candidate.template, candidate.preset);
            candidate.version = 1;
            library.initialize(candidate);
        } else {
            candidate = get(id).board().copy();
        }
        if (record != null) Assignment.text(record, 256);
        if (candidate.binding != null && !candidate.binding.recordId().equals(record))
            throw new IllegalArgumentException("业务记录与预设不匹配");
        var builder = new TeamPlan.Builder(catalog(), candidate, goal, record);
        if (outline == null) library.plan(builder);
        else builder.outline(outline);
        var plan = builder.build(id, engine, new AssignmentRules(library));
        var payload = Json.parse(Json.write(Map.of("steps", plan.steps(), "start", false)));
        new BoardCommands(library).apply(candidate, "assignTeam", payload);
        return plan;
    }

    public Map<String, List<BoardLibrary.Preset>> presets() { return library.presets(); }

    public View create(String id, String title, String template) {
        return create(id, title, template, "");
    }

    public Board.Binding requirePreset(String template, String preset) {
        if ("".equals(preset)) return null;
        var match = presets().getOrDefault(template, List.of()).stream()
                .filter(option -> option.id().equals(preset)).findFirst()
                .orElseThrow(() -> new IllegalArgumentException("当前工作区不支持该业务记录"));
        return match.binding();
    }

    public synchronized View create(String id, String title, String template, String preset) {
        if (closed) throw new IllegalStateException("协作服务已关闭");
        Names.check(template);
        var binding = requirePreset(template, preset);
        var existing = rooms.get(Names.check(id));
        if (existing != null) {
            var view = existing.view();
            if (!Objects.equals(view.board.title, title) || !Objects.equals(view.board.template, template)
                    || !Objects.equals(view.board.preset, preset) || !Objects.equals(view.board.binding, binding)) {
                throw new IllegalStateException("工作区标识已存在");
            }
            return view;
        }
        var key = new RecordKey(template, preset, binding);
        if (binding != null && records.containsKey(key)) return records.get(key).view();
        var board = new Board();
        board.binding = binding;
        board.id = id;
        board.title = Assignment.text(title, 80);
        board.template = template;
        board.preset = preset;
        library.initialize(board);
        var room = new BoardRoom(library, store, dispatcher, new BoardStore.Entry(board, Map.of()));
        rooms.put(id, room);
        if (binding != null) records.put(key, room);
        return room.view();
    }

    private BoardRoom room(String id) {
        var room = rooms.get(id);
        if (room == null) throw new NoSuchElementException("工作区不存在");
        return room;
    }

    public List<Info> list() {
        return rooms.values().stream().map(BoardRoom::info)
                .sorted(Comparator.comparingLong(Info::updated).reversed()).toList();
    }

    public View get(String id) { return room(id).view(); }
    public ReworkPlan impact(String boardId, String task) {
        return ReworkPlan.inspect(get(boardId).board(), Names.check(task), library);
    }

    public View execute(String id, Command command) { return room(id).execute(command); }
    public long awaitVersion(String id, long after, long timeoutMillis) throws InterruptedException {
        return room(id).awaitVersion(after, timeoutMillis);
    }

    @Override public synchronized void close() {
        closed = true;
        rooms.values().forEach(BoardRoom::close);
    }
}
