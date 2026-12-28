package dev.jagent.server;

import dev.jagent.core.*;
import dev.jagent.business.Catalog;
import dev.jagent.business.OperationPanel;
import dev.jagent.models.Models;
import dev.jagent.team.*;
import dev.jagent.tools.*;
import dev.jagent.mcp.McpClient;

import java.io.IOException;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;
import java.util.function.Consumer;

/** Trusted local deployment manifest. Secrets are referenced by environment-variable names. */
public record AppConfig(String workspace, String sessionDirectory, String skills, String policy,
                        Map<String, ModelSpec> models, Map<String, Role> agents, Map<String, Graph> teams,
                        Map<String, List<String>> commands, Map<String, List<String>> mcp, Budget limits,
                        Map<String, Panel> panels, Desktop desktop) {
    /** Only the trusted host can bind an account directory and installed binaries. */
    public record Desktop(String directory, String git, String bash, String powershell) {}

    public AppConfig(String workspace, String sessionDirectory, String skills, String policy,
                     Map<String, ModelSpec> models, Map<String, Role> agents, Map<String, Graph> teams,
                     Map<String, List<String>> commands, Map<String, List<String>> mcp, Budget limits,
                     Map<String, Panel> panels) {
        this(workspace, sessionDirectory, skills, policy, models, agents, teams, commands, mcp, limits, panels, null);
    }

    public record Panel(String title, String description, List<Input> fields, List<Binding> actions,
                        Map<String, String> nodeLabels) {}
    public record Input(String id, String label, OperationPanel.Kind kind, Boolean required, List<String> choices, String hint) {}
    public record Binding(String id, String label, String worker) {}
    public record ModelSpec(String provider, String model, String endpoint, String apiKeyEnv, Boolean stream,
                            Double temperature, Integer maxTokens, Boolean thinking) {
        public ModelSpec(String provider, String model, String endpoint, String apiKeyEnv, Boolean stream) {
            this(provider, model, endpoint, apiKeyEnv, stream, null, null, null);
        }
    }
    public record Role(String model, String instructions, List<String> tools, List<String> delegates,
                       Boolean skills, Integer maxSteps, List<String> allowedModels, List<String> mcpServers,
                       Boolean allowRework, Boolean autoTeam) {
        public Role(String model, String instructions, List<String> tools, List<String> delegates,
                    Boolean skills, Integer maxSteps, List<String> allowedModels, List<String> mcpServers,
                    Boolean allowRework) {
            this(model, instructions, tools, delegates, skills, maxSteps, allowedModels, mcpServers, allowRework, false);
        }

        public Role(String model, String instructions, List<String> tools, List<String> delegates,
                    Boolean skills, Integer maxSteps, List<String> allowedModels, List<String> mcpServers) {
            this(model, instructions, tools, delegates, skills, maxSteps, allowedModels, mcpServers, false);
        }

        public Role(String model, String instructions, List<String> tools, List<String> delegates,
                    Boolean skills, Integer maxSteps, List<String> allowedModels) {
            this(model, instructions, tools, delegates, skills, maxSteps, allowedModels, List.of());
        }

        public Role(String model, String instructions, List<String> tools, List<String> delegates,
                    Boolean skills, Integer maxSteps) {
            this(model, instructions, tools, delegates, skills, maxSteps, List.of());
        }

        /** The first entry is the role default. Extra choices require explicit host authorization. */
        List<String> choices() {
            var choices = new LinkedHashSet<String>();
            choices.add(Names.check(model));
            for (var id : or(allowedModels, List.<String>of())) choices.add(Names.check(id));
            return List.copyOf(choices);
        }
    }
    public record Graph(List<Node> nodes, Integer parallelism, Team.FailureMode failureMode) {}
    public record Node(String id, String agent, List<String> after) {}
    public record Budget(Integer modelCalls, Integer toolCalls, Integer depth, Integer parallelModels,
                         Long tokens, Integer toolResultChars, Integer seconds) {
        Limits resolve() {
            var base = Limits.defaults();
            return new Limits(or(modelCalls, base.modelCalls()), or(toolCalls, base.toolCalls()),
                    or(depth, base.depth()), or(parallelModels, base.parallelModels()), or(tokens, base.tokens()),
                    or(toolResultChars, base.toolResultChars()), Duration.ofSeconds(or(seconds, 300)));
        }
    }

    private static <T> T or(T value, T fallback) { return Objects.requireNonNullElse(value, fallback); }

    public static AppConfig load(Path path) throws IOException {
        var root = Json.parse(Files.readString(path));
        if (!root.isObject()) throw new IllegalArgumentException("Configuration must be a JSON object");
        return Json.convert(root, AppConfig.class);
    }

    public static AppConfig environment() {
        var env = System.getenv();
        String model = env.get("JAGENT_MODEL");
        if (model == null || model.isBlank()) {
            throw new IllegalArgumentException("Set JAGENT_MODEL or provide --config. Use demo for offline mode.");
        }
        var spec = new ModelSpec(env.getOrDefault("JAGENT_PROVIDER", "openai"), model, env.get("JAGENT_ENDPOINT"),
                env.containsKey("JAGENT_API_KEY") ? "JAGENT_API_KEY" : null, true);
        return new AppConfig(null, null, null, "readOnly", Map.of("default", spec),
                Map.of("assistant", new Role("default", "You are a helpful assistant.", null, null, false, 16)),
                null, null, null, null, null);
    }

    public SessionStore sessions(Path base) throws IOException {
        return sessionDirectory == null ? new MemorySessions() : new FileSessions(base.resolve(sessionDirectory));
    }

    public RunOptions options() {
        var decision = switch (or(policy, "readOnly")) {
            case "readOnly" -> Policy.readOnly();
            case "confirmChanges" -> Policy.confirmChanges();
            default -> throw new IllegalArgumentException("Unknown policy. Use readOnly or confirmChanges");
        };
        Policy scoped = desktop == null ? decision : (path, tool, args) ->
                EmployeeDirectory.MANAGEMENT.contains(tool.name()) && !"assistant".equals(path)
                        ? Policy.Decision.DENY : decision.decide(path, tool, args);
        return RunOptions.defaults().withPolicy(scoped).withLimits(limits == null ? Limits.defaults() : limits.resolve());
    }

    void installPanels(Catalog.Builder catalog, Map<String, Worker> workers) {
        if (panels == null) return;
        panels.forEach((id, spec) -> {
            var panel = OperationPanel.builder(id, spec.title()).description(or(spec.description(), ""));
            for (var field : or(spec.fields(), List.<Input>of())) {
                panel.field(new OperationPanel.Field(field.id(), field.label(), or(field.kind(), OperationPanel.Kind.TEXT),
                        or(field.required(), true), or(field.choices(), List.of()), field.hint()));
            }
            for (var action : or(spec.actions(), List.<Binding>of())) {
                var target = workers.get(action.worker());
                if (target == null) throw new IllegalArgumentException("Unknown panel worker " + action.worker());
                if (target instanceof Team team && spec.actions().size() == 1) panel.flow(team.graph());
                panel.agent(action.id(), action.label(), target);
            }
            if (spec.nodeLabels() != null) panel.nodeLabels(spec.nodeLabels());
            catalog.panel(panel.build());
        });
    }

    EmployeeDirectory directory(Path base) throws IOException {
        if (desktop == null) return null;
        if (workspace == null || desktop.directory() == null || desktop.directory().isBlank())
            throw new IllegalArgumentException("The desktop requires an explicit folder and an employee directory");
        return new EmployeeDirectory(base.resolve(desktop.directory()), base.resolve(workspace));
    }

    private static Path program(String path) { return path == null ? null : Path.of(path); }

    Map<String, Worker> assemble(Path base, Consumer<McpClient> own, Map<String, Model> available,
                                 EmployeeDirectory directory) throws Exception {
        if (models == null || agents == null || agents.isEmpty()) throw new IllegalArgumentException("Specify models and agents");
        models.forEach((name, spec) -> {
            String key = spec.apiKeyEnv() == null ? null : System.getenv(spec.apiKeyEnv());
            if (spec.apiKeyEnv() != null && (key == null || key.isBlank())) {
                throw new IllegalArgumentException("Missing environment variable " + spec.apiKeyEnv());
            }
            if ((spec.endpoint() == null || spec.endpoint().isBlank()) && (key == null || key.isBlank())) {
                throw new IllegalArgumentException("Provide apiKeyEnv for cloud models");
            }
            available.put(Names.check(name), Models.create(or(spec.provider(), "openai"),
                    spec.model(), spec.endpoint(), key, or(spec.stream(), true),
                    spec.temperature(), spec.maxTokens(), spec.thinking()));
        });
        var tools = new LinkedHashMap<String, Tool>();
        Path cwd = workspace == null ? base : base.resolve(workspace).toRealPath();
        if (workspace != null) {
            if (sessionDirectory != null && base.resolve(sessionDirectory).toAbsolutePath().normalize().startsWith(cwd)) {
                throw new IllegalArgumentException("Store session files outside the tool workspace");
            }
            new Workspace(cwd).tools().forEach(t -> tools.put(t.spec().name(), t));
        }
        if (desktop != null) {
            var local = new LocalEnvironment(cwd, program(desktop.git()), program(desktop.bash()), program(desktop.powershell()));
            local.tools().forEach(t -> tools.put(t.spec().name(), t));
            directory.tools().forEach(t -> tools.put(t.spec().name(), t));
        }
        if (commands != null && !commands.isEmpty()) {
            if (workspace == null) throw new IllegalArgumentException("Commands need an explicit workspace");
            tools.put("run_command", Commands.named(cwd, commands, Duration.ofSeconds(60)));
        }
        var skillIndex = skills == null ? null : Skills.from(base.resolve(skills));
        var servers = new LinkedHashMap<String, McpClient>();
        if (mcp != null) {
            for (var entry : mcp.entrySet()) {
                var client = McpClient.start(entry.getKey(), entry.getValue(), cwd);
                own.accept(client);
                servers.put(entry.getKey(), client);
                for (var tool : client.tools()) {
                    if (tools.putIfAbsent(tool.spec().name(), tool) != null) throw new IllegalArgumentException("Duplicate tool");
                }
            }
        }
        var result = new LinkedHashMap<String, Worker>();
        var remaining = new LinkedHashMap<>(agents);
        while (!remaining.isEmpty()) {
            int before = remaining.size();
            for (var it = remaining.entrySet().iterator(); it.hasNext();) {
                var entry = it.next();
                String id = Names.check(entry.getKey());
                Role role = entry.getValue();
                List<String> delegates = or(role.delegates(), List.of());
                if (!result.keySet().containsAll(delegates)) continue;
                Model model = available.get(role.model());
                if (model == null || !available.keySet().containsAll(role.choices()))
                    throw new IllegalArgumentException("Unknown model for " + id);
                var builder = Agent.builder().name(id).model(model).instructions(or(role.instructions(), ""))
                        .maxSteps(or(role.maxSteps(), 16));
                for (String name : or(role.tools(), List.<String>of())) {
                    if (!tools.containsKey(name)) throw new IllegalArgumentException("Unknown tool " + name);
                    if (desktop != null && !"assistant".equals(id) && EmployeeDirectory.MANAGEMENT.contains(name))
                        throw new IllegalArgumentException("Only the main agent can manage employees");
                    builder.tools(tools.get(name));
                }
                // A server-wide grant is opt-in. Never infer ownership from a tool-name prefix.
                for (String name : or(role.mcpServers(), List.<String>of())) {
                    var server = servers.get(name);
                    if (server == null || server.tools().isEmpty())
                        throw new IllegalArgumentException("Unknown or empty MCP server " + name);
                    builder.plugin(server);
                }
                if (or(role.skills(), false)) {
                    if (skillIndex == null) throw new IllegalArgumentException("Missing skills directory");
                    builder.plugin(skillIndex);
                }
                for (String name : delegates) {
                    builder.tools(Delegation.to(name, "Delegate to " + name + ". " + or(agents.get(name).instructions(), ""),
                            result.get(name)));
                }
                result.put(id, builder.build());
                it.remove();
            }
            if (remaining.size() == before) throw new IllegalArgumentException("Missing or cyclic delegation: " + remaining.keySet());
        }
        if (teams != null) teams.forEach((name, graph) -> {
            var builder = Team.builder().name(name).parallelism(or(graph.parallelism(), 4))
                    .failureMode(or(graph.failureMode(), Team.FailureMode.FAIL_FAST));
            for (var node : or(graph.nodes(), List.<Node>of())) {
                if (!agents.containsKey(node.agent())) throw new IllegalArgumentException("Missing agent " + node.agent());
                builder.node(node.id(), result.get(node.agent()), or(node.after(), List.<String>of()).toArray(String[]::new));
            }
            if (result.putIfAbsent(name, builder.build()) != null) throw new IllegalArgumentException("Duplicate worker " + name);
        });
        return result;
    }
}
