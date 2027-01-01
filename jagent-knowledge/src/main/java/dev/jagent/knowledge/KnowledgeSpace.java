package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;
import dev.jagent.core.Model;

import java.io.IOException;
import java.nio.file.*;
import java.sql.SQLException;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.locks.ReentrantLock;

import static dev.jagent.knowledge.Inputs.*;

/**
 * One instance per authenticated principal and workspace. Never expose this administrative API
 * to a model. The host binds the directory, model aliases, roster and live read permissions.
 */
public final class KnowledgeSpace implements AutoCloseable {
    @FunctionalInterface public interface Roster {
        /** Enabled employee id to stable profile fingerprint material. Not forwarded to the model. */
        Map<String,String> active() throws Exception;
    }

    private static final long LIFETIME = Duration.ofMinutes(15).toNanos();
    private final Path root;
    private final Path workspace;
    private final Path git;
    private final Map<String,Model> models;
    private final Map<String,String> destinations;
    private final Roster roster;
    private final Map<String,RecordSource> adapters = new LinkedHashMap<>();
    private final Map<String,Pending> pending = new ConcurrentHashMap<>();
    private final Map<String,Thread> jobs = new ConcurrentHashMap<>();
    private final ReentrantLock reading = new ReentrantLock();
    private volatile boolean closed;

    private record Pending(String library, long revision, long created, Snapshot plan, JsonNode input) {}
    private record Listing(String path, long bytes) {}
    private record Preview(String token, long revision, String state, String source, String from, String pin,
                           String head, int count, long bytes, int skipped, Map<String,String> excluded,
                           Map<String,Integer> folders, List<Listing> files, List<Snapshot.Change> changes, Wiki.Impact impact) {}

    public KnowledgeSpace(Path home, Path workspace, Path git, Map<String,Model> models, Roster roster) throws IOException {
        this(home,workspace,git,models,roster,Map.of());
    }

    /** Pass a stable, non-secret provider/model/endpoint descriptor for each alias to keep grants
     * between launches. Without a descriptor an existing grant expires with this instance. */
    public KnowledgeSpace(Path home, Path workspace, Path git, Map<String,Model> models, Roster roster,
                          Map<String,String> modelDestinations) throws IOException {
        this.workspace = workspace.toRealPath();
        Path parent = home.toRealPath();
        require(!parent.startsWith(this.workspace), "知识库必须放在工作区之外");
        this.root = parent.resolve("knowledge-v1").resolve(hash(this.workspace.toString()));
        this.git = git;
        this.models = Map.copyOf(models);
        var bindings = new HashMap<String,String>();
        for (String alias : this.models.keySet()) {
            String to = modelDestinations.get(alias);
            bindings.put(alias, to == null || to.isBlank() ? id() : to);
        }
        this.destinations = Map.copyOf(bindings);
        this.roster = Objects.requireNonNull(roster);
    }

    public KnowledgeSpace register(RecordSource reader) {
        require(reader.id().matches("[A-Za-z0-9._-]{1,64}") && adapters.putIfAbsent(reader.id(),reader) == null,
                "业务来源标识不合法或已存在");
        return this;
    }

    private Sources sources(Store book) {
        return new Sources(workspace, git, book.folder.resolve("objects"), adapters);
    }

    private List<Store.Info> libraries() throws Exception {
        if (Files.notExists(root)) return List.of();
        var items = new ArrayList<Store.Info>();
        try (var files = Files.list(root)) {
            for (var folder : files.filter(f -> Files.isDirectory(f,LinkOption.NOFOLLOW_LINKS)
                    && Files.isRegularFile(f.resolve("knowledge.sqlite"),LinkOption.NOFOLLOW_LINKS)).toList()) {
                var book = new Store(root,folder.getFileName().toString());
                items.add(book.read(Store.Tx::info));
            }
        }
        items.sort(Comparator.comparing(Store.Info::updated).reversed());
        return items;
    }

