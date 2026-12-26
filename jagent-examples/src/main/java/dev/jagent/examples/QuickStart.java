package dev.jagent.examples;

import dev.jagent.core.*;
import dev.jagent.team.*;
import dev.jagent.testing.*;
import dev.jagent.tools.*;

import java.util.Map;

/** Run this class in an IDE. No credentials or external services required. */
public final class QuickStart {
    public static class Orders {
        @Action(value = "Look up an order by ID", risk = Tool.Risk.READ)
        public String status(@Arg("id") String id) {
            return Map.of("A100", "shipped").getOrDefault(id, "unknown");
        }
    }

    public static RunResult example() {
        var model = new ScriptedModel()
                .call("order", "status", "{\"id\":\"A100\"}")
                .then(r -> Model.Reply.text("A100: " + r.messages().getLast().text()));

        var assistant = Agent.builder().name("orders").model(model)
                .tools(Actions.from(new Orders())).build();

        var team = Team.builder().name("support")
                .node("order", assistant)
                .node("policy", (task, context) -> "Contact support within 30 days.")
                .node("reply", (task, context) -> task, (task, answers) ->
                        answers.get("order") + "\n" + answers.get("policy"), "order", "policy")
                .build();
        var probe = new RunProbe();
        var result = team.run("Where is order A100?", RunOptions.defaults().onEvent(probe));
        model.verify();
        probe.called("status", 1).finished("support/reply");
        return result;
    }

    public static void main(String[] args) {
        System.out.println(example().requireText());
    }
}
