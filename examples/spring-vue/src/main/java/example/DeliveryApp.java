package example;

import dev.jagent.spring.web.JAgentReviewController;
import dev.jagent.spring.web.ReviewAccess;
import dev.jagent.team.board.BoardStore;
import dev.jagent.team.review.ReviewFlow;
import dev.jagent.team.review.ReviewFlow.*;
import dev.jagent.team.review.ReviewWorkspace;
import java.io.IOException;
import java.util.List;
import java.util.Set;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.context.annotation.*;
import org.springframework.web.context.annotation.SessionScope;

@SpringBootApplication
@Import(JAgentReviewController.class)
public class DeliveryApp {
    public static void main(String[] args) { SpringApplication.run(DeliveryApp.class, args); }

    // This sample isolates two browsers even when both review the same synthetic order.
    @Bean(destroyMethod = "close")
    @SessionScope(proxyMode = ScopedProxyMode.NO)
    ReviewWorkspace reviews() throws IOException {
        var order = ReviewFlow.forRecord("delivery", "Dock assignment", "orders", "SO-207")
                .check(new Check("dispatch", "Dispatch", "Read the loading ticket.", "read_ticket",
                        b -> "ticket-1", version -> new Fact("TK-42", "Ticket", "Dock A",
                        "The loading ticket sends SO-207 to Dock A.")))
                .check(new Check("receiving", "Receiving", "Read the warehouse notice.", "read_notice",
                        b -> "notice-3", version -> new Fact("WH-6", "Notice", "Dock C",
                        "The warehouse assigned Dock C to oversized shipments, including SO-207.")))
                .whenValuesDisagree("dock", "Which dock should receive this order?")
                .summarize("coordinator", "Routing", "Prepare a draft for review.",
                        (facts, choice) -> new Proposal("Only the receiving dock will be filled.",
                                List.of(new Change("dock", "Receiving dock", "", choice))));
        return new ReviewWorkspace(BoardStore.memory(), order);
    }

    // Local synthetic example only. An actual host resolves authentication, CSRF policy, tenant
    // and allowed records on every request. A browser-supplied record ID is never authorization.
    @Bean
    ReviewAccess access(ObjectProvider<ReviewWorkspace> sessions) {
        return request -> {
            String host = request.getHeader("Host");
            int port = request.getLocalPort();
            if (host == null || !Set.of("127.0.0.1:" + port, "localhost:" + port).contains(host)) return null;
            String origin = request.getHeader("Origin");
            if (("POST".equals(request.getMethod()) || origin != null) && !("http://" + host).equals(origin))
                return null;
            String site = request.getHeader("Sec-Fetch-Site");
            if (site != null && !site.equals("same-origin") && !site.equals("none")) return null;
            return sessions.getObject();
        };
    }
}
