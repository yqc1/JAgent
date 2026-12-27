package dev.jagent.examples;

import dev.jagent.server.samples.StockReview;

import dev.jagent.business.OperationPanel;
import dev.jagent.team.board.*;
import dev.jagent.team.review.ReviewProjection;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import java.util.*;
import static dev.jagent.examples.ReviewTour.*;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(15)
class StockReviewTest {
    private static final String STOCK = "stock-case";

    private static BoardService.View report(BoardService service) throws Exception {
        for (int i=0; i<50; i++) {
            var view=service.get(STOCK);
            var last=view.board().task("T-03");
            if (last.is("review")) return view;
            assertFalse(last.is("failed"),last.summary);
            service.awaitVersion(STOCK,view.board().version,100);
        }
        throw new AssertionError("Expected stock review");
    }

    static ReviewProjection review(BoardService.View view) {
        return (ReviewProjection) view.projections().get("review");
    }

    @Test void delayChangesOnlyTheAffectedInputsAndInvalidatesTheApproval() throws Exception {
        try(var backend=TravelDesk.open()) {
            var service=backend.collaboration();
            var ref=new OperationPanel.Reference("stock",StockReview.RECORD);
            var plan=backend.plan(null,"核对库存",ref,null,StockReview.PRESET);
            assertThrows(IllegalArgumentException.class,()->backend.plan(null,"核对库存",
                    new OperationPanel.Reference("travel","BX-1043"),null,StockReview.PRESET));
            var created=service.create(STOCK,"补货复核","blank",StockReview.PRESET);
            service.execute(STOCK,command("begin",created.board().version,"assignTeam",Map.of("steps",plan.steps(),"start",true)));
            var first=report(service);
            assertEquals("70",review(first).changes().getFirst().after());
            assertEquals(List.of(),review(first).staleTasks());
            var prior=first.board().task("T-03").output;
            var oldPlan=service.impact(STOCK,"T-02");
            var changed=service.execute(STOCK,command("delay",first.board().version,"host.delay",Map.of()));
            assertEquals(List.of("T-02"),review(changed).staleTasks());
            var oldApproval=Map.of("task","T-03","file",prior,"verdict","pass");
            assertThrows(IllegalStateException.class,()->service.execute(STOCK,command("outdated",changed.board().version,"review",oldApproval)));
            assertThrows(IllegalStateException.class,()->service.execute(STOCK,retry(oldPlan)));
            assertThrows(IllegalStateException.class,()->service.impact(STOCK,"T-03"));
            assertThrows(IllegalStateException.class,()->service.impact(STOCK,"T-01"));
            var impact=service.impact(STOCK,"T-02");
            service.execute(STOCK,retry(impact));
            var next=report(service);
            var result=review(next);
            assertEquals("70",result.changes().getFirst().previous());
            assertEquals("94",result.changes().getFirst().after());
            assertEquals("PO-208@2",result.sources().getLast().revision());
            assertEquals(List.of("T-01"),result.retained());
            assertEquals(List.of("T-02","T-03"),result.recomputed());
            assertEquals(List.of(),result.staleTasks());
            assertEquals(first.board().task("T-01").output,next.board().task("T-01").output);
            assertThrows(IllegalStateException.class,()->service.execute(STOCK,command("stale",next.board().version,"review",oldApproval)));
            var approved=service.execute(STOCK,command("accept",next.board().version,"review", Map.of(
                    "task","T-03","file",next.board().task("T-03").output,"verdict","pass")));
            assertEquals("done",approved.board().task("T-03").status);
            assertEquals(5,backend.runs().size());
            assertEquals("70",backend.panel("stock").items().getFirst().values().get("quantity"));
            assertTrue(backend.runs().stream().allMatch(r->r.usage().modelCalls()==0));
        }
    }
}