    private synchronized Store.Info create(JsonNode request) throws Exception {
        var name = field(request,"name",64);
        require(name.chars().noneMatch(Character::isISOControl) && !TextIndex.sensitive(name), "请检查知识库名称");
        require(libraries().stream().noneMatch(i -> i.name().equalsIgnoreCase(name)), "此工作区已有同名知识库");
        return new Store(root,id()).create(name);
    }

    private void guard(Store.Tx tx) throws SQLException {
        require(!closed, "知识库已关闭");
        for (String key : tx.all("SELECT address FROM source WHERE kind='record' AND status<>'revoked'", r -> r.getString(1))) {
            var reader = adapters.get(key);
            require(reader != null && reader.allowed(), "业务来源权限已失效，请重新连接或撤销该来源");
        }
    }

    /** Returns a JSON-serializable value. Only deliberate user actions should reach this boundary. */
    public Object execute(String operation, JsonNode request) throws Exception {
        require(!closed && request.isObject(), "知识库请求无效");
        String job = optional(request,"job",80);
        if (operation.equals("cancel")) {
            Thread running = job.isBlank() ? null : jobs.get(job);
            if (running != null) running.interrupt();
            pending.remove(optional(request,"token",40));
            return Map.of("cancelled",true);
        }
        pending.values().removeIf(p -> System.nanoTime()-p.created > LIFETIME);
        String key = job.isEmpty() ? id() : job;
        require(jobs.putIfAbsent(key,Thread.currentThread()) == null,"此任务正在进行中");
        try {
            if (operation.equals("list")) {
                var readers = adapters.values().stream().filter(RecordSource::allowed)
                        .map(r -> Map.of("id",r.id(),"title",r.title())).toList();
                return Map.of("libraries",libraries(),"workspace",workspace.toString(),"git",git != null,
                        "github",new GitHubReader(root,workspace).available(),"connectors",readers);
            }
            if (operation.equals("create")) return create(request);
            if (operation.equals("inbox")) {
                var queue = new ArrayList<Object>();
                for (var info : libraries()) {
                    var book = new Store(root,info.id());
                    book.read(tx -> {
                        guard(tx);
                        for (var d : Wiki.drafts(tx)) queue.add(Map.of("library",info.id(),"name",info.name(),
                                "draft",d.id(),"title",d.content().title(),"stale",d.stale()));
                        return null;
                    });
                }
                return queue;
            }
            var book = new Store(root,field(request,"library",40));
            if (!operation.equals("source")) book.read(tx -> { guard(tx); return null; });
            return switch (operation) {
                case "branches" -> branches(book,request);
                case "directories" -> {
                    var origin = Sources.origin(request);
                    require(Sources.repository(origin.kind()), "仅支持 Git 仓库");
                    var readers = sources(book);
                    String pin = optional(request,"baseline",64);
                    reading.lockInterruptibly();
                    try {
                        var listing = origin.kind().equals("git")
                                ? readers.git.load(origin,Snapshot.Prior.empty(),List.of(),pin,true)
                                : readers.github.load(origin,Snapshot.Prior.empty(),List.of(),pin,true);
                        yield listing.folders;
                    } finally { reading.unlock(); }
                }
                case "tables" -> sources(book).local.tables(field(request,"address",500));
                case "preview" -> preview(book,request);
                case "diff" -> book.read(tx -> Evidence.diff(tx,plan(book,request).plan,field(request,"path",700)));
                case "apply" -> apply(book,request);
                case "compose" -> compose(book,request);
                case "publishset" -> book.write(tx -> {
                    guard(tx);
                    return Publication.apply(tx,strings(request,"drafts",6,40),expected(request));
                });
                case "source" -> source(book,request);
                case "overview" -> {
                    var employees = roster.active();
                    yield book.read(tx -> overview(tx,employees));
                }
                case "status" -> {
                    var actors = request.hasNonNull("grant") ? roster.active() : Map.<String,String>of();
                    yield book.read(tx -> {
                        guard(tx);
                        String state = Access.status(tx,request,new Access.Principals(actors,destinations));
                        return Map.of("state",state);
                    });
                }
                case "share" -> {
                    var employees = roster.active();
                    yield change(book,request,tx -> Access.share(tx,request,new Access.Principals(employees,destinations)));
                }
                case "revoke" -> change(book,request,tx -> {
                    String id = field(request,"grant",40);
                    require(tx.update("UPDATE access SET active=0 WHERE id=?",id) == 1,"找不到授权");
                    tx.changed("revoke",id);
                    return tx.info();
                });
                case "draft" -> change(book,request,tx -> Wiki.edit(tx,request));
                case "discard" -> change(book,request,tx -> {
                    var draft = Wiki.draft(tx,field(request,"draft",40));
                    tx.update("DELETE FROM draft WHERE id=?",draft.id());
                    tx.changed("discard",draft.page());
                    return tx.info();
                });
                case "rollback" -> change(book,request,tx -> Wiki.rollback(tx,field(request,"page",40),request.path("version").asInt()));
                case "publish" -> book.write(tx -> {
                    guard(tx);
                    return Wiki.publish(tx,field(request,"draft",40),expected(request), strings(request,"keep",60,38));
                });
                default -> book.read(tx -> query(operation,tx,request));
            };
        } finally { jobs.remove(key,Thread.currentThread()); }
    }

