package dev.jagent.examples;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import dev.jagent.server.Backend;
import dev.jagent.server.LocalApi;

import java.io.*;
import java.net.*;
import java.net.http.*;
import java.nio.channels.FileChannel;
import java.nio.file.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.Pattern;

/**
 * Runs the synthetic expense app from one JAR. The browser sees a small same-origin gateway.
 * The independent local API still requires its random bearer token on every call.
 */
public final class Playground implements AutoCloseable {
    private static final String PREFIX = "/api/jagent/";
    private static final String ID = "[A-Za-z0-9_-]{1,64}";
    private static final int MAX = 512 * 1024;
    private static final Pattern GET = Pattern.compile("(?:health|workers|session-summaries|(?:sessions|panels)(?:/"
            + ID + ")?|(?:boards|runs)(?:/" + ID + "(?:/events|/tasks/" + ID + "/impact)?)?)");
    private static final Pattern POST = Pattern.compile("(?:plans|runs|boards|boards/" + ID + "/commands|sessions/" + ID
            + "/fork|panels/" + ID + "/actions/" + ID + "|runs/" + ID + "/(?:cancel|approvals/" + ID + "))");
    private static final Pattern STATIC = Pattern.compile("/assets/[a-zA-Z0-9_-]+[.](?:js|css|png|webp|svg)");
    private static final Map<String, String> TYPES = Map.of("html","text/html; charset=utf-8",
            "css","text/css; charset=utf-8","js","text/javascript; charset=utf-8",
            "svg","image/svg+xml","webp","image/webp","png","image/png");

    private final Backend backend;
    private final LocalApi api;
    private final String token;
    private final String origin;
    private final HttpServer web;
    private final ExecutorService pool = Executors.newVirtualThreadPerTaskExecutor();
    private final HttpClient client = HttpClient.newBuilder().proxy(HttpClient.Builder.NO_PROXY)
            .version(HttpClient.Version.HTTP_1_1).followRedirects(HttpClient.Redirect.NEVER).build();

    Playground(int port) throws IOException { this(port, null); }

    private Playground(int port, Path state) throws IOException {
        token = UUID.randomUUID().toString() + UUID.randomUUID();
        backend = state == null ? TravelDesk.open() : TravelDesk.open(state);
        web = HttpServer.create(new InetSocketAddress("127.0.0.1", port), 32);
        origin = "http://127.0.0.1:" + web.getAddress().getPort();
        api = new LocalApi(backend, 0, token);
        web.createContext("/", this::handle);
        web.setExecutor(pool);
        api.start();
        web.start();
    }

    public String origin() { return origin; }

