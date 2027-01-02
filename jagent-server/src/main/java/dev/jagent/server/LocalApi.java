package dev.jagent.server;

import com.fasterxml.jackson.databind.JsonNode;
import com.sun.net.httpserver.*;
import dev.jagent.business.OperationPanel;
import dev.jagent.core.*;
import dev.jagent.team.AutoTeam;
import dev.jagent.team.board.BoardService;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

/** Authenticated loopback-only HTTP API. Ownership of the backend remains with the caller. */
public final class LocalApi implements AutoCloseable {
    private static final int BODY_LIMIT = 512 * 1024;
    private final HttpServer server;
    private final Backend backend;
    private final byte[] authorization;
    private final byte[] desktopAuthority;
    private final ExecutorService executor = Executors.newVirtualThreadPerTaskExecutor();

    public LocalApi(Backend backend, int port, String token) throws IOException {
        this(backend, port, token, null);
    }

    LocalApi(Backend backend, int port, String token, String authority) throws IOException {
        if (authority != null && (authority.isBlank() || authority.length() < 32 || authority.equals(token)))
            throw new IllegalArgumentException("Invalid desktop authority");
        this.desktopAuthority = authority == null ? null : authority.getBytes(StandardCharsets.UTF_8);
        if (token == null || token.length() < 24 || token.isBlank()) throw new IllegalArgumentException("Use a long API token");
        this.backend = Objects.requireNonNull(backend);
        this.authorization = ("Bearer " + token).getBytes(StandardCharsets.UTF_8);
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 32);
        server.createContext("/", this::handle);
        server.setExecutor(executor);
    }

    public void start() { server.start(); }
    public int port() { return server.getAddress().getPort(); }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            var headers = exchange.getResponseHeaders();
            headers.set("Cache-Control", "no-store");
            headers.set("X-Content-Type-Options", "nosniff");
            String token = exchange.getRequestHeaders().getFirst("Authorization");
            if (token == null || !MessageDigest.isEqual(authorization, token.getBytes(StandardCharsets.UTF_8))) {
                reply(exchange, 401, Map.of("error", "Unauthorized"));
                return;
            }
            try {
                route(exchange);
            } catch (OperationPanel.FieldError e) {
                reply(exchange, 422, Map.of("error", e.getMessage(), "field", e.field()));
            } catch (NoSuchElementException e) {
                error(exchange, 404, "Not found");
            } catch (IllegalArgumentException e) {
                error(exchange, 400, "Invalid request");
            } catch (IllegalStateException e) {
                error(exchange, 409, e.getMessage());
            } catch (InterruptedException e) {
                Thread.currentThread().interrupt();
            } catch (Exception e) {
                error(exchange, 500, "Request failed");
            }
        }
    }

    private boolean desktopAuthorized(HttpExchange x) {
        var proof = x.getRequestHeaders().getFirst("X-JAgent-Desktop-Grant");
        return proof != null && desktopAuthority != null &&
                MessageDigest.isEqual(desktopAuthority, proof.getBytes(StandardCharsets.UTF_8));
    }

    private void route(HttpExchange x) throws Exception {
        String verb = x.getRequestMethod();
        String path = x.getRequestURI().getRawPath();
        if (!path.startsWith("/v1/") || path.contains("%") || path.contains("//")) throw new NoSuchElementException();
        var parts = path.substring(4).split("/", -1);
        if (parts.length == 2 && "knowledge".equals(parts[0]) && verb.equals("POST")) {
            if (!desktopAuthorized(x)) { error(x,403,"此操作需要当前桌面账号授权"); return; }
            try {
                reply(x,200,backend.knowledge().execute(Names.check(parts[1]),body(x)));
            } catch (java.nio.file.NoSuchFileException e) {
                error(x,404,"工作区文件不存在，请核对相对路径");
            } catch (java.sql.SQLException e) {
                error(x,409,"知识数据读写失败，请检查磁盘空间、文件格式和占用情况");
            } catch (InterruptedException e) {
                error(x,409,"操作已取消");
                Thread.currentThread().interrupt();
            }
            return;
        }
        if ("POST".equals(verb) && "/v1/plans".equals(path)) {
            var request = body(x);
            try {
                var plan = backend.plan(request.hasNonNull("boardId") ? required(request, "boardId") : null,
                        required(request, "goal"), recordReference(request),
                        request.hasNonNull("model") ? required(request, "model") : null,
                        request.hasNonNull("preset") ? required(request, "preset") : null);
                reply(x, 200, plan);
            } catch (IllegalArgumentException e) {
                error(x, 400, e.getCause()==null && e.getMessage()!=null && e.getMessage().length()<=200
                        ? e.getMessage() : "请核对单号、可用角色和目标");
            }
            return;
        }
        if (path.equals("/v1/employee-directory")) {
            var directory = backend.directory();
            if (verb.equals("GET")) reply(x, 200, directory.read());
            else if (verb.equals("POST")) reply(x, 200, directory.save(EmployeeDirectory.parse(body(x))));
            else throw new NoSuchElementException();
            return;
        }
        if (parts[0].equals("boards")) {
            boards(x, backend.collaboration(), parts, verb, backend.planners());
            return;
        }
        if (verb.equals("GET")) {
            switch (path) {
                case "/v1/health" -> {
                    reply(x, 200, Map.of("status", "ok", "api", "v1", "java", Runtime.version().feature(),
                            "port", port(), "backend", backend.profile()));
                    return;
                }
                case "/v1/panels" -> { reply(x, 200, backend.panels()); return; }
                case "/v1/workers" -> { reply(x, 200, backend.workers()); return; }
                case "/v1/runs" -> { reply(x, 200, backend.runs()); return; }
                case "/v1/sessions" -> { reply(x, 200, backend.sessions()); return; }
                case "/v1/session-summaries" -> { reply(x, 200, backend.sessionSummaries()); return; }
            }
        }
        if (verb.equals("POST") && path.equals("/v1/runs")) {
            var body = body(x);
            var worker = required(body, "worker");
            var session = body.hasNonNull("session") ? required(body, "session") : null;
            var model = body.has("model") ? required(body, "model") : null;
            var reference = recordReference(body);
            if (body.has("autoTeam") && !body.get("autoTeam").isBoolean())
                throw new IllegalArgumentException("Use boolean autoTeam");
            var access = DesktopAccess.ASK;
            if (body.has("desktopAccess") || body.has("webEmployees") || body.has("knowledge") || body.has("vision")) {
                if (!desktopAuthorized(x))
                    throw new IllegalArgumentException("Desktop authorization required");
                if (body.has("desktopAccess")) access = DesktopAccess.parse(required(body, "desktopAccess"));
            }
            if (body.has("knowledge") && (!worker.equals("assistant") || reference != null || body.has("employees")
                    || body.has("webEmployees") || body.path("autoTeam").asBoolean()))
                throw new IllegalArgumentException("Use one scoped knowledge turn");
            if (body.has("vision") && (!worker.equals("assistant") || body.has("record") || body.has("knowledge")
                    || body.has("employees") || body.has("webEmployees") || body.path("autoTeam").asBoolean()))
                throw new IllegalArgumentException("Use one scoped vision turn");
            var handle = body.has("vision")
                    ? backend.submitVision(required(body, "task"), session, model, body.get("vision"))
                    : body.has("knowledge")
                    ? backend.submitKnowledge(required(body,"task"),session,model,access,body.get("knowledge"))
                    : backend.submit(worker, required(body, "task"), session, model, reference,
                    body.path("autoTeam").booleanValue(), employees(body), access,
                    DesktopCollaboration.WebProfile.parse(body.get("webEmployees")));
            x.getResponseHeaders().set("Location", "/v1/runs/" + handle.id());
            reply(x, 202, Map.of("id", handle.id()));
            return;
        }
        if (parts.length < 2) throw new NoSuchElementException();
        String id = Names.check(parts[1]);
        switch (parts[0]) {
            case "panels" -> {
                if (verb.equals("GET") && parts.length == 2) {
                    reply(x, 200, backend.panel(id));
                    return;
                }
                if (verb.equals("POST") && parts.length == 4 && parts[2].equals("actions")) {
                    var body = body(x);
                    var inputs = dev.jagent.business.OperationPanel.fields(body.path("fields"));
                    var session = body.hasNonNull("session") ? required(body, "session") : null;
                    var handle = backend.act(id, Names.check(parts[3]), inputs, session);
                    x.getResponseHeaders().set("Location", "/v1/runs/" + handle.id());
                    reply(x, 202, Map.of("id", handle.id()));
                    return;
                }
            }
            case "runs" -> {
                var handle = backend.handle(id);
                if (verb.equals("GET") && parts.length == 2) {
                    var info = backend.info(id);
                    var response = new LinkedHashMap<String, Object>();
                    response.put("run", info);
                    response.put("result", handle.result().orElse(null));
                    reply(x, 200, response);
                    return;
                }
                if (verb.equals("GET") && parts.length == 3 && parts[2].equals("events")) {
                    events(x, handle);
                    return;
                }
                if (verb.equals("POST") && parts.length == 3 && parts[2].equals("cancel")) {
                    if (!handle.cancel()) throw new IllegalStateException("Run already stopped");
                    reply(x, 202, Map.of("cancelled", true));
                    return;
                }
                if (verb.equals("POST") && parts.length == 4 && parts[2].equals("approvals")) {
                    var decision = body(x).path("allow");
                    if (!decision.isBoolean()) throw new IllegalArgumentException("Use boolean allow");
                    if (!handle.approve(parts[3], decision.booleanValue())) throw new IllegalStateException("Approval expired");
                    reply(x, 200, Map.of("accepted", true));
                    return;
                }
            }
            case "sessions" -> {
                if (verb.equals("GET") && parts.length == 2) {
                    reply(x, 200, backend.session(id));
                    return;
                }
                if (verb.equals("DELETE") && parts.length == 2) {
                    backend.delete(id);
                    reply(x, 200, Map.of("deleted", true));
                    return;
                }
                if (verb.equals("POST") && parts.length == 3 && parts[2].equals("fork")) {
                    String destination = required(body(x), "destination");
                    backend.fork(id, destination);
                    reply(x, 201, Map.of("session", destination));
                    return;
                }
            }
        }
        throw new NoSuchElementException();
    }

    private static List<AutoTeam.Employee> employees(JsonNode body) {
        if (!body.has("employees")) return List.of();
        var rows = body.get("employees");
        if (!rows.isArray() || rows.isEmpty() || rows.size() > 4)
            throw new IllegalArgumentException("Use 1-4 approved employees");
        var result = new ArrayList<AutoTeam.Employee>();
        for (var row : rows) {
            if (!row.isObject() || row.size() != 3)
                throw new IllegalArgumentException("Only id, name and brief are allowed");
            result.add(new AutoTeam.Employee(required(row, "id"), required(row, "name"), required(row, "brief")));
        }
        return List.copyOf(result);
    }

    private static OperationPanel.Reference recordReference(JsonNode body) {
        var ref = body.path("record");
        return body.hasNonNull("record")
                ? new OperationPanel.Reference(required(ref, "panelId"), required(ref, "recordId")) : null;
    }

    private static void boards(HttpExchange x, BoardService service, String[] path, String method, List<String> planners)
            throws IOException, InterruptedException {
        try {
            if (path.length == 1) {
                if (method.equals("GET")) {
                    reply(x, 200, Map.of("boards", service.list(), "library", service.catalog(), "presets", service.presets(), "planners", planners));
                    return;
                }
                if (method.equals("POST")) {
                    var in = body(x);
                    reply(x, 201, service.create(required(in, "id"), required(in, "title"), required(in, "template"),
                            in.has("preset") ? required(in, "preset") : ""));
                    return;
                }
            } else {
                var id = Names.check(path[1]);
                if (method.equals("GET") && path.length == 2) {
                    reply(x, 200, service.get(id));
                    return;
                }
                if (method.equals("GET") && path.length == 5 && path[2].equals("tasks") && path[4].equals("impact")) {
                    reply(x, 200, service.impact(id, path[3]));
                    return;
                }
                if (method.equals("POST") && path.length == 3 && path[2].equals("commands")) {
                    var raw = body(x);
                    if (!raw.path("expectedVersion").isIntegralNumber()) throw new IllegalArgumentException("缺少工作区版本");
                    reply(x, 200, service.execute(id, new BoardService.Command(
                            required(raw, "commandId"), raw.get("expectedVersion").longValue(), required(raw, "type"), raw.path("input"))));
                    return;
                }
                if (method.equals("GET") && path.length == 3 && path[2].equals("events")) {
                    boardEvents(x, service, id);
                    return;
                }
            }
            throw new NoSuchElementException();
        } catch (IllegalArgumentException e) {
            error(x, 400, e.getCause() == null && e.getMessage() != null ? e.getMessage() : "指派参数无效，请检查必填项和权限");
        }
    }

    // Notifications carry only a revision. A reconnect always recovers from the authoritative snapshot.
    private static void boardEvents(HttpExchange x, BoardService service, String id)
            throws IOException, InterruptedException {
        String last = x.getRequestHeaders().getFirst("Last-Event-ID");
        long cursor = last == null ? 0 : Long.parseLong(last);
        if (cursor < 0) throw new IllegalArgumentException("Invalid cursor");
        service.awaitVersion(id, cursor, 0);
        x.getResponseHeaders().set("Content-Type", "text/event-stream; charset=utf-8");
        x.sendResponseHeaders(200, 0);
        var output = new BufferedWriter(new OutputStreamWriter(x.getResponseBody(), StandardCharsets.UTF_8));
        while (true) {
            long next = service.awaitVersion(id, cursor, 10000);
            if (next == cursor) output.write(": keep-alive\n\n");
            else output.write("id: " + next + "\nevent: board\ndata: {\"version\":" + next + "}\n\n");
            cursor = next;
            output.flush();
        }
    }

    private static String required(JsonNode body, String field) {
        if (!body.path(field).isTextual()) throw new IllegalArgumentException("Missing " + field);
        return body.get(field).asText();
    }

    private static JsonNode body(HttpExchange x) throws IOException {
        var bytes = x.getRequestBody().readNBytes(BODY_LIMIT + 1);
        if (bytes.length > BODY_LIMIT) throw new IllegalArgumentException("Body too long");
        var value = Json.parse(new String(bytes, StandardCharsets.UTF_8));
        if (!value.isObject()) throw new IllegalArgumentException("Expected object");
        return value;
    }

    private static void events(HttpExchange x, RunHandle handle) throws IOException, InterruptedException {
        String last = x.getRequestHeaders().getFirst("Last-Event-ID");
        long cursor = last == null ? 0 : Long.parseLong(last);
        if (cursor < 0) throw new IllegalArgumentException("Invalid cursor");
        x.getResponseHeaders().set("Content-Type", "text/event-stream; charset=utf-8");
        x.sendResponseHeaders(200, 0);
        var output = new BufferedWriter(new OutputStreamWriter(x.getResponseBody(), StandardCharsets.UTF_8));
        while (true) {
            var batch = handle.eventsAfter(cursor, Duration.ofSeconds(10));
            if (batch.isEmpty()) {
                if (handle.done()) return;
                output.write(": keep-alive\n\n");
            } else {
                if (batch.getFirst().sequence() > cursor + 1) {
                    output.write("event: gap\ndata: " + Json.write(Map.of("first", batch.getFirst().sequence())) + "\n\n");
                }
                for (var event : batch) {
                    cursor = event.sequence();
                    output.write("id: " + cursor + "\nevent: " + event.type() + "\ndata: " + Json.write(event) + "\n\n");
                }
            }
            output.flush();
            if (!batch.isEmpty() && batch.getLast().type() == RunEvent.Type.RUN_FINISHED) return;
        }
    }

    private static void error(HttpExchange x, int status, String message) throws IOException {
        if (x.getResponseCode() == -1) reply(x, status, Map.of("error", message));
    }

    private static void reply(HttpExchange x, int status, Object value) throws IOException {
        var bytes = Json.write(value).getBytes(StandardCharsets.UTF_8);
        x.getResponseHeaders().set("Content-Type", "application/json; charset=utf-8");
        x.sendResponseHeaders(status, bytes.length);
        x.getResponseBody().write(bytes);
    }

    @Override public void close() {
        server.stop(0);
        executor.shutdownNow();
    }
}