    private static long expected(JsonNode request) {
        require(request.path("revision").isIntegralNumber() && request.path("revision").canConvertToLong(), "请刷新知识库版本");
        return request.path("revision").longValue();
    }

    private <T> T change(Store book, JsonNode input, Store.Work<T> work) throws Exception {
        return book.write(tx -> { guard(tx); tx.expect(expected(input)); return work.call(tx); });
    }

    private Object query(String operation, Store.Tx tx, JsonNode input) throws Exception {
        guard(tx);
        return switch (operation) {
            case "search" -> Evidence.search(tx,optional(input,"query",300),optional(input,"source",64),
                    input.path("snapshot").asLong(0),input.path("limit").asInt(20),input.path("offset").asInt(0));
            case "read" -> Evidence.read(tx,field(input,"ref",38),false);
            case "recheck" -> recheck(tx,input);
            case "inspection" -> Inspection.run(tx);
            case "schema" -> ApiRecords.inspect(ApiRecords.parse(input));
            case "related" -> {
                require(optional(input,"source",64).isEmpty() && input.path("snapshot").asLong()==0,
                        "限定数据源或快照时仅查原文");
                yield Ontology.related(Wiki.pages(tx,Long.MAX_VALUE),field(input,"query",300),System.currentTimeMillis());
            }
            case "versions" -> Evidence.versions(tx,field(input,"source",64));
            case "review" -> Wiki.review(tx,field(input,"draft",40),strings(input,"keep",60,38));
            case "reviewset" -> Publication.review(tx,strings(input,"drafts",6,40));
            case "history" -> Wiki.history(tx,field(input,"page",40));
            case "export" -> Map.of("markdown",Wiki.markdown(tx,field(input,"page",40)));
            case "graph" -> Ontology.graph(Wiki.pages(tx,time(input,"knownAt",Long.MAX_VALUE)),
                    time(input,"asOf",System.currentTimeMillis()), optional(input,"purpose",100));
            case "fields" -> Rules.fields(Rules.records(tx,field(input,"source",64)));
            case "records" -> Rules.records(tx,field(input,"source",64)).stream()
                    .map(row -> Map.of("ref",row.ref(),"key",row.key())).toList();
            case "decide" -> Decision.resolve(tx,field(input,"page",40),input,time(input,"knownAt",Long.MAX_VALUE));
            case "impact" -> Wiki.impact(tx,field(input,"source",64),null,false);
            case "removal" -> Removal.run(tx,field(input,"source",64),false);
            case "usage" -> tx.all("""
                    SELECT at,actor,task,ref,model,input,output FROM use_log ORDER BY id DESC LIMIT 150
                    """,r -> Map.of("at",r.getLong(1),"actor",r.getString(2),"task",r.getString(3),
                    "ref",r.getString(4),"model",r.getString(5),"input",r.getLong(6),"output",r.getLong(7)));
            default -> throw new IllegalArgumentException("Unknown knowledge operation");
        };
    }

