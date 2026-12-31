package dev.jagent.server;

import dev.jagent.core.*;
import dev.jagent.business.*;
import dev.jagent.mcp.McpClient;
import dev.jagent.knowledge.KnowledgeSpace;
import dev.jagent.server.samples.EvidenceReview;
import dev.jagent.server.samples.StockReview;
import dev.jagent.team.review.ReviewLibrary;

import java.nio.file.Path;
import java.util.*;

/** Owns the processes created by one manifest and releases them on startup failure or shutdown. */
public final class Application implements AutoCloseable {
    private final List<McpClient> clients = new ArrayList<>();
    private Backend backend;

    private Application() {}

    public static Application offline(SessionStore store) {
        var app = new Application();
        var support = new AfterSales();
        var catalog = Catalog.builder().workers(Demo.workers()).install(support).install(new Inventory())
                .actions(new PurchaseRequests()).build();
        app.backend = new Backend(catalog, store, RunOptions.defaults().withPolicy(Policy.confirmChanges()))
                .profile(new Backend.Profile("demo", "北辰零售", List.of()))
                .library(new ReviewLibrary(new RetailLibrary(support),
                        EvidenceReview.create(() -> false), StockReview.create()));
        return app;
    }

    public static Application open(Path config) throws Exception {
        return config == null ? open(AppConfig.environment(), Path.of("").toRealPath())
                : open(AppConfig.load(config), config.toRealPath().getParent());
    }

    public static Application open(AppConfig config, Path base, AgentModule... modules) throws Exception {
        var app = new Application();
        try {
            var options = config.options();
            var available = new LinkedHashMap<String, Model>();
            var directory = config.directory(base);
            var workers = config.assemble(base, app.clients::add, available, directory);
            var builder = Catalog.builder().workers(workers);
            config.installPanels(builder, workers);
            for (var module : modules) builder.install(module);
            var catalog = builder.build();
            var bindings = new TreeMap<>(config.models()).entrySet().stream()
                    .map(entry -> new Backend.ModelInfo(entry.getKey(),
                            Objects.requireNonNullElse(entry.getValue().provider(), "openai"), entry.getValue().model()))
                    .toList();
            app.backend = new Backend(catalog, config.sessions(base), options)
                    .profile(new Backend.Profile("configured", "", bindings))
                    .library(new ConfiguredLibrary(catalog.workers(), config, available))
                    .directory(directory);
            if (directory != null) {
                var desktop = config.desktop();
                Path git = desktop.git() == null ? null : Path.of(desktop.git());
                var destinations = new HashMap<String,String>();
                config.models().forEach((alias, spec) -> destinations.put(alias, Json.write(List.of(
                        Objects.toString(spec.provider(),"openai"), Objects.toString(spec.model(),""),
                        Objects.toString(spec.endpoint(),"")))));
                app.backend.knowledge(new KnowledgeSpace(base.resolve(desktop.directory()),
                        base.resolve(config.workspace()), git, available, () -> {
                    var people = new LinkedHashMap<String,String>();
                    for (var employee : directory.read().entries())
                        if (employee.active()) people.put(employee.id(),Json.write(employee));
                    return people;
                }, destinations));
            }
            return app;
        } catch (Exception e) {
            app.close();
            throw e;
        }
    }

    public Backend backend() { return backend; }

    @Override public void close() {
        if (backend != null) backend.close();
        clients.forEach(McpClient::close);
    }
}
