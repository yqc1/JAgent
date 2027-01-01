package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import dev.jagent.core.Json;
import org.junit.jupiter.api.*;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;

import static dev.jagent.knowledge.Inputs.tree;
import static org.junit.jupiter.api.Assertions.*;
import static org.junit.jupiter.api.Assumptions.assumeTrue;

/** No seeded records, emulated APIs, model doubles or generated repositories. */
class KnowledgeSourcesTest {
    private static final String JAVA = "jagent-tools/src/main/java/dev/jagent/tools/Workspace.java";
    private static final String PACKAGE = "sdk/vue/package.json";
    private static final String OLD = "04d72b9c2d9f78977e5632f32f85745817882ed1";
    private static final String MERGED = "1f379c71bd7f861698b41f9fad1b1c289bf07c0f";
    private static final Path ROOT = Path.of(System.getProperty("basedir",".")).toAbsolutePath().getParent().normalize();

    @TempDir Path home;
    private KnowledgeSpace space;
    private String library;

    private static ObjectNode object(Object... entries) {
        var input = Json.object();
        for (int i = 0; i < entries.length; i += 2) input.set((String)entries[i], tree(entries[i+1]));
        return input;
    }

    private static Path git() {
        boolean windows = System.getProperty("os.name").startsWith("Windows");
        for (String dir : System.getenv("PATH").split(java.io.File.pathSeparator)) {
            var file = Path.of(dir, windows ? "git.exe" : "git");
            if (file.isAbsolute() && Files.isRegularFile(file) && Files.isExecutable(file)) return file;
        }
        return null;
    }

    @BeforeEach void open() throws Exception {
        space = new KnowledgeSpace(home,ROOT,git(),Map.of(),Map::of);
        library = call("create","name",ROOT.getFileName().toString()).path("id").asText();
    }

    @AfterEach void close() { if (space != null) space.close(); }

    private JsonNode call(String op, Object... args) throws Exception {
        return tree(space.execute(op, object(args).put("library",library)));
    }

    private long revision() throws Exception { return call("overview").at("/library/revision").longValue(); }

    private JsonNode change(String op, Object... args) throws Exception {
        return tree(space.execute(op,object(args).put("library",library).put("revision",revision())));
    }

    private JsonNode collect(String kind, String address) throws Exception {
        var preview = change("preview","kind",kind,"address",address);
        call("apply","token",preview.get("token"));
        return preview;
    }

    @Test void originalTextPersistsAndNoModelRunsDuringIndexing() throws Exception {
        String filename = "README.zh-CN.md";
        String readme = Files.readString(ROOT.resolve(filename)).replace("\r\n","\n");
        var file = collect("file",filename);
        var second = change("preview","kind","file","address",filename);
        assertEquals("current",second.path("state").asText());
        assertTrue(call("apply","token",second.get("token")).path("duplicate").asBoolean());
        assertEquals(1,call("versions","source",file.get("source")).size());
        var found = call("search","query","员工");
        assertFalse(found.isEmpty());
        for (var hit : found) {
            assertTrue(readme.contains(hit.get("body").asText()));
            assertEquals(filename,hit.path("path").asText());
        }
        assertTrue(call("usage").isEmpty());
        space.close();
        space = new KnowledgeSpace(home,ROOT,git(),Map.of(),Map::of);
        assertEquals(found.get(0),call("read","ref",found.at("/0/ref")));
        try (var other = new KnowledgeSpace(home,ROOT.resolve("sdk"),git(),Map.of(),Map::of)) {
            assertTrue(tree(other.execute("list",object())).path("libraries").isEmpty());
            assertThrows(IllegalStateException.class,()-> other.execute("overview",object("library",library)));
        }
    }