    private Object overview(Store.Tx tx, Map<String,String> employees) throws SQLException {
        guard(tx);
        return Map.of("library",tx.info(),"sources",Evidence.list(tx),"pages",Wiki.pages(tx,Long.MAX_VALUE),
                "drafts",Wiki.drafts(tx),"grants",Access.visible(tx,new Access.Principals(employees,destinations)),
                "log", tx.all("SELECT revision,action,ref,at FROM audit ORDER BY revision DESC LIMIT 60",
                        r -> Map.of("revision",r.getLong(1),"action",r.getString(2),"ref",r.getString(3),"at",r.getLong(4))));
    }

    private Object branches(Store book, JsonNode input) throws Exception {
        String url = field(input,"address",700);
        var sources = sources(book);
        if (field(input,"kind",20).equals("github")) {
            String address = GitHubReader.address(url);
            var repo = sources.github.discover(address);
            return Map.of("address",address,"branches",repo.branches(),"login",repo.login());
        }
        String address = GitSource.address(url);
        return Map.of("address",address,"branches",sources.git.branches(address),"login","");
    }

    private Preview preview(Store book, JsonNode input) throws Exception {
        var origin = Sources.origin(input);
        var before = book.read(tx -> {
            tx.expect(expected(input));
            return Evidence.prior(tx,origin.key());
        });
        reading.lockInterruptibly();
        try {
            var next = sources(book).collect(input,origin,before);
            String token = id();
            var preview = book.read(tx -> {
                guard(tx);
                tx.expect(expected(input));
                var impact = Wiki.impact(tx,origin.key(),next,false);
                return new Preview(token,tx.info().revision(),next.state(),origin.key(),before.pin(),next.pin,
                        next.head,next.files.size(),next.bytes,next.skipped,next.excluded,next.folders,
                        next.files.values().stream().map(f -> new Listing(f.path(),f.bytes())).toList(),next.changes(),impact);
            });
            checkCancelled();
            require(!closed,"工作区已关闭");
            if (pending.size() >= 4) pending.entrySet().stream().min(Comparator.comparingLong(e -> e.getValue().created))
                    .ifPresent(e -> pending.remove(e.getKey()));
            // The preview only needs selected rows. Never retain a pasted API envelope for revalidation.
            var recheck = ((com.fasterxml.jackson.databind.node.ObjectNode)input).deepCopy();
            recheck.remove("text");
            pending.put(token,new Pending(book.id,preview.revision,System.nanoTime(),next,recheck));
            return preview;
        } finally { reading.unlock(); }
    }

    private Pending plan(Store book, JsonNode input) {
        var p = pending.get(field(input,"token",40));
        require(p != null && p.library.equals(book.id) && System.nanoTime() - p.created < LIFETIME, "预览已失效，请重新核对");
        return p;
    }

    private Evidence.Applied apply(Store book, JsonNode input) throws Exception {
        String token = field(input,"token",40);
        var applied = book.read(tx -> Evidence.applied(tx,token));
        if (applied != null) return applied;
        var p = plan(book,input);
        var next = p.plan;
        require(!next.rebuild || input.path("rebuild").booleanValue(), "历史已重写，请明确确认重建");
        require(!next.state().equals("scope") || input.path("scopeChange").booleanValue(), "收录范围已变化，请明确确认新范围");
        require(!next.files.isEmpty() || input.path("empty").booleanValue(), "目标范围已无文件，请明确确认移除");
        book.read(tx -> { tx.expect(p.revision); return null; });
        sources(book).check(next,p.input);
        var result = book.write(tx -> {
            guard(tx);
            var duplicate = Evidence.applied(tx,token);
            if (duplicate != null) return duplicate;
            tx.expect(p.revision);
            require(plan(book,input) == p, "预览已取消");
            if (!next.state().equals("current")) Wiki.impact(tx,next.origin.key(),next,true);
            var saved = Evidence.publish(tx,token,next);
            require(plan(book,input) == p, "收录已取消");
            return saved;
        });
        pending.remove(token);
        return result;
    }

