package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.util.*;

import static dev.jagent.knowledge.Inputs.tree;
import static org.junit.jupiter.api.Assertions.*;

/** Real user-guide retrieval. The answer key contains locators only, never text to index. */
class KnowledgeRetrievalTest {
    record Query(String path, String anchor, String text) {
        static Query parse(String line) {
            var parts = line.split("\\|",3);
            return new Query("docs/"+parts[0]+".md",parts[1],parts[2]);
        }
        boolean supports(JsonNode hit) {
            return hit.path("path").asText().equals(path) && hit.path("body").asText().contains(anchor);
        }
    }

    private static List<Query> prompts() throws Exception {
        try (var input = KnowledgeRetrievalTest.class.getResourceAsStream("/retrieval-zh.txt");
             var reader = new BufferedReader(new InputStreamReader(Objects.requireNonNull(input),StandardCharsets.UTF_8))) {
            return reader.lines().filter(s -> !s.isBlank()).map(Query::parse).toList();
        }
    }

    record Result(int first, int five, int count, double p95) {}

    static Result score(KnowledgeSpace space, String library, String corpus) throws Exception {
        var questions = prompts();
        var samples = new ArrayList<Long>();
        int top1 = 0, top5 = 0;
        List<String> misses = new ArrayList<>();
        for (var question : questions) {
            var request = Json.object().put("library",library).put("query",question.text).put("limit",5);
            long before = System.nanoTime();
            var hits = tree(space.execute("search",request));
            samples.add(System.nanoTime()-before);
            int rank = 0;
            for (var hit : hits) {
                if (question.supports(hit)) {
                    if (rank == 0) top1++;
                    top5++;
                    break;
                }
                rank++;
            }
            if (rank == hits.size()) misses.add(String.valueOf(questions.indexOf(question)+1));
        }
        samples.sort(Long::compare);
        double p95 = samples.get((int)Math.ceil(samples.size()*0.95)-1)/1e6;
        System.out.printf(Locale.ROOT, "retrieval: corpus=%s questions=%d top1=%d top5=%d p95=%.1fms missedLines=%s%n",
                corpus, questions.size(), top1, top5, p95, String.join(",",misses));
        return new Result(top1,top5,questions.size(),p95);
    }

    @Test void chineseQuestionsOverTheActualGuides(@TempDir Path home) throws Exception {
        var root = Path.of(System.getProperty("basedir",".")).toAbsolutePath().getParent().normalize();
        var questions = prompts();
        var paths = new TreeSet<String>();
        for (var question : questions) {
            paths.add(question.path);
            assertTrue(Files.readString(root.resolve(question.path)).contains(question.anchor),question::toString);
        }
        paths.add("README.zh-CN.md");
        paths.add("docs/auto-team.md");
        paths.add("docs/spring.md");
        paths.add("docs/rework.md");
        try (var space = new KnowledgeSpace(home,root,null,Map.of(),Map::of)) {
            var book = tree(space.execute("create",Json.object().put("name","JAgent")));
            var request = Json.object().put("library",book.get("id").asText());
            long start = System.nanoTime();
            for (String path : paths) {
                var current = tree(space.execute("overview",request));
                var collect = request.deepCopy().put("kind","file").put("address",path)
                        .put("revision",current.at("/library/revision").asLong());
                var plan = tree(space.execute("preview",collect));
                space.execute("apply",request.deepCopy().put("token",plan.get("token").asText()));
            }
            long build = (System.nanoTime()-start)/1_000_000;
            var result = score(space,book.get("id").asText(),"guides");
            var sources = tree(space.execute("overview",request)).path("sources");
            int fragments = 0;
            for (var source : sources) fragments += source.get("pieces").asInt();
            System.out.printf(Locale.ROOT,"retrieval: files=%d pieces=%d build=%dms%n",paths.size(),fragments,build);
            assertTrue(tree(space.execute("usage",request)).isEmpty());
            assertTrue(questions.size()>=60);
            assertTrue(result.five() >= 0.9*questions.size(),"Check failed queries and their source locators");
        }
    }
}
