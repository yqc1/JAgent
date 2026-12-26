package dev.jagent.testing;

import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class TestingTest {
    @Test void replayVerifiesEachRequestAndToolResult() {
        var model = new ScriptedModel().call("1", "answer", "{}").then(request ->
                Model.Reply.text(request.messages().getLast().text()));
        var tape = new ModelTape(model);
        var tool = Tool.of(new Tool.Spec("answer", "fake", Json.object(), Tool.Risk.READ), (a, c) -> "42");
        var probe = new RunProbe();
        var result = Agent.builder().model(tape).tools(tool).build().run("question", RunOptions.defaults().onEvent(probe));
        assertEquals("42", result.requireText());
        model.verify();
        probe.called("answer", 1).called("write", 0).finished("agent");
        var replay = Agent.builder().model(tape.replay()).tools(tool).build();
        assertEquals("42", replay.run("question").requireText());
        assertEquals(RunResult.Status.FAILED, replay.run("other").status());
        assertEquals(2, model.requests().size());
    }
}
