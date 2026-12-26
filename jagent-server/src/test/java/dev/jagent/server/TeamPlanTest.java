package dev.jagent.server;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.jagent.core.*;
import dev.jagent.team.board.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(15)
class TeamPlanTest {
    static ObjectNode input(TeamPlan plan, boolean start) {
        return (ObjectNode) Json.parse(Json.write(Map.of("steps", plan.steps(), "start", start)));
    }
    static BoardService.Command command(String id, TeamPlan plan, JsonNode input) {
        return new BoardService.Command(id, plan.expectedVersion(), "assignTeam", input);
    }

    @Test void previewIsReadOnlyAndADeliberateCommitIsAtomicAndIdempotent() throws Exception {
        try (var app = Application.offline(new MemorySessions())) {
            var backend = app.backend();
            var service = backend.collaboration();
            var proposal = backend.plan(null, "检查仓库库存与在途采购并给出补货建议", null, null);
            assertEquals(5, proposal.steps().size());
            assertTrue(service.list().isEmpty());
            assertTrue(backend.runs().isEmpty());
            assertEquals(List.of("T-01", "T-02", "T-03"), proposal.steps().get(3).spec().deps());
            assertTrue(proposal.steps().stream().allMatch(s -> s.spec().channel().equals("limited")));
            var board = service.create("a", "warehouse", "blank");
            assertEquals(board.board().version, proposal.expectedVersion());
            var write = input(proposal,true);
            ((ObjectNode)write.at("/steps/4/spec")).putArray("tools").add("write");
            assertThrows(IllegalArgumentException.class, () -> service.execute("a",command("unsafe",proposal,write)));
            assertTrue(service.get("a").board().tasks.isEmpty());
            assertTrue(backend.runs().isEmpty());
            var stale = input(proposal,false);
            ((ObjectNode)stale.at("/steps/1/skillVersions")).put("forecast", "old");
            assertThrows(IllegalStateException.class, () -> service.execute("a",command("stale",proposal,stale)));
            var cycle = input(proposal,true);
            ((ObjectNode)cycle.at("/steps/0/spec")).putArray("deps").add("T-05");
            assertThrows(IllegalArgumentException.class, () -> service.execute("a",command("cycle",proposal,cycle)));
            assertEquals(1,service.get("a").board().version);
            var commit = command("submit",proposal,input(proposal,false));
            assertEquals(5,service.execute("a",commit).board().tasks.size());
            assertEquals(5,service.execute("a",commit).board().tasks.size());
            assertTrue(service.get("a").board().tasks.stream().allMatch(t->t.is("queued")));
            assertThrows(IllegalStateException.class,()->service.execute("a",command("new",proposal,input(proposal,true))));
            var follow = backend.plan("a","分析销量",null,null);
            assertEquals("T-06",follow.steps().getFirst().id());
            assertEquals(List.of("T-07"),follow.steps().getFirst().spec().recipients());
            var view = service.execute("a",command("follow",follow,input(follow,true)));
            while (!view.board().task("T-07").is("review","failed")) {
                service.awaitVersion("a",view.board().version,300);
                view=service.get("a");
            }
            assertTrue(view.board().task("T-07").is("review"));
            assertTrue(view.board().task("T-06").is("done"));
            assertEquals(2,backend.runs().size());
        }
    }

    @Test void countsAreCheckedBeforeDispatchAndOutsideNumbersAreIgnored() throws Exception {
        assertEquals(2, TeamPlan.requestedSteps("严格分两步，核对 10 笔申请"));
        assertEquals(5, TeamPlan.requestedSteps("拆分为5项任务"));
        assertEquals(4, TeamPlan.requestedSteps("split into 4 tasks"));
        assertEquals(0, TeamPlan.requestedSteps("核对两张单据，3 位同事协作，5 天内完成"));
        assertThrows(IllegalArgumentException.class, () -> TeamPlan.requestedSteps("分七步"));
        assertThrows(IllegalArgumentException.class, () -> TeamPlan.requestedSteps("分三步，严格两步"));
        try (var app = Application.offline(new MemorySessions())) {
            var backend = app.backend();
            assertThrows(TeamPlan.StepCountMismatch.class,
                    () -> backend.plan(null, "分两步核对在途采购及补货", null, null));
            var ref = new dev.jagent.business.OperationPanel.Reference("support", "JA-1047");
            var support = backend.plan(null, "分两步核对售后", ref, null);
            assertEquals(List.of("care", "triage"), support.steps().stream().map(step -> step.spec().agent()).toList());
            assertThrows(IllegalArgumentException.class, () -> backend.plan(null, "核对 JA-1046", ref, null));
            assertTrue(backend.runs().isEmpty());
            assertTrue(backend.collaboration().list().isEmpty());
        }
    }

    @Test void modelReceivesOnlyTheGoalAndRoleDirectoryAndCannotGrantItselfPermissions() throws Exception {
        var attempts=new AtomicInteger();
        Model boundary=(req,out)->{
            assertTrue(req.tools().isEmpty());
            assertEquals(1,req.messages().size());
            var args=Json.parse(req.messages().getFirst().text());
            assertEquals(2,args.size());
            assertEquals("写总结",args.get("goal").asText());
            assertFalse(req.system().contains("PRIVATE-INSTRUCTION"));
            var response="""
                    {"steps":[{"role":"audit","title":"核对","focus":"检查事实","after":[]},
                    {"role":"report","title":"写总结","focus":"整理建议","after":[1]}]}
                    """;
            return Model.Reply.text(switch(attempts.getAndIncrement()) {
                case 0 -> response;
                case 1 -> response.replace("audit","unknown");
                case 2 -> response.replace("[1]", "[2]");
                case 3 -> response.replace("\"after\":[]", "\"tools\":[\"unsafe\"],\"after\":[]");
                default -> response.replace("[1]", "[]");
            });
        };
        var unsafe=Tool.of(new Tool.Spec("unsafe","private tool",Json.object(),Tool.Risk.WRITE),
                (args,c)->{throw new AssertionError("Unexpected write");});
        var workers=Map.of("audit",(Worker)Agent.builder().model(boundary).instructions("PRIVATE-INSTRUCTION").tools(unsafe).build(),
                "report",Agent.builder().model(boundary).build());
        try(var backend=new Backend(workers,new MemorySessions(),RunOptions.defaults())
                .library(new ConfiguredLibrary(workers,null,Map.of("registered",boundary)))) {
            assertThrows(IllegalArgumentException.class,()->backend.plan(null,"写总结",null,"unauthorized"));
            var local=backend.plan(null,"写总结",null,null);
            assertEquals(0,attempts.get());
            assertFalse(local.steps().isEmpty());
            var proposal=backend.plan(null,"写总结",null,"registered");
            assertEquals(2,proposal.steps().size());
            assertTrue(proposal.steps().stream().noneMatch(s->s.spec().tools().contains("unsafe")));
            assertEquals(1,backend.runs().getFirst().usage().modelCalls());
            for(int i=0;i<4;i++)assertThrows(IllegalArgumentException.class,()->backend.plan(null,"写总结",null,"registered"));
            assertEquals(5,attempts.get());
            assertTrue(backend.collaboration().list().isEmpty());
        }
    }
}
