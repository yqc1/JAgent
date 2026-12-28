package dev.jagent.server;

import dev.jagent.core.*;
import dev.jagent.team.board.Board;
import dev.jagent.team.board.BoardLibrary;
import dev.jagent.tools.Skills;
import dev.jagent.tools.LocalEnvironment;
import java.util.*;

/** Projects trusted Java Agent registrations into narrowly scoped board assignments. */
final class ConfiguredLibrary implements BoardLibrary {
    private final Map<String, Agent> agents = new LinkedHashMap<>();
    private final Library library;
    private final Set<String> repeatable = new HashSet<>();
    private final Set<String> autoTeams = new HashSet<>();
    private final Map<String, Model> models;

    ConfiguredLibrary(Map<String, Worker> workers, AppConfig config, Map<String, Model> models) {
        this.models = Map.copyOf(models);
        var tools = new TreeMap<String, Capability>();
        var skills = new TreeMap<String, Skill>();
        var roles = new ArrayList<Role>();
        var portraits = List.of("iris", "flux", "orion", "nova", "lumen", "vega", "echo");
        for (var entry : new TreeMap<>(workers).entrySet()) {
            if (!(entry.getValue() instanceof Agent agent)) continue;
            String id = entry.getKey();
            var role = config == null || config.agents() == null ? null : config.agents().get(id);
            if (role != null && Boolean.TRUE.equals(role.autoTeam())) autoTeams.add(id);
            if (role != null && Boolean.TRUE.equals(role.allowRework())
                    && (role.delegates() == null || role.delegates().isEmpty())) repeatable.add(id);
            var granted = new ArrayList<String>();
            var defaults = new ArrayList<String>();
            var skillIds = new ArrayList<String>();
            for (var spec : agent.tools()) {
                var name = spec.name();
                if (config != null && config.desktop() != null && EmployeeDirectory.MANAGEMENT.contains(name))
                    continue; // Roster management belongs to the main conversation, never board assignments.
                var risk = spec.risk().name();
                if (config != null && !"confirmChanges".equals(config.policy()) && spec.risk() != Tool.Risk.READ) risk = "DENY";
                var previous = tools.putIfAbsent(name, new Capability(name, name, spec.description(), risk));
                if (previous != null && !previous.risk().equals(risk)) throw new IllegalArgumentException("Conflicting tool risk " + name);
                granted.add(name);
                if (risk.equals("READ") || (config != null && config.desktop() != null
                        && !"DENY".equals(risk) && LocalEnvironment.SHARED.contains(name))) defaults.add(name);
                if (name.equals("open_skill")) {
                    var index = agent.resources(name);
                    for (var choice : spec.schema().at("/properties/name/enum")) {
                        var key = choice.asText();
                        skillIds.add(key);
                        var item = index.getOrDefault(key, new Tool.Resource("工作区 SKILL.md", "local"));
                        var skill = new Skill(key, key, item.version(), item.description(), List.of(name));
                        var known = skills.putIfAbsent(key, skill);
                        if (known != null && !known.equals(skill)) {
                            throw new IllegalArgumentException("Conflicting skill definitions " + key);
                        }
                    }
                }
            }
            for (var tool : messagingTools(null)) {
                var name = tool.spec().name();
                if (granted.contains(name)) throw new IllegalArgumentException("Reserved collaboration tool " + name);
                tools.put(name, new Capability(name, name, tool.spec().description(), "READ"));
                granted.add(name);
                defaults.add(name);
            }
            var choices = role == null ? List.of("registered") : role.choices();
            agents.put(id, agent);
            roles.add(new Role(id, id, "工作区 Agent", portraits.get(roles.size() % portraits.size()), choices,
                    List.copyOf(granted), List.copyOf(skillIds), defaults, skillIds,
                    "按任务目标执行，先检查信息是否充分。注明依据和不确定项。"));
        }
        library = new Library(List.copyOf(roles), List.copyOf(tools.values()), List.copyOf(skills.values()), Map.of());
    }

    public Library catalog() { return library; }

    @Override public boolean allowsRework(Board b, Board.Task task) {
        return repeatable.contains(task.spec.agent());
    }

    List<String> planners() {
        return library.roles().stream().flatMap(role -> role.models().stream()).filter(models::containsKey).distinct().toList();
    }