    @Test void onlyTheSelectedNestedFieldsOfTheRealPackageRemainIndexed() throws Exception {
        var raw = Files.readString(ROOT.resolve(PACKAGE));
        var metadata = Json.parse(raw);
        var url = metadata.get("homepage").asText().replace("/tree/","/blob/") + "/package.json";
        var shape = call("schema","text",raw).get(0);
        assertEquals("",shape.path("pointer").asText());
        assertTrue(shape.get("fields").toString().contains("/repository/directory"));
        assertFalse(shape.toString().contains(metadata.path("description").asText()));
        var fields = List.of("name","/repository/directory","license");
        var plan = change("preview","kind","api","address",url,"key","name","pointer","","fields",fields,"text",raw);
        call("apply","token",plan.get("token"));
        var original = call("search","source",plan.get("source")).get(0);
        var row = Json.parse(original.path("body").asText());
        assertEquals(3,row.size());
        assertEquals(metadata.at("/repository/directory"),row.get("/repository/directory"));
        assertFalse(row.has("version"));
        assertTrue(call("search","query",metadata.get("version").asText()).isEmpty());
        var reduced = change("preview","kind","api","address",url,"key","name","pointer","",
                "fields",List.of("name","license"),"text",raw);
        assertEquals("scope",reduced.get("state").asText());
        assertThrows(IllegalStateException.class, () -> call("apply","token",reduced.get("token")));
        assertTrue(call("read","ref",original.get("ref")).get("current").asBoolean());
        call("apply","token",reduced.get("token"),"scopeChange",true);
        assertFalse(call("read","ref",original.get("ref")).get("current").asBoolean());
        assertEquals(2,Json.parse(call("search").at("/0/body").asText()).size());
        assertTrue(call("usage").isEmpty());
    }

