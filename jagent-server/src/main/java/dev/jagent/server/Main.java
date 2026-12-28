package dev.jagent.server;

import dev.jagent.core.*;

import java.nio.file.Path;
import java.security.SecureRandom;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CountDownLatch;

/** Thin command-line host. All worker, approval and session operations go through Backend. */
public final class Main {
    private Main() {}

    public static void main(String[] args) {
        if (System.console() == null) {
            System.setOut(new java.io.PrintStream(System.out, true, java.nio.charset.StandardCharsets.UTF_8));
            System.setErr(new java.io.PrintStream(System.err, true, java.nio.charset.StandardCharsets.UTF_8));
        }
        int code;
        try {
            code = launch(args);
        } catch (Exception e) {
            String message = e.getMessage();
            if (message == null || e.getCause() instanceof com.fasterxml.jackson.core.JsonProcessingException) {
                message = "Invalid settings or JSON input";
            }
            System.err.println("JAgent: " + message);
            code = 2;
        }
        if (code != 0) System.exit(code);
    }

    static int launch(String[] args) throws Exception {
        if (args.length == 0 || Set.of("-h", "--help", "help").contains(args[0])) {
            System.out.println("""
                    JAgent | Java 21
                      demo   [--task "Java source"] [--worker review|lead] [--trace] [--json]
                      run    --task "..." [--config file] [--worker name] [--session id] [--trace] [--json]
                      list   [--config file | --demo]
                      panels [--panel id] [--config file | --demo]
                      act    --panel id --action id [--input fields.json] [--config file | --demo] [--trace] [--json]
                      serve  [--config file | --demo] [--port 7071] [--state directory]
                    Environment: JAGENT_MODEL, JAGENT_PROVIDER, JAGENT_ENDPOINT, JAGENT_API_KEY
                    Local API: JAGENT_TOKEN (24+ characters). Omit for an ephemeral random token.
                    """);
            return 0;
        }
        String command = args[0];
        if (!Set.of("demo", "run", "list", "panels", "act", "serve").contains(command)) throw new IllegalArgumentException("Unknown command");
        var flags = parse(args);
        boolean demo = command.equals("demo") || flags.containsKey("--demo");
        Path path = flags.containsKey("--config") ? Path.of(flags.get("--config")) : null;
        if (demo && path != null) throw new IllegalArgumentException("Choose demo or a configuration");
        Path state = flags.containsKey("--state") ? Path.of(flags.get("--state")).toAbsolutePath().normalize() : null;
        if (state != null && path != null) {
            var config = AppConfig.load(path);
            if (config.workspace() != null && java.nio.file.Files.createDirectories(state).toRealPath()
                    .startsWith(path.toRealPath().getParent().resolve(config.workspace()).toRealPath())) {
                throw new IllegalArgumentException("Store board files outside the tool workspace");
            }
        }
        try (var app = demo ? Application.offline(state == null ? new MemorySessions() : new FileSessions(state.resolve("sessions")))
                : Application.open(path)) {
            var backend = app.backend();
            switch (command) {
                case "serve" -> {
                    if (state != null) backend.collaboration(dev.jagent.team.board.BoardStore.directory(state.resolve("boards")));
                    serve(backend, Integer.parseInt(flags.getOrDefault("--port", "7071")), flags.containsKey("--managed"),
                            flags.containsKey("--desktop-grants"));
                }
                case "list" -> System.out.println(Json.write(backend.workers()));
                case "panels" -> System.out.println(Json.write(flags.containsKey("--panel")
                        ? backend.panel(flags.get("--panel")) : backend.panels()));
                default -> {
                    String worker = flags.getOrDefault("--worker", demo ? "review" : "assistant");
                    String task = flags.getOrDefault("--task", demo ? Demo.SAMPLE : "");
                    RunHandle handle;
                    if (command.equals("act")) {
                        var panel = Names.check(flags.get("--panel"));
                        var action = Names.check(flags.get("--action"));
                        var input = flags.get("--input");
                        var fields = input == null ? Map.<String,String>of() : dev.jagent.business.OperationPanel.fields(
                                Json.parse(java.nio.file.Files.readString(Path.of(input))));
                        handle = backend.act(panel, action, fields, flags.get("--session"));
                    } else {
                        handle = backend.submit(worker, task, flags.get("--session"));
                    }
                    var result = watch(handle, flags.containsKey("--trace"));
                    if (flags.containsKey("--json")) System.out.println(Json.write(result));
                    else if (result.status() == RunResult.Status.SUCCEEDED) System.out.println(result.text());
                    else System.err.println(result.status() + ": " + result.error());
                    if (result.status() != RunResult.Status.SUCCEEDED) return 1;
                }
            }
        }
        return 0;
    }