    /** A separate one-shot agent with no inherited tools, instructions, history or business data. */
    Agent planner(String alias, int requiredSteps) {
        if (!planners().contains(alias)) throw new IllegalArgumentException("工作区未授权此规划模型");
        String size = requiredSteps == 0 ? "2 to 4" : "EXACTLY " + requiredSteps;
        return Agent.builder().name("planner").model(models.get(alias)).maxSteps(1).instructions("""
                You plan tasks for a Java application. Never use tools. Return one JSON object only.
                Use the language of the goal. The steps array must have %s entries INCLUDING the final summary. Use an exact role id from roles for each.
                Shape: {"steps":[{"role":"id","title":"title","focus":"scope","after":[]},
                {"role":"id","title":"deliver","focus":"merge the findings","after":[1]}]}.
                after is an array of 1-based earlier step numbers. Independent tasks may run in parallel.
                The final step must gather all other work transitively. No additional keys.
                Titles <= 40 characters. Focus <= 180 characters. Do not request permissions or external writes.
                """.formatted(size)).build();
    }

    boolean permitsAutoTeam(String worker) { return autoTeams.contains(worker); }

    String defaultModel(String worker) {
        return agents.containsKey(worker) ? library.role(worker).models().getFirst() : null;
    }

    /** Clone only for this invocation. A concurrent chat, delegation or board keeps its own binding. */
    Agent bound(String worker, String alias) {
        var agent = agents.get(worker);
        if (agent == null || !library.role(worker).models().contains(alias))
            throw new IllegalArgumentException("当前角色未授权使用此模型");
        if (alias.equals(defaultModel(worker))) return agent;
        return agent.restrictedTo(agent.tools().stream().map(Tool.Spec::name).toList(),
                java.util.function.UnaryOperator.identity()).model(models.get(alias)).build();
    }

    public Worker worker(Work work, Mailbox mailbox) {
        var spec = work.spec();
        var selected = new ArrayList<>(spec.tools());
        var messaging = messagingTools(mailbox).stream().filter(t -> selected.remove(t.spec().name())).toList();
        var agent = bound(spec.agent(), spec.model()).restrictedTo(selected, tool -> Skills.restrict(tool, spec.skills())).tools(messaging)
                .appendInstructions(work.resolved())
                .appendInstructions("当前任务 " + work.id() + "。可直接通信的任务 " + work.peers()
                        + "。交付格式 " + spec.format() + "。");
        if (spec.tools().contains("ask_owner")) agent.appendInstructions("需要人工澄清时调用 ask_owner。");
        if (!spec.skills().isEmpty()) agent.appendInstructions("本次仅启用这些技能 " + spec.skills());
        return agent.build();
    }

    private static List<Tool> messagingTools(Mailbox box) {
        return List.of(
                tool("team_inbox", "读取本任务的消息", List.of(), (args, ctx) -> Json.write(box.receive())),
                tool("team_send", "向允许通信的任务发送消息。to 使用 T-01 这样的任务编号，或 atlas、me",
                        List.of("to", "text"), (args, ctx) -> {
                            box.send(args.path("to").asText(), args.path("text").asText(), null);
                            return "已送达";
                        }),
                tool("team_reply", "回复已收到的消息。quote 是消息编号", List.of("to", "text", "quote"), (args, ctx) -> {
                    box.send(args.path("to").asText(), args.path("text").asText(), args.path("quote").asText());
                    return "已回复";
                }),
                tool("ask_peer", "仅向可通信且可执行的任务提问并等待回复，不能替代审批", List.of("to", "question"),
                        (args, ctx) -> box.askPeer(args.path("to").asText(), args.path("question").asText())),
                tool("ask_owner", "暂停当前任务，等待负责人回答。不能用于审批写操作", List.of("question"),
                        (args, ctx) -> box.askOwner(args.path("question").asText())));
    }

    private static Tool tool(String name, String label, List<String> fields, Tool.Handler handler) {
        var schema = Json.object().put("type", "object").put("additionalProperties", false);
        var props = schema.putObject("properties");
        var required = schema.putArray("required");
        for (var id : fields) {
            props.putObject(id).put("type", "string");
            required.add(id);
        }
        return Tool.of(new Tool.Spec(name, label, schema, Tool.Risk.READ), handler);
    }
}