    @Test void onlyOneConcurrentImportCanUseTheReviewedVersion() throws Exception {
        var left = change("preview","kind","file","address",JAVA);
        var right = change("preview","kind","file","address",PACKAGE);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            var commands = new ArrayList<Callable<Boolean>>();
            for (var plan : List.of(left,right)) commands.add(() -> {
                try {
                    call("apply","token",plan.get("token"));
                    return true;
                } catch (IllegalStateException e) {
                    assertTrue(e.getMessage().contains("已变化"),e.getMessage());
                    return false;
                }
            });
            int applied = 0;
            for (var answer : pool.invokeAll(commands)) if (answer.get()) applied++;
            assertEquals(1,applied);
        }
        assertEquals(1,call("overview").path("sources").size());
        var waiting = change("preview","kind","file","address",JAVA);
        call("cancel","token",waiting.get("token"));
        assertThrows(IllegalStateException.class,()->call("apply","token",waiting.get("token")));
    }

    @Test void realVueManifestAsAnAuthorizedBusinessRecord() throws Exception {
        var manifest = ROOT.resolve(PACKAGE);
        var pkg = Json.parse(Files.readString(manifest));
        var authorized = new RecordSource() {
            @Override public String id() { return "npm"; }
            @Override public String title() { return PACKAGE; }
            @Override public String keyField() { return "name"; }
            @Override public boolean allowed() { return Files.isReadable(manifest); }
            @Override public List<JsonNode> read() throws Exception {
                var row = Json.parse(Files.readString(manifest));
                return List.of(object("name",row.get("name"),"version",row.get("version"),"license",row.get("license")));
            }
        };
        space.register(authorized);
        var source = collect("record",authorized.id()).get("source");
        var hit = call("search","source",source).get(0);
        var ref = hit.get("ref");
        var row = Json.parse(hit.path("body").asText());
        assertEquals(pkg.get("name"),row.get("name"));
        assertEquals(pkg.get("license"),row.get("license"));
        assertEquals(3,row.size());
        var rule = object("source",source,"metric","license","yes",row.get("license"),
                "conditions",List.of(object("field","license","op","is","value",row.get("license"))));
        var content = object("title",row.get("name"),"purpose","依赖许可核对","body",row.get("license"),
                "citations",List.of(object("ref",ref,"quote",row.get("license"))),"rule",rule);
        var draft = change("draft","content",content).get("id");
        var payload = object("library",library,"draft",draft,"keep",List.of(ref),"revision",revision());
        var readonly = new KnowledgeReviewAccess(space,library,draft.asText(),authorized::allowed);
        var approval = readonly.execute("review",payload);
        assertTrue(approval.path("blockers").isEmpty());
        assertThrows(IllegalStateException.class,()->readonly.execute("publish",payload));
        assertThrows(IllegalStateException.class,()->readonly.execute("read",payload.deepCopy().set("ref",ref)));
        assertThrows(IllegalStateException.class,()->readonly.execute("search",payload));
        var editor = new KnowledgeReviewAccess(space,library,draft.asText(),new KnowledgeReviewAccess.Policy() {
            public boolean canReview() { return authorized.allowed(); }
            public boolean canReadOriginal(String id) { return authorized.allowed() && id.equals(ref.textValue()); }
            public boolean canPublish() { return authorized.allowed() && Files.isWritable(home); }
        });
        assertEquals(hit,editor.execute("read",payload.deepCopy().set("ref",ref)));
        assertThrows(IllegalStateException.class,()-> editor.execute("source",payload));
        var page = editor.execute("publish",payload);
        assertEquals(page,change("publish","draft",draft,"keep",List.of(ref)));
        assertEquals(1,page.at("/content/checks/0/fields").size());
        var answer = call("decide","page",page.get("page"),"purpose","依赖许可核对","ref",ref);
        assertEquals(pkg.get("license"),answer.at("/result/value"));
        assertEquals(1,call("records","source",source).size());
        assertEquals(ref,call("records","source",source).at("/0/ref"));
        assertEquals("依赖许可核对",answer.at("/context/purpose").asText());
        assertTrue(answer.at("/context/evaluated").asBoolean());
        assertEquals(1,answer.at("/context/evidence").size());
        String sent = answer.at("/context/evidence/0/text").asText();
        assertTrue(sent.contains(row.get("license").asText()));
        assertFalse(sent.contains(row.get("version").asText()));
        var selection = Json.convert(answer.get("context"), KnowledgeTurn.Selection.class);
        var approved = selection.modelContext();
        assertEquals("v1",approved.get("appliedRuleVersion").textValue());
        assertFalse(approved.has("activeVersion"));
        assertFalse(approved.at("/evidence/0").has("version"));
        assertEquals(sent,approved.at("/evidence/0/text").asText());
        assertEquals(approved.at("/evidence/0"),tree(selection.approved(selection.evidence().getFirst())));
        String then = Instant.ofEpochMilli(page.get("at").longValue()).toString();
        assertTrue(call("decide","page",page.get("page"),"purpose","依赖许可核对",
                "ref",ref,"knownAt",then).path("context").isNull());
        ((ObjectNode)rule.at("/conditions/0")).put("op","isNot");
        content.set("rule",rule);
        var wrong = change("draft","content",content,"page",page.get("page")).get("id");
        assertFalse(call("review","draft",wrong).path("blockers").isEmpty());
        assertThrows(IllegalStateException.class,()->change("publish","draft",wrong));
        // On restart the connector is not registered: even a locally cached copy must be inaccessible.
        long rev = revision();
        space.close();
        space = new KnowledgeSpace(home,ROOT,git(),Map.of(),Map::of);
        assertThrows(IllegalStateException.class,()->call("read","ref",ref));
        call("source","revision",rev,"source",source,"action","revoke","confirm",true);
        assertTrue(call("search").isEmpty());
        assertTrue(call("overview").path("pages").isEmpty());
        change("source","action","delete","source",source,"confirm",true);
        assertTrue(call("overview").path("sources").isEmpty());
    }

    @Test void recheckOnlyReturnsTheApprovedVersionAndItsExactQuotes() throws Exception {
        var source = collect("file",JAVA).get("source");
        var hit = call("search","source",source).get(0);
        String quote = hit.get("body").asText().lines().filter(s->!s.isBlank()).findFirst().orElseThrow().strip();
        var content = object("title","工具复核","purpose","周报","body",quote,"notes","内部备注",
                "citations",List.of(object("ref",hit.get("ref"),"quote",quote)));
        var draft = change("draft","content",content);
        var page = change("publish","draft",draft.get("id")).get("page");
        var input = object("library",library,"refs",List.of(hit.get("ref")),"page",page,"version",1);
        long before = revision();
        var result = tree(space.execute("recheck",input));
        assertEquals("current",result.path("state").asText());
        assertEquals(before,result.at("/library/revision").longValue());
        assertEquals(1,result.at("/context/version").intValue());
        assertEquals("周报",result.at("/context/purpose").asText());
        assertEquals(quote,result.at("/context/wiki").asText());
        assertEquals(quote,result.at("/context/evidence/0/text").asText());
        assertFalse(result.toString().contains("内部备注"));
        assertEquals(before,revision());
        for (String protectedField : List.of("grant","decision","activeVersion"))
            assertThrows(IllegalStateException.class,()->space.execute("recheck",input.deepCopy().put(protectedField,1)));
        assertThrows(IllegalStateException.class,()->space.execute("recheck",input.deepCopy().put("version",1.1)));
        var mismatch = input.deepCopy();
        mismatch.putArray("refs").add("other");
        assertEquals(object("state","unavailable"),tree(space.execute("recheck",mismatch)));
        var edit = change("draft","content",content.deepCopy().put("title","工具复核修订"),"page",page);
        change("publish","draft",edit.get("id"));
        assertEquals(object("state","changed"),tree(space.execute("recheck",input)));
        change("source","action","revoke","source",source,"confirm",true);
        assertEquals(object("state","unavailable"),tree(space.execute("recheck",input)));
    }

    @Test void approvedPagesShareOneSnapshotAndTheOldAnswerKeepsItsVersion() throws Exception {
        var input = collect("file",JAVA);
        var source = input.get("source");
        var result = call("search","query","searchPreview").get(0);
        if (result == null) result = call("search","source",source).get(0);
        String quote = result.get("body").asText().lines().filter(s->!s.isBlank()).findFirst().orElseThrow().strip();
        var cites = List.of(object("ref",result.get("ref"),"quote",quote));
        var original = object("title",JAVA,"body",quote,"citations",cites);
        var initial = change("draft","content",original);
        var page = change("publish","draft",initial.get("id"));
        var status = object("refs",List.of(result.get("ref")),"page",page.get("page"),"version",1,"library",library);
        assertEquals("current",tree(space.execute("status",status)).get("state").asText());
        var revised = original.deepCopy().put("body",result.get("body").asText().strip().substring(0,
                Math.min(1100,result.get("body").asText().strip().length())));
        var first = change("draft","content",revised,"page",page.get("page"));
        var linked = object("title",result.get("path"),"body",quote,"citations",cites,"links",List.of(page.get("page")));
        var other = change("draft","content",linked);
        var ids = List.of(other.get("id"),first.get("id"));
        var check = call("reviewset","drafts",ids);
        long before = check.get("revision").longValue();
        var pages = change("publishset","drafts",ids);
        assertEquals(before+1,revision());
        assertEquals(pages,call("publishset","revision",before,"drafts",ids));
        assertEquals(pages.at("/0/at"),pages.at("/1/at"));
        assertEquals(2,pages.at("/0/content/links").get(page.get("page").asText()).asInt());
        assertEquals("changed",tree(space.execute("status",status)).get("state").asText());
        assertEquals(quote,call("history","page",page.get("page")).at("/1/content/body").asText());
        change("source","action","revoke","source",source,"confirm",true);
        assertEquals("unavailable",tree(space.execute("status",status)).get("state").asText());
        assertEquals(0,call("overview").get("pages").size());
    }

    @Test void revocationFollowsTheExactLinkedVersionEvenAfterTheSourceIsReplaced() throws Exception {
        var manifest = collect("file", PACKAGE).get("source");
        String readmePath = "sdk/vue/README.md";
        var readme = collect("file", readmePath).get("source");
        String module = Json.parse(Files.readString(ROOT.resolve(PACKAGE))).get("name").asText();
        var manifestRef = call("search", "source", manifest, "query", module).at("/0/ref");
        var readmeRef = call("search", "source", readme, "query", module).at("/0/ref");
        var record = object("title",module, "body",module, "citations",
                List.of(object("ref",manifestRef,"quote",module)));
        var entry = change("publish","draft",change("draft","content",record).get("id")).get("page");
        var doc = object("title",readmePath, "body",module, "citations",
                List.of(object("ref",readmeRef,"quote",module)));
        var link = doc.deepCopy();
        link.set("links",tree(List.of(entry)));
        var dependent = change("publish","draft",change("draft","content",link).get("id")).get("page");
        var tip = doc.deepCopy();
        tip.set("links",tree(List.of(dependent)));
        var third = change("publish","draft",change("draft","content",tip).get("id")).get("page");
        var pending = change("draft","content",tip);
        var refs = List.of(readmeRef);
        assertEquals("current",call("status","refs",refs,"page",third,"version",1).path("state").asText());
        // Change the package name's supporting document and re-approve both dependent pages.
        var replacement = doc.deepCopy().put("title",module);
        change("publish","draft",change("draft","page",entry,"content",replacement).get("id"));
        var stale = call("inspection").path("findings");
        assertTrue(java.util.stream.StreamSupport.stream(stale.spliterator(), false).anyMatch(f -> f.get("id").equals(third) && f.path("needsReview").asBoolean()));
        change("publish","draft",change("draft","page",dependent,"content",link).get("id"));
        change("publish","draft",change("draft","page",third,"content",tip).get("id"));
        assertEquals(2,call("history","page",third).size());
        assertEquals("changed",call("status","refs",refs,"page",third,"version",1).path("state").asText());
        change("source","action","revoke","source",manifest,"confirm",true);
        assertEquals(3,call("overview").path("pages").size());
        assertEquals(1,call("history","page",third).size());
        assertEquals(2,call("history","page",third).at("/0/version").intValue());
        assertThrows(IllegalStateException.class, () -> change("rollback","page",third,"version",1));
        assertThrows(IllegalStateException.class, () -> call("review","draft",pending.get("id")));
        assertEquals("unavailable",call("status","refs",refs,"page",third,"version",1).path("state").asText());
        assertEquals("current",call("status","refs",refs,"page",third,"version",2).path("state").asText());
        var removal = call("removal","source",manifest);
        assertEquals(0,removal.path("pages").intValue());
        assertEquals(3,removal.path("revisions").intValue());
        assertEquals(1,removal.path("drafts").intValue());
        change("source","action","delete","source",manifest,"confirm",true);
        assertEquals(3,call("overview").get("pages").size());
        assertEquals("current",call("status","refs",refs,"page",third,"version",2).path("state").asText());
        assertEquals(1,call("history","page",third).size());
        assertEquals(3,call("removal","source",readme).get("pages").intValue());
        change("source","action","delete","source",readme,"confirm",true);
        assertTrue(call("overview").get("pages").isEmpty());
        assertTrue(call("usage").isEmpty());
    }

    @Test void interruptedImportRecoversWithNoPartialIndex(@TempDir Path working) throws Exception {
        collect("file",PACKAGE);
        var before = call("overview");
        var process = new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin","java").toString(),
                "-cp",System.getProperty("surefire.test.class.path",System.getProperty("java.class.path")),
                InterruptedWriter.class.getName(),home.toString(),ROOT.toString(),library)
                .redirectErrorStream(true).directory(working.toFile());
        // Resolve the actual executable including the Windows suffix explicitly.
        if (System.getProperty("os.name").startsWith("Windows")) process.command().set(0,process.command().getFirst()+".exe");
        var child = process.start();
        try {
            assertTrue(child.waitFor(30,TimeUnit.SECONDS));
            assertEquals(41,child.exitValue(),new String(child.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8));
        } finally {
            if (child.isAlive()) child.destroyForcibly();
        }
        assertEquals(before,call("overview"));
        assertTrue(call("search","query","searchPreview").isEmpty());
        collect("file",JAVA);
        assertEquals(2,call("overview").get("sources").size());
    }

    /** Terminates only this isolated child JVM, after real SQLite changes and before COMMIT. */
    public static class InterruptedWriter {
        public static void main(String[] args) throws Exception {
            if (args.length!=3) throw new IllegalArgumentException();
            Path workspace = Path.of(args[1]).toRealPath();
            var db = new Store(Path.of(args[0]).toRealPath().resolve("knowledge-v1")
                    .resolve(Inputs.hash(workspace.toString())),args[2]);
            var req = object("kind","file","address",JAVA);
            var plan = new Sources(workspace,null,db.folder.resolve("objects"),Map.of())
                    .collect(req,Sources.origin(req),Snapshot.Prior.empty());
            db.write(tx -> {
                if (Evidence.publish(tx,Inputs.id(),plan).indexed()!=1) throw new AssertionError();
                Runtime.getRuntime().halt(41);
                return null;
            });
        }
    }

    // Only point refs inside this disposable, no-hardlinks clone at the two real commits.
    // Never amend project history, generate commits or contact the remote in this test.
    private static String inClone(Path folder, String... args) throws Exception {
        assertNotEquals(ROOT.toRealPath(), folder.toRealPath());
        var command = new ArrayList<>(List.of(git().toString(), "-c", "core.hooksPath=" + folder.resolve("no-hooks"),
                "-c", "gc.auto=0", "-c", "core.fsmonitor=false"));
        command.addAll(List.of(args));
        var builder = new ProcessBuilder(command).directory(folder.toFile()).redirectErrorStream(true);
        builder.environment().keySet().removeIf(k -> k.toUpperCase(Locale.ROOT).startsWith("GIT_"));
        var child = builder.start();
        try {
            assertTrue(child.waitFor(60,TimeUnit.SECONDS));
            String result = new String(child.getInputStream().readAllBytes(),java.nio.charset.StandardCharsets.UTF_8).strip();
            assertEquals(0,child.exitValue(),result);
            return result;
        } finally {
            if (child.isAlive()) child.destroyForcibly();
        }
    }

    private String isolateHistory(Path folder) throws Exception {
        // Linked worktrees have a .git file. Ask Git about the shared history before cloning.
        assumeTrue(git() != null && Files.exists(ROOT.resolve(".git")), "Git history not available");
        assumeTrue("false".equals(inClone(folder,"-C",ROOT.toString(),"rev-parse","--is-shallow-repository")),
                "requires full Git history");
        inClone(folder,"clone","--quiet","--no-checkout","--no-hardlinks","--no-tags","--template=",
                "--",ROOT.toString(),".");
        assertFalse(Files.isSameFile(folder.resolve(".git"),ROOT.resolve(".git")));
        assumeTrue(inClone(folder,"rev-list","--all").lines().anyMatch(MERGED::equals), "PR #2 is not in local history");
        String branch = inClone(folder,"branch","--show-current");
        if (branch.isEmpty()) {
            // A checkout of a past commit can leave this disposable clone detached.
            branch = "knowledge-history";
            inClone(folder,"symbolic-ref","HEAD","refs/heads/" + branch);
        }
        inClone(folder,"update-ref","refs/heads/" + branch,MERGED);
        space.close();
        space = new KnowledgeSpace(home,folder,git(),Map.of(),Map::of);
        library = call("create","name",ROOT.getFileName().toString()).path("id").asText();
        return branch;
    }

    @Test void actualBranchMovementAndRemovalNeverReplaceTheReviewedSnapshot(@TempDir Path clone) throws Exception {
        String branch = isolateHistory(clone);
        String ref = "refs/heads/" + branch;
        var working = Files.copy(ROOT.resolve("README.zh-CN.md"),clone.resolve("README.zh-CN.md"));
        var untouched = Files.readAllBytes(working);
        var full = change("preview","kind","git","address","workspace","branch",branch);
        assertTrue(full.path("count").asInt() > 250);
        assertEquals(MERGED,full.path("pin").asText());
        var saved = call("apply","token",full.get("token"));
        var checkpoint = call("overview");
        var original = call("search","query","searchPreview").get(0);
        assertEquals(MERGED,original.path("pin").asText());
        // Score the same questions over all tracked files at a fixed commit. Two newer
        // animation guide sections are absent at this commit and remain counted as misses.
        var retrieval = KnowledgeRetrievalTest.score(space,library,"repository-1f379c7");
        assertTrue(retrieval.count()>=60 && retrieval.five() >= retrieval.count()*0.90);
        verifySymbolRanking(clone);
        System.out.printf("real repository: files=%d pieces=%d skipped=%d bytes=%d%n",saved.path("indexed").asInt(),
                checkpoint.at("/sources/0/pieces").asInt(),full.path("skipped").asInt(),full.path("bytes").asLong());
        var awaiting = change("preview","kind","git","address","workspace","branch",branch);
        inClone(clone,"update-ref",ref,OLD,MERGED);
        assertThrows(IllegalStateException.class, () -> call("apply","token",awaiting.get("token")));
        assertEquals(checkpoint,call("overview"));
        var rewind = change("preview","kind","git","address","workspace","branch",branch);
        assertEquals("rebuild",rewind.path("state").asText());
        assertThrows(IllegalStateException.class, () -> call("apply","token",rewind.get("token")));
        assertEquals(checkpoint,call("overview"));
        var restored = call("apply","token",rewind.get("token"),"rebuild",true);
        assertEquals(OLD,restored.path("pin").asText());
        assertFalse(call("read","ref",original.get("ref")).path("current").asBoolean());
        assertEquals(2,call("versions","source",full.get("source")).size());
        var beforeDeletion = call("overview");
        inClone(clone,"update-ref","-d",ref,OLD);
        assertTrue(call("branches","kind","git","address","workspace").path("branches").isEmpty());
        assertThrows(IllegalStateException.class, () ->
                change("preview","kind","git","address","workspace","branch",branch));
        assertEquals(beforeDeletion,call("overview"));
        assertArrayEquals(untouched,Files.readAllBytes(working));
        assertTrue(call("usage").isEmpty());
    }

    private void verifySymbolRanking(Path workspace) throws Exception {
        var db = new Store(home.resolve("knowledge-v1").resolve(Inputs.hash(workspace.toRealPath().toString())),library);
        record Symbol(String name, String path, int line) {}
        var declarations = db.read(tx -> tx.all("""
                SELECT p.symbol,d.path,p.start FROM piece p JOIN document d ON d.id=p.document
                WHERE length(p.symbol)>=6 GROUP BY lower(p.symbol)
                HAVING count(*)=1 AND d.path LIKE '%.java' ORDER BY d.path,p.start
                """, r -> new Symbol(r.getString(1),r.getString(2),r.getInt(3))));
        assertTrue(declarations.size()>=40);
        int first = 0;
        for (int i=0; i<40; i++) {
            var symbol = declarations.get(i * declarations.size() / 40);
            var hit = call("search","query",symbol.name(),"limit",1).get(0);
            if (hit != null && symbol.path().equals(hit.path("path").asText())
                    && symbol.line()==hit.path("start").asInt()) first++;
        }
        System.out.println("retrieval: unique Java declarations=40 top1="+first);
        assertEquals(40,first);
    }

    @Test void realMergeChangesEvidenceButNotWhatWasKnownBeforeIt(@TempDir Path clone) throws Exception {
        assumeTrue(git() != null && Files.exists(ROOT.resolve(".git")), "Git history not available");
        String branch = isolateHistory(clone);
        var old = change("preview","kind","git","address","workspace","branch",branch,"paths",List.of(JAVA),"baseline",OLD);
        call("apply","token",old.get("token"));
        var hit = call("search","query","Math.min(300").get(0);
        var ref = hit.get("ref");
        String line = hit.get("body").asText().lines().filter(l->l.contains("Math.min(300")).findFirst().orElseThrow().strip();
        var content = object("title",JAVA,"body",line,"citations",List.of(object("ref",ref,"quote",line)),
                "facts",List.of(object("ref",ref,"type","Java","key",JAVA,"field","搜索预览","value",line)));
        var draft = change("draft","content",content).get("id");
        var page = change("publish","draft",draft);
        String at = Instant.ofEpochMilli(page.get("at").longValue()).toString();
        var update = change("preview","kind","git","address","workspace","branch",branch,"paths",List.of(JAVA));
        assertEquals(JAVA,update.at("/impact/pages/0").asText());
        assertEquals(1,call("apply","token",update.get("token")).path("indexed").intValue());
        assertFalse(call("read","ref",ref).path("current").asBoolean());
        assertTrue(call("graph").path("facts").isEmpty());
        assertEquals(line,call("graph","knownAt",at).at("/facts/0/fact/value").asText());
        var first = call("search","query","searchPreview").get(0);
        assertEquals("searchPreview",first.get("symbol").asText());
        assertEquals(156,first.path("start").intValue());
        assertEquals(169,first.path("end").intValue());
        change("source","action","revoke","source",old.get("source"),"confirm",true);
        assertTrue(call("graph","knownAt",at).path("facts").isEmpty());
        assertThrows(IllegalStateException.class,()->call("read","ref",ref));
    }
}