    private static Map<String, String> parse(String[] args) {
        var flags = new HashMap<String, String>();
        for (int i = 1; i < args.length; i++) {
            String name = args[i];
            String value = switch (name) {
                case "--trace", "--json", "--demo", "--managed", "--desktop-grants" -> "true";
                case "--state", "--config", "--worker", "--session", "--port", "--task", "--panel", "--action", "--input" -> {
                    if (++i == args.length) throw new IllegalArgumentException("Missing value for " + name);
                    yield args[i];
                }
                default -> throw new IllegalArgumentException("Unknown option");
            };
            if (flags.putIfAbsent(name, value) != null) throw new IllegalArgumentException("Repeated option " + name);
        }
        return flags;
    }

    private static RunResult watch(RunHandle handle, boolean trace) throws InterruptedException {
        long cursor = 0;
        while (true) {
            var events = handle.eventsAfter(cursor, Duration.ofSeconds(1));
            for (var e : events) {
                cursor = e.sequence();
                if (trace) System.err.printf("%03d  %-32s %s%n", cursor, e.path(), e.type());
                if (e.type() == RunEvent.Type.APPROVAL_REQUESTED) {
                    var approval = (RunHandle.Approval) e.data().get("approval");
                    var console = System.console();
                    boolean allow = console != null && "yes".equalsIgnoreCase(console.readLine(
                            "Allow %s by %s with %s? Type yes to approve: ",
                            approval.tool(), approval.path(), approval.arguments()));
                    handle.approve(approval.id(), allow);
                }
                if (e.type() == RunEvent.Type.RUN_FINISHED) return handle.await();
            }
            if (events.isEmpty() && handle.done()) return handle.await();
        }
    }

    private static void serve(Backend backend, int port, boolean managed, boolean desktopGrants) throws Exception {
        if (desktopGrants && !managed) throw new IllegalArgumentException("Desktop grants require a managed connection");
        var pipe = new java.io.BufferedReader(new java.io.InputStreamReader(
                System.in, java.nio.charset.StandardCharsets.US_ASCII));
        String token = managed ? pipe.readLine() : System.getenv("JAGENT_TOKEN");
        String authority = desktopGrants ? pipe.readLine() : null;
        if (desktopGrants && (authority == null || authority.isBlank()))
            throw new IllegalArgumentException("Missing desktop authority");
        if (managed && (token == null || token.isBlank())) throw new IllegalArgumentException("Missing desktop handshake");
        boolean generated = token == null || token.isBlank();
        if (generated) {
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            token = Base64.getUrlEncoder().withoutPadding().encodeToString(random);
        }
        try (var api = new LocalApi(backend, port, token, authority)) {
            api.start();
            System.out.println("JAgent API http://127.0.0.1:" + api.port() + "/v1");
            if (generated) System.err.println("Local bearer token (keep private): " + token);
            var done = new CountDownLatch(1);
            Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                backend.close();
                done.countDown();
            }));
            if (managed) {
                // A desktop parent's pipe closes even on abnormal exit.
                while (pipe.read() != -1) { }
            } else done.await();
        }
    }
}