    private Object source(Store book, JsonNode request) throws Exception {
        String id = field(request,"source",64);
        require(id.matches("[0-9a-f]{64}"), "无效的来源");
        String action = field(request,"action",20);
        boolean clear = action.equals("delete") || action.equals("revoke");
        require(!clear || request.path("confirm").booleanValue(), "请确认撤权或删除");
        var result = book.write(tx -> {
            tx.expect(expected(request));
            var status = tx.text("SELECT status FROM source WHERE id=?",id);
            require(status != null, "找不到来源");
            switch (action) {
                case "pause", "resume" -> {
                    guard(tx);
                    require(!status.equals("revoked"), "撤权后的来源不能直接恢复");
                    tx.update("UPDATE source SET status=? WHERE id=?",action.equals("pause") ? "paused" : "active",id);
                }
                case "revoke" -> {
                    Wiki.impact(tx,id,null,true);
                    tx.update("UPDATE source SET status='revoked' WHERE id=?",id);
                }
                case "delete" -> {
                    Removal.run(tx,id,true);
                    Evidence.remove(tx,id);
                }
                default -> throw new IllegalArgumentException("Unknown source command");
            }
            tx.changed(action,id);
            return tx.info();
        });
        if (clear) {
            pending.values().removeIf(p -> p.library.equals(book.id) && p.plan.origin.key().equals(id));
            reading.lockInterruptibly();
            try {
                Path cache = book.folder.resolve("objects");
                var path = cache.resolve(id);
                if (Files.isDirectory(path,LinkOption.NOFOLLOW_LINKS) && path.toRealPath().startsWith(book.folder.toRealPath())
                        && !Files.isSymbolicLink(cache)) {
                    try (var files = Files.walk(path)) {
                        for (Path entry : files.sorted(Comparator.reverseOrder()).toList()) {
                            if (!Files.isSymbolicLink(entry)) entry.toFile().setWritable(true);
                            Files.deleteIfExists(entry);
                        }
                    }
                }
            } catch (IOException e) {
                throw new IllegalStateException("来源已停用，但本地 Git 缓存未清理完成。请关闭占用该目录的进程后再清理");
            } finally { reading.unlock(); }
        }
        return result;
    }

    private Compiler.Suggestion compose(Store book, JsonNode input) throws Exception {
        String alias = field(input,"model",100);
        var model = models.get(alias);
        require(model != null && input.path("confirm").booleanValue(), "请确认整理模型与所选原文");
        var allowed = book.read(tx -> {
            guard(tx);
            tx.expect(expected(input));
            return Compiler.select(tx,input);
        });
        var generated = Compiler.propose(model, allowed);
        return change(book,input,tx -> {
            require(Compiler.select(tx,input).equals(allowed), "来源权限或片段已改变");
            var content = generated.content();
            // The local Java declaration and its file are verifiable even when the model
            // has no domain assertions. The user still reviews the proposed relationship.
            var facts = content.withArray("facts");
            var located = new HashSet<String>();
            for (var citation : content.path("citations")) {
                var hit = Evidence.read(tx,citation.path("ref").asText(),true);
                String line = hit.body().lines().findFirst().orElse("");
                if (facts.size() >= 24 || hit.symbol().isBlank() || hit.symbol().length() > 120
                        || !hit.path().endsWith(".java") || !line.contains(hit.symbol() + "(")
                        || !located.add(hit.ref()) || hit.path().length() > 120) continue;
                String name = hit.path().substring(hit.path().lastIndexOf('/')+1).replaceFirst("\\.java$", "")
                        + "#" + hit.symbol();
                if (name.length() > 120) continue;
                // Bind suggestions for this exact declaration to the same subject as the host fact.
                for (var fact : facts) {
                    if (fact instanceof com.fasterxml.jackson.databind.node.ObjectNode f
                            && hit.ref().equals(f.path("ref").asText()) && hit.symbol().equals(f.path("key").asText())
                            && Set.of("方法","函数","Java方法","Java 方法","method").contains(f.path("type").asText()))
                        f.put("type","Java 方法").put("key",name);
                }
                facts.addObject().put("ref",hit.ref()).put("type","Java 方法").put("key",name)
                        .put("field","声明位置").put("value",hit.path() + " · L" + hit.start())
                        .put("targetType","源文件").put("targetKey",hit.path());
            }
            String page = optional(input,"page",40);
            if (!page.isEmpty()) {
                var previous = Wiki.latest(tx,page);
                require(previous != null,"词条不可用");
                var original = previous.content();
                content.put("purpose",original.purpose());
                content.set("links",tree(original.links().keySet()));
                if (original.rule() != null) content.set("rule",tree(original.rule()));
            }
            var request = Json.object().put("page",page);
            request.set("content",content);
            var draft = Wiki.edit(tx,request);
            Access.log(tx,"assistant","compile",draft.id(),alias,generated.inputTokens(),generated.outputTokens());
            return new Compiler.Suggestion(draft,generated.inputTokens(),generated.outputTokens());
        });
    }

