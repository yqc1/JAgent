package dev.jagent.team.board;

import dev.jagent.core.Worker;

import java.util.*;

/** Host-supplied catalog and execution factory. An agent receives only scoped input and a bound mailbox. */
public interface BoardLibrary {
    record Role(String id, String label, String specialty, String avatar, List<String> models,
                List<String> tools, List<String> skills, List<String> defaultTools,
                List<String> defaultSkills, String prompt) {}
    record Capability(String id, String label, String description, String risk) {
        public boolean sensitive() { return Set.of("WRITE", "EXECUTE", "EXTERNAL").contains(risk); }
    }
    record Skill(String id, String label, String version, String description, List<String> requires) {}
    record Library(List<Role> roles, List<Capability> tools, List<Skill> skills, Map<String, String> contexts) {
        public Role role(String id) {
            return roles.stream().filter(r -> r.id.equals(id)).findFirst()
                    .orElseThrow(() -> new IllegalArgumentException("角色不可用"));
        }

        public Capability tool(String id) {
            return tools.stream().filter(r -> r.id.equals(id)).findFirst()
                    .orElseThrow(() -> new IllegalArgumentException("工具不可用"));
        }

        public Skill skill(String id) {
            return skills.stream().filter(r -> r.id.equals(id)).findFirst()
                    .orElseThrow(() -> new IllegalArgumentException("技能不可用"));
        }
    }

    /** Scoped data is also available to business code without parsing the model's formatted input. */
    record Work(String id, Assignment spec, String resolved, String input, List<String> peers,
                Map<String, String> variables, Map<String, String> context) {
        public Work {
            peers = List.copyOf(peers);
            variables = Map.copyOf(variables);
            context = Map.copyOf(context);
        }

        public Work(String id, Assignment spec, String resolved, String input, List<String> peers,
                    Map<String, String> variables) {
            this(id, spec, resolved, input, peers, variables, Map.of());
        }
    }

    interface Mailbox {
        List<Board.Post> receive();
        void send(String recipient, String text, String replyTo);
        String askOwner(String question) throws Exception;
        String askPeer(String recipient, String question) throws Exception;
    }

    /** Creation choices and read-only business views belong to the host, not to the command payload. */
    record Preset(String id, String label, String suggestedTitle) {
        public Preset(String id, String label) { this(id, label, ""); }
    }
    default Map<String, List<Preset>> presets() { return Map.of(); }
    default Map<String, ?> projections(Board snapshot) { return Map.of(); }

    /** Supply domain-specific work and dependencies. No dispatch or external writes during planning. */
    default void plan(TeamPlan.Builder plan) { plan.recommend(); }

    Library catalog();
    Worker worker(Work work, Mailbox mailbox);

    /** Trusted context lookups are performed by the host, never copied from a client preview. */
    default String context(Board board, String id) { return catalog().contexts().get(id); }

    default Map<String, String> variables(Board board) {
        return Map.of("workspace", board.title);
    }

    default void initialize(Board board) {
        if (!"blank".equals(board.template)) throw new IllegalArgumentException("未知工作区模板");
    }

    /** Extension commands can only change the candidate snapshot. Do not run external side effects here. */
    default void command(Board board, String type, com.fasterxml.jackson.databind.JsonNode input) {
        throw new IllegalArgumentException("未知命令");
    }

    /** Read-only policy hook. Returning true means this operation is repeatable with the retained inputs. */
    default boolean allowsRework(Board snapshot, Board.Task task) { return false; }

    default void afterChange(Board board) {}
}
