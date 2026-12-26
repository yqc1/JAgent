package dev.jagent.examples;

import dev.jagent.business.OperationPanel;
import dev.jagent.core.Json;
import dev.jagent.team.board.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;
import static dev.jagent.examples.ReviewTour.*;

@Timeout(20)
class EvidenceReviewTest {
    @Test void executableConflictReusesOneApprovalAndOneIndependentArtifact() throws Exception {
        try (var backend = TravelDesk.open()) {
            var service = backend.collaboration();
            var ref = new OperationPanel.Reference("travel", "BX-1043");
            var draft = backend.plan(null, GOAL, ref, null, "evidence-review");
            assertEquals(3, draft.steps().size());
            assertTrue(service.list().isEmpty());
            assertTrue(backend.runs().isEmpty());
            assertThrows(IllegalArgumentException.class, () -> backend.plan(null, GOAL,
                    new OperationPanel.Reference("travel", "BX-1042"), null, "evidence-review"));
            var waiting = start(service).board();
            assertTrue(waiting.task("T-01").is("done"));
            assertTrue(waiting.task("T-02").is("done"));
            assertThrows(IllegalStateException.class, () -> service.impact(BOARD, "T-01"));
            assertThrows(IllegalArgumentException.class, () -> decide(service, "Not an approved project"));
            var report = decide(service, "P-204 · 青岚交付");
            var impact = service.impact(BOARD, "T-02");
            assertEquals(List.of("T-02","T-03"),impact.rerun().stream().map(ReworkPlan.Delivery::task).toList());
            assertEquals(List.of("T-01"),impact.retained().stream().map(ReworkPlan.Delivery::task).toList());
            assertEquals(report.board().version, service.get(BOARD).board().version);
            var replay = retry(impact);
            var tampered = replay.input().deepCopy();
            ((com.fasterxml.jackson.databind.node.ArrayNode)tampered.at("/rerun")).remove(1);
            assertThrows(IllegalStateException.class, () -> service.execute(BOARD,
                    new BoardService.Command("tamper", impact.expectedVersion(), "rework", tampered)));
            assertEquals(3,backend.runs().size());
            service.execute(BOARD,replay);
            var after = waitFor(service,"review");
            service.execute(BOARD,replay);
            assertEquals(5,backend.runs().size());
            assertEquals(1,after.board().messages.stream().filter(m->m.kind().equals("question")).count());
            assertEquals(waiting.task("T-01").run,after.board().task("T-01").run);
            assertEquals(waiting.task("T-01").output,after.board().task("T-01").output);
            assertNotEquals(waiting.task("T-02").output,after.board().task("T-02").output);
            assertEquals(5,after.board().files.size());
            assertEquals(2,after.board().file(after.board().task("T-03").output).version());
            assertThrows(IllegalStateException.class,()->service.execute(BOARD,command("stale",impact.expectedVersion(),"rework",replay.input())));
            assertThrows(IllegalStateException.class,()->service.execute(BOARD,command("old",after.board().version,"review",
                    Map.of("file",report.board().task("T-03").output,"task","T-03","verdict","pass"))));
            var approved = accept(service,after);
            assertTrue(approved.board().task("T-03").is("done"));
            assertThrows(IllegalStateException.class,()->service.impact(BOARD,"T-03"));
            assertEquals("待处理",backend.panel("travel").items().get(1).status());
            assertTrue(backend.runs().stream().allMatch(run -> run.usage().modelCalls()==0));
        }
    }

    @Test void allReworkBranchesKeepTheirDeclaredInputs() throws Exception {
        for (int i=1; i<=3;i++) {
            var trace=capture(1,"T-0"+i);
            assertEquals(i==3?4:5,trace.get("runs"));
            var delivered=((BoardService.View)trace.get("approved")).board();
            assertEquals("P-317 · 云帆培训",delivered.data.get("project"));
            var json=Json.parse(delivered.file(delivered.task("T-03").output).text());
            assertEquals("P-317 · 云帆培训",json.path("project").asText());
        }
    }
}
