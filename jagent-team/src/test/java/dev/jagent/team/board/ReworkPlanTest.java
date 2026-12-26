package dev.jagent.team.board;

import dev.jagent.core.*;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class ReworkPlanTest {
    private static final class Catalog implements BoardLibrary {
        boolean enabled;
        String risk = "READ";
        String skill = "1";
        @Override public boolean allowsRework(Board board, Board.Task task) { return enabled; }
        @Override public Library catalog() {
            return new Library(List.of(new Role("audit", "Audit", "", "", List.of("local"),
                    List.of("read"),List.of("check"),List.of("read"),List.of("check"),"Inspect the document.")),
                    List.of(new Capability("read","Read input","",risk)),
                    List.of(new Skill("check","Find evidence",skill,"",List.of("read"))), Map.of());
        }
        @Override public Worker worker(Work work, Mailbox box) { throw new AssertionError("Preview cannot dispatch"); }
    }
    private final Catalog host = new Catalog();
    private Board fixture(){
        var b = new Board();
        b.id="example"; b.title="Branch"; b.template="blank"; b.version=3;
        var plan = new TeamPlan.Builder(host.catalog(),b,"Check a document",null);
        var a = plan.add("audit","A","read",List.of(),false);
        var b1 = plan.add("audit","B","repeat",List.of(a),false);
        var b2 = plan.add("audit","C","compute",List.of(a),false);
        plan.add("audit","D","merge",List.of(b1,b2),true);
        plan.add("audit","E","unrelated",List.of(),false);
        var request=plan.build(b.id,"local",new AssignmentRules(host));
        new BoardCommands(host).apply(b,"assignTeam",Json.parse(Json.write(Map.of("steps",request.steps(),"start",true))));
        for(var t:b.tasks){
            b.publish(t,t.id+".json","result");
            t.status="done";
        }
        return b;
    }

    @Test void diamondHasOneJoinAndLeavesSiblingIntact(){
        var board=fixture();
        host.enabled=true;
        var plan=ReworkPlan.inspect(board,"T-01",host);
        assertEquals(List.of("T-01","T-02","T-03","T-04"),plan.rerun().stream().map(ReworkPlan.Delivery::task).toList());
        assertEquals(List.of("T-05"),plan.retained().stream().map(ReworkPlan.Delivery::task).toList());
        assertEquals(2,ReworkPlan.inspect(board,"T-02",host).rerun().size());
        assertEquals(1,ReworkPlan.inspect(board,"T-04",host).rerun().size());
        assertEquals(3,board.version);
        assertTrue(board.tasks.stream().allMatch(t->t.is("done")&&t.revision==1));
    }

    @Test void denyByDefaultAndCheckEveryAffectedRole(){
        var board=fixture();
        assertThrows(IllegalStateException.class,()->ReworkPlan.inspect(board,"T-02",host));
        host.enabled=true;
        for(String risk : List.of("EXTERNAL","WRITE","EXECUTE","DENY")){
            host.risk=risk;
            assertThrows(IllegalStateException.class,()->ReworkPlan.inspect(board,"T-02",host));
        }
        host.risk="READ";
        host.skill="2";
        assertThrows(IllegalStateException.class,()->ReworkPlan.inspect(board,"T-02",host));
        host.skill="1";
        board.task("T-04").status="active";
        assertThrows(IllegalStateException.class,()->ReworkPlan.inspect(board,"T-02",host));
        board.task("T-04").status="review";
        board.task("T-04").managed=true;
        assertThrows(IllegalStateException.class,()->ReworkPlan.inspect(board,"T-02",host));
        assertEquals(5,board.files.size());
    }
}
