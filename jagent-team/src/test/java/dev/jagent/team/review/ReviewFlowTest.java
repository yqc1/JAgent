package dev.jagent.team.review;

import dev.jagent.core.Json;
import dev.jagent.team.board.*;
import dev.jagent.team.review.ReviewFlow.*;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

@Timeout(12)
class ReviewFlowTest {
    private final AtomicInteger ticket = new AtomicInteger(1);
    private final AtomicInteger notice = new AtomicInteger(1);

    private ReviewFlow flow() {
        return ReviewFlow.forRecord("shipping", "Warehouse", "orders", "SO-01")
                .check(new Check("dispatch", "Dispatch", "Read ticket", "read_ticket", b -> ticket.toString(),
                        version -> new Fact("A", "Ticket", "A"+version, "Ticket version "+version)))
                .check(new Check("receiving", "Receiving", "Read notice", "read_notice", b -> notice.toString(),
                        version -> new Fact("B", "Notice", "B"+version, "Notice version "+version)))
                .whenValuesDisagree("destination","Which dock?")
                .summarize("summary","Summary","Choose dock", (facts,value) ->
                        new Proposal("One field",List.of(new Change("dock","Dock","",value))));
    }

    private BoardService.Command command(Board b, String type, Object input) {
        return new BoardService.Command(UUID.randomUUID().toString(),b.version,type,Json.parse(Json.write(input)));
    }

    private Board waitFor(BoardService service,String state) throws Exception {
        for (int n=0; n<50; n++) {
            var b=service.get("desk").board();
            if (b.task("T-03").is(state)) return b;
            service.awaitVersion(b.id,b.version,100);
        }
        throw new AssertionError("Timed out waiting for "+state);
    }
    private Board start(BoardService service) throws Exception {
        var b=service.create("desk","Warehouse","blank","shipping").board();
        var plan=service.plan("desk","Check order","SO-01");
        service.execute(b.id,command(b,"assignTeam",Map.of("steps",plan.steps(),"start",true)));
        return waitFor(service,"waiting");
    }
    private BoardService.Command retry(Board b,ReworkPlan plan){
        return command(b,"rework",Map.of("task",plan.root(),"rerun",plan.rerun(),"feedback","Recheck"));
    }
    private BoardService.Command answer(Board b,String question,String text){
        return command(b,"post",Map.of("kind","reply","to","T-03","quote",question,"text",text));
    }

    @Test void bothChangedSourcesInvalidateAnOpenQuestionAndItsOriginalPreview() throws Exception {
        try(var w=new ReviewWorkspace(BoardStore.memory(),flow())) {
            var service=w.boards();
            var b=start(service);
            var old=b.task("T-03").pendingQuestion.id();
            ticket.incrementAndGet();
            assertThrows(IllegalStateException.class,()->service.execute(b.id,answer(b,old,"A1")));
            var firstPlan=service.impact(b.id,"T-01");
            assertEquals(List.of("T-01","T-03"),firstPlan.rerun().stream().map(ReworkPlan.Delivery::task).toList());
            assertNull(firstPlan.rerun().getLast().file());
            assertEquals(0,firstPlan.rerun().getLast().version());
            notice.incrementAndGet();
            assertThrows(IllegalStateException.class,()->service.execute(b.id,retry(b,firstPlan)));
            var nextPlan=service.impact(b.id,"T-01");
            assertTrue(nextPlan.retained().isEmpty());
            assertEquals(3,nextPlan.rerun().size());
            service.execute(b.id,retry(b,nextPlan));
            var next=waitFor(service,"waiting");
            var prompt=next.task("T-03").pendingQuestion;
            assertEquals(List.of("A2","B2"),prompt.choices());
            assertNotEquals(prompt.id(),old);
            assertThrows(IllegalArgumentException.class,()->service.execute(b.id,answer(next,prompt.id(),"A1")));
            service.execute(next.id,answer(next,prompt.id(),"B2"));
            var report=waitFor(service,"review");
            assertEquals("B2",report.data.get("destination"));
            assertEquals(5,report.files.size());
        }
    }

    @Test void newEvidenceAfterAnAnswerRequiresAnotherDecisionAndKeepsUnchangedReads() throws Exception {
        try(var w=new ReviewWorkspace(BoardStore.memory(),flow())) {
            var s=w.boards();
            var b=start(s);
            s.execute(b.id,answer(b,b.task("T-03").pendingQuestion.id(),"A1"));
            var ready=waitFor(s,"review");
            notice.incrementAndGet();
            assertThrows(IllegalStateException.class,()->s.execute(b.id,command(ready,"review",
                    Map.of("task","T-03","file",ready.task("T-03").output,"verdict","pass"))));
            s.execute(b.id,retry(ready,s.impact(b.id,"T-02")));
            var again=waitFor(s,"waiting");
            assertNull(again.task("T-03").decision);
            assertFalse(again.data.containsKey("destination"));
            assertEquals(ready.task("T-01").output,again.task("T-01").output);
            assertEquals(List.of("A1","B2"),again.task("T-03").pendingQuestion.choices());
            assertEquals(2,again.messages.stream().filter(m->m.kind().equals("question")).count());
        }
    }
}