    public KnowledgeTurn forTurn(dev.jagent.core.Agent assistant, JsonNode scope, String session, String alias, boolean canPropose)
            throws Exception {
        require(session != null && scope.isObject() && models.containsKey(alias)
                && alias.equals(field(scope,"model",100)) && scope.path("confirm").booleanValue(),
                "请核对本轮会话、模型及引用范围");
        var book = new Store(root,field(scope,"library",40));
        String grant = optional(scope,"grant",40);
        var refs = strings(scope,"refs",12,38);
        String page = optional(scope,"page",40);
        require(grant.isEmpty() != (refs.isEmpty() && page.isEmpty()), "原文与员工摘要必须分别授权");
        var decision = scope.path("decision");
        if (!decision.isMissingNode()) require(decision.isObject() && !page.isEmpty() && refs.isEmpty()
                && grant.isEmpty() && !scope.path("propose").booleanValue() && !decision.has("knownAt"),
                "记录判断需要单独核对，不能附带原文、员工授权或草稿权限");
        var enabled = roster.active();
        Access.Grant grantData = book.read(tx -> {
            guard(tx);
            tx.expect(expected(scope));
            if (grant.isEmpty()) return null;
            return Access.use(tx,grant,session,alias,new Access.Principals(enabled,destinations));
        });
        var selection = grantData == null ? book.read(tx -> {
            guard(tx);
            tx.expect(expected(scope));
            return select(tx,refs,page,decision);
        }) : null;
        KnowledgeTurn.Gate gate = () -> {
            var employees = grantData == null ? Map.<String,String>of() : roster.active();
            book.read(tx -> {
                guard(tx);
                if (grantData != null) require(grantData.equals(Access.use(tx,grant,session,alias,
                        new Access.Principals(employees,destinations))), "授权已变化");
                else require(selection.equals(select(tx,refs,page,decision)), "所选的知识已变化，请重新核对");
                return null;
            });
        };
        KnowledgeTurn.Proposal proposal = null;
        if (grantData == null && canPropose && scope.path("propose").booleanValue()) {
            proposal = (title, body, ref, quote) -> {
                var c = Json.object().put("title",title).put("body",body);
                c.putArray("citations").addObject().put("ref",ref).put("quote",quote);
                var request = Json.object();
                request.set("content",c);
                var saved = change(book,scope,tx -> Wiki.edit(tx,request));
                return Json.write(Map.of("draft",saved.id(),"status","pending"));
            };
        }
        book.write(tx -> {
            guard(tx);
            tx.expect(expected(scope));
            Access.log(tx,grantData == null ? "assistant" : grantData.employee(),session,
                    grantData == null ? (page.isEmpty() ? String.join(",",refs) : page + "@" + selection.version()
                            + (selection.evaluated() ? "/" + selection.evidence().getFirst().ref() : "")) : grant,alias,0,0);
            return null;
        });
        return new KnowledgeTurn(assistant,book.id,page,selection,grantData,gate,proposal);
    }

