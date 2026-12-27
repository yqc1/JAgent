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
    record Preset(String id, String label, String suggestedTitle, Board.Binding binding, List<String> roles) {
        public Preset { roles = List.copyOf(roles); }
        public Preset(String id, String label, String suggestedTitle, Board.Binding binding) {
            this(id, label, suggestedTitle, binding, List.of());
        }
        public Preset(String id, String label, String suggestedTitle) { this(id, label, suggestedTitle, null); }
        public Preset(String id, String label) { this(id, label, ""); }
    }
    default Map<String, List<Preset>> presets() { return Map.of(); }
    default Map<String, ?> projections(Board snapshot) { return Map.of(); }

    /** Display label for a successful source. Data dependencies still receive the full artifact. */
    default String deliverySummary(Board board, Board.Task task, String text) { return text; }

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

    /**
     * Optional durable checkpoint before dispatch. Must be side-effect free. Recomputed at reply
     * and dispatch so an old decision can never authorize a different source revision.
     */
    default OwnerGate ownerGate(Board board, Board.Task task) { return null; }

    /** Wall-clock budget for a live Mailbox.askOwner call. Peer messages use the execution budget. */
    default java.time.Duration ownerWaitTimeout() { return java.time.Duration.ofDays(3); }

    /** Read-only policy hook. Returning true means this operation is repeatable with the retained inputs. */
    default boolean allowsRework(Board snapshot, Board.Task task) { return false; }

    /** The host may widen the preview to cover all changed sources of the same decision. */
    default List<String> additionalReworkRoots(Board snapshot, String root) { return List.of(); }

    /** Opt in a not-yet-dispatched checkpoint when its source documents change. */
    default boolean reopensCheckpoint(Board snapshot, Board.Task task) { return false; }

    /** Check external versions that affect retained work, before presenting or committing a rerun. */
    default void validateRework(Board snapshot, ReworkPlan plan) {}

    /** Last read-only domain check before accepting the current delivery under the board lock. */
    default void validateApproval(Board snapshot, Board.Task task) {}

    default void afterChange(Board board) {}
}