    private void handle(HttpExchange exchange) throws IOException {
        try (exchange) {
            var headers = exchange.getResponseHeaders();
            headers.set("Cache-Control", "no-store");
            headers.set("Cross-Origin-Resource-Policy", "same-origin");
            headers.set("X-Content-Type-Options", "nosniff");
            headers.set("Referrer-Policy", "no-referrer");
            headers.set("Content-Security-Policy", "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; "
                    + "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
            var request = exchange.getRequestHeaders();
            String method = exchange.getRequestMethod();
            String path = exchange.getRequestURI().getRawPath();
            String source = request.getFirst("Origin");
            if (!origin.equals("http://" + request.getFirst("Host")) || source != null && !origin.equals(source)) {
                exchange.sendResponseHeaders(403, -1);
                return;
            }
            if (path.startsWith(PREFIX)) {
                String site = request.getFirst("Sec-Fetch-Site");
                if ((site != null && !site.equals("same-origin") && !site.equals("none"))
                        || method.equals("POST") && !origin.equals(source)) {
                    exchange.sendResponseHeaders(403, -1);
                    return;
                }
                proxy(exchange, path.substring(PREFIX.length()));
                return;
            }
            if (method.equals("GET") && (path.equals("/") || path.equals("/index.html") || STATIC.matcher(path).matches())) {
                if (path.equals("/")) path = "/index.html";
                try (var bytes = Playground.class.getResourceAsStream("/playground" + path)) {
                    if (bytes != null) {
                        headers.set("Content-Type", TYPES.get(path.substring(path.lastIndexOf('.') + 1)));
                        exchange.sendResponseHeaders(200, 0);
                        bytes.transferTo(exchange.getResponseBody());
                        return;
                    }
                }
            }
            exchange.sendResponseHeaders(404, -1);
        }
    }

    private void proxy(HttpExchange exchange, String path) throws IOException {
        String method = exchange.getRequestMethod();
        if (!(method.equals("GET") && GET.matcher(path).matches() || method.equals("POST") && POST.matcher(path).matches())) {
            exchange.sendResponseHeaders(404, -1);
            return;
        }
        var target = URI.create("http://127.0.0.1:" + api.port() + "/v1/" + path);
        var request = HttpRequest.newBuilder(target).header("Authorization", "Bearer " + token);
        if (method.equals("POST")) {
            String type = exchange.getRequestHeaders().getFirst("Content-Type");
            if (type == null || !"application/json".equalsIgnoreCase(type.split(";",2)[0].strip())) {
                exchange.sendResponseHeaders(415, -1);
                return;
            }
            byte[] data = exchange.getRequestBody().readNBytes(MAX + 1);
            if (data.length > MAX) {
                exchange.sendResponseHeaders(413, -1);
                return;
            }
            request.header("Content-Type", "application/json").POST(HttpRequest.BodyPublishers.ofByteArray(data));
        }
        String cursor = exchange.getRequestHeaders().getFirst("Last-Event-ID");
        if (cursor != null) {
            if (!cursor.matches("[0-9]{1,16}")) {
                exchange.sendResponseHeaders(400, -1);
                return;
            }
            request.header("Last-Event-ID", cursor);
        }
        try {
            var response = client.send(request.build(), HttpResponse.BodyHandlers.ofInputStream());
            try (var stream = response.body()) {
                exchange.getResponseHeaders().set("Content-Type", response.headers().firstValue("Content-Type")
                        .orElse("application/json"));
                exchange.sendResponseHeaders(response.statusCode(), 0);
                var output = exchange.getResponseBody();
                byte[] bytes = new byte[8192];
                for (int read; (read=stream.read(bytes)) != -1;) {
                    output.write(bytes,0,read);
                    output.flush();
                }
            }
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        } catch (IOException disconnected) {
            if (exchange.getResponseCode() == -1) exchange.sendResponseHeaders(502,-1);
        }
    }

    private boolean closed;
    @Override public synchronized void close() {
        if (closed) return;
        closed = true;
        web.stop(0);
        pool.shutdownNow();
        api.close();
        backend.close();
        client.shutdownNow();
    }

    public static void main(String[] args) throws Exception {
        System.setOut(new PrintStream(System.out, true, java.nio.charset.StandardCharsets.UTF_8));
        if (Arrays.equals(args, new String[]{"--stock-proof"})) {
            System.out.println(dev.jagent.core.Json.write(ReviewTour.captureStock().get("proof")));
            return;
        }
        if (Arrays.equals(args, new String[]{"--proof", "--json"})) {
            System.out.println(dev.jagent.core.Json.write(ReviewTour.proof()));
            return;
        }
        if (args.length == 1 && args[0].equals("--proof")) {
            ReviewTour.main(new String[0]);
            return;
        }
        if (args.length == 1 && args[0].equals("--help")) {
            System.out.println("java -jar jagent-playground.jar [--port PORT] [--state-dir DIRECTORY]");
            System.out.println("java -jar jagent-playground.jar --proof [--json] | --stock-proof");
            return;
        }
        boolean managed = false;
        int port = 0;
        Path state = null;
        for (int i=0; i < args.length; i++) {
            if (args[i].equals("--managed")) managed = true;
            else if (args[i].equals("--port") && i+1 < args.length) port = Integer.parseInt(args[++i]);
            else if (args[i].equals("--state-dir") && i+1 < args.length && !args[i+1].isBlank()) {
                state = Files.createDirectories(Path.of(args[++i])).toRealPath().resolve(".jagent-state");
                Files.createDirectories(state);
                if (Files.isSymbolicLink(state)) throw new IOException("Use a dedicated local directory");
            } else throw new IllegalArgumentException("Use --help for available options");
        }
        if (Playground.class.getResource("/playground/index.html") == null)
            throw new IllegalStateException("Build jagent-playground.jar first. See docs/playground.md.");
        // Keep the writer lock until the local server and its workers have finished closing.
        try (var channel = state == null ? null : FileChannel.open(state.resolve("playground.lock"),
                StandardOpenOption.CREATE, StandardOpenOption.WRITE, LinkOption.NOFOLLOW_LINKS);
             var lock = channel == null ? null : channel.tryLock()) {
            if (channel != null && lock == null) throw new IOException("This demo workspace is already open");
            serve(port, state, managed);
        }
    }

    private static void serve(int port, Path state, boolean managed) throws Exception {
        try (var example = new Playground(port, state)) {
            System.out.println("JAgent Playground  " + example.origin() + "/");
            System.out.println("Offline demo. Open the URL above. Select BX-1043, then click the blue assistant.");
            System.out.println("本地体验。打开上方网址，选择成都单据，点击右下角水滴，再选「组队复核」。");
            System.out.println(state == null ? "Ctrl+C to stop. Demo changes stay in memory."
                    : "Board checkpoints and travel receipts persist in .jagent-state. Browser drafts are temporary.");
            if (managed) {
                System.in.read();
                return;
            }
            var stopped = new CountDownLatch(1);
            var closed = new CountDownLatch(1);
            Runtime.getRuntime().addShutdownHook(new Thread(() -> {
                stopped.countDown();
                try { closed.await(8, TimeUnit.SECONDS); }
                catch (InterruptedException e) { Thread.currentThread().interrupt(); }
            }));
            try { stopped.await(); }
            finally { example.close(); closed.countDown(); }
        }
    }
}