    // Re-open a regular published Wiki citation from a previous answer. Never substitute
    // today's text for another version or recreate a grant or a record-specific decision.
    private Object recheck(Store.Tx tx, JsonNode input) throws SQLException {
        String page = field(input,"page",40);
        var version = input.path("version");
        var refs = strings(input,"refs",12,38);
        require(version.isIntegralNumber() && version.canConvertToInt() && version.intValue() > 0
                && !refs.isEmpty() && refs.size() == input.path("refs").size()
                && !input.has("activeVersion") && !input.has("decision") && !input.has("grant"),
                "只能重新核对本轮引用过的 Wiki 词条");
        var latest = Wiki.latest(tx,page);
        if (latest == null || !Wiki.versionVisible(tx,page,version.intValue()))
            return Map.of("state","unavailable");
        if (latest.stale() || latest.version() != version.intValue())
            return Map.of("state","changed");
        var selection = articleSelection(tx,latest);
        if (!refs.equals(selection.evidence().stream().map(KnowledgeTurn.Part::ref).toList()))
            return Map.of("state","unavailable");
        // Same transaction and exact input projection as forTurn, without notes or unrelated sources.
        return Map.of("state","current","library",tx.info(),"context",selection.modelContext());
    }

    private KnowledgeTurn.Selection select(Store.Tx tx, List<String> refs, String page, JsonNode decision) throws SQLException {
        if (decision.isObject()) {
            var evaluated = Decision.resolve(tx,page,decision,Long.MAX_VALUE);
            require(evaluated.version() == decision.path("version").asInt(-1), "该记录适用的版本已变化，请重新判断");
            require(evaluated.context() != null, "本轮最多引用 2 万字，请缩小范围");
            return evaluated.context();
        }
        var article = page.isEmpty() ? null : Wiki.latest(tx,page);
        require(page.isEmpty() || (article != null && !article.stale() && refs.isEmpty()),"请选择有效的词条或一组原文");
        if (article != null) return articleSelection(tx,article);
        var contents = new LinkedHashMap<String,String>();
        for (String ref : refs) contents.put(ref,null);
        return material(tx,contents,"","",0,0,"",false);
    }

    private static KnowledgeTurn.Selection articleSelection(Store.Tx tx, Wiki.Page article) throws SQLException {
        var contents = new LinkedHashMap<String,String>();
        for (var citation : article.content().citations())
            contents.merge(citation.ref(),citation.quote(),(left,right) -> left+"\n…\n"+right);
        return material(tx,contents,article.content().title(),article.content().body(),
                article.version(),article.version(),article.content().purpose(),false);
    }

    static KnowledgeTurn.Selection material(Store.Tx tx, Map<String,String> contents, String title, String body,
                                            int version, int activeVersion, String purpose, boolean evaluated)
            throws SQLException {
        var parts = new ArrayList<KnowledgeTurn.Part>();
        int count = 0;
        for (var entry : contents.entrySet()) {
            var hit = Evidence.read(tx,entry.getKey(),true);
            String text = entry.getValue() == null ? hit.body() : entry.getValue();
            count += text.length();
            parts.add(new KnowledgeTurn.Part(parts.size()+1,hit.ref(),hit.path(),hit.branch(),hit.pin(),hit.start(),hit.end(),text));
        }
        if (evaluated && count + body.length() > 20000) return null;
        require(!parts.isEmpty() && count + body.length() <= 20000, "本轮最多引用 2 万字，请缩小范围");
        return new KnowledgeTurn.Selection(List.copyOf(parts),title,body,version,activeVersion,purpose,evaluated);
    }

    @Override public void close() {
        closed = true;
        jobs.values().forEach(Thread::interrupt);
        pending.clear();
    }
}
