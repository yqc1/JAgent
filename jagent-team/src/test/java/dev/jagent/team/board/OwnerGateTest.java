package dev.jagent.team.board;

import dev.jagent.core.*;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;
import static org.junit.jupiter.api.Assertions.*;

@Timeout(10)
class OwnerGateTest {
    private static final class Host implements BoardLibrary {
        Duration ttl = Duration.ofDays(2);
        String version = "v1";
        final AtomicInteger runs = new AtomicInteger();

        @Override public Library catalog() {
            return new Library(List.of(new Role("check","Check","","",List.of("java"),List.of(),List.of(),
                    List.of(),List.of(),"Read")),List.of(),List.of(),Map.of());
        }
        @Override public OwnerGate ownerGate(Board board, Board.Task task) {
            return new OwnerGate(version, "Select a route", List.of("A","B"),ttl);
        }
        @Override public Worker worker(Work work, Mailbox box) {
            runs.incrementAndGet();
            return (task, ctx) -> "done";
        }
    }

    private final Host host = new Host();
    private BoardService service() throws Exception {
        var service = new BoardService(host,BoardStore.memory(),(n,w,t,b) -> w.start(t));
        var board = service.create("case1","Review","blank").board();
        var spec = new Assignment("Check","Review","check","java",List.of(),List.of(),"Read",List.of(),
                List.of(),"team",List.of(),"none","summary",0,1,"pause");
        var added = send(service,board.version,"assign",Map.of("spec",spec));
        send(service,added.version,"accept",Map.of("task","T-01"));
        return service;
    }

    private static Board send(BoardService s,long version,String type,Map<String,?> input) {
        return s.execute("case1",new BoardService.Command(UUID.randomUUID().toString(),version,type,
                Json.parse(Json.write(input)))).board();
    }

    private static Map<String,String> answer(String id,String text) {
        return Map.of("kind","reply","to","T-01","quote",id,"text",text);
    }

    @Test void onlyOneTabCanDecideAndDispatch() throws Exception {
        try (var s=service(); var pool=Executors.newVirtualThreadPerTaskExecutor()) {
            var b=s.get("case1").board();
            var q=b.task("T-01").pendingQuestion;
            assertTrue(q.durable());
            assertEquals(0,host.runs.get());
            var start=new CountDownLatch(1);
            var jobs=new ArrayList<Future<Boolean>>();
            for (var choice:q.choices()) jobs.add(pool.submit(()-> {
                start.await();
                try {
                    send(s,b.version,"post",answer(q.id(),choice));
                    return true;
                } catch (IllegalStateException stale) { return false; }
            }));
            start.countDown();
            assertNotEquals(jobs.getFirst().get(),jobs.getLast().get());
            assertEquals(1,host.runs.get());
            assertNull(s.get("case1").board().task("T-01").pendingQuestion);
        }
    }

    @Test void expiredQuestionCannotMutateTheNextAttempt() throws Exception {
        host.ttl=Duration.ofMillis(350);
        try (var s=service()) {
            var before=s.get("case1").board();
            var old=before.task("T-01").pendingQuestion.id();
            host.ttl=Duration.ofHours(1);
            while(s.awaitVersion("case1",before.version,1000)==before.version) { /* wait for expiry */ }
            var expired=s.get("case1").board();
            assertTrue(expired.task("T-01").is("failed"));
            assertNull(expired.task("T-01").pendingQuestion);
            var retry=send(s,expired.version,"retry",Map.of("task","T-01"));
            var current=retry.task("T-01").pendingQuestion.id();
            assertNotEquals(old,current);
            assertThrows(IllegalStateException.class,()->send(s,retry.version,"post",answer(old,"A")));
            assertThrows(IllegalArgumentException.class,()->send(s,retry.version,"post",answer(current,"C")));
            assertEquals(0,host.runs.get());
            assertEquals(retry.version,s.get("case1").board().version);
            send(s,retry.version,"post",answer(current,"B"));
            assertEquals(1,host.runs.get());
        }
    }

    @Test void changingAnExternalRevisionInvalidatesTheQuestion() throws Exception {
        try(var s=service()) {
            var b=s.get("case1").board();
            var q=b.task("T-01").pendingQuestion;
            host.version="v2";
            assertThrows(IllegalStateException.class,()->send(s,b.version,"post",answer(q.id(),"A")));
            assertEquals(0,host.runs.get());
            assertNull(s.get("case1").board().task("T-01").decision);
        }
    }

    @Test void emptyOrAmbiguousAnswersAreRejected() {
        assertThrows(IllegalArgumentException.class,()->new OwnerGate("x","q",List.of("A","A ")));
        assertThrows(IllegalArgumentException.class,()->new OwnerGate("x","q",List.of()));
        assertThrows(IllegalArgumentException.class,()->new OwnerGate("x","q",List.of("A"),Duration.ZERO));
    }
}
