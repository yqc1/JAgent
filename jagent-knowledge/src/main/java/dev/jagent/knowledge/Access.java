package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;

import java.sql.SQLException;
import java.util.*;

import static dev.jagent.knowledge.Inputs.*;

final class Access {
    private Access() {}
    record Grant(String id, String employee, String page, int version, String task, String model, String summary,
                 long expires, boolean active, String purpose) {}

    record Principals(Map<String,String> employees, Map<String,String> models) {
        String binding(String employee, String model) {
            if (!employees.containsKey(employee) || !models.containsKey(model)) return "";
            return hash(hash(employees.get(employee)) + hash(models.get(model)));
        }
    }

    static Grant share(Store.Tx db, JsonNode request, Principals principals) throws SQLException {
        var page = Wiki.latest(db, field(request,"page",40));
        require(page != null && !page.stale() && page.version() == request.path("version").asInt(-1),
                "词条依据或版本已变化，请先核对");
        String actor = field(request,"employee",40);
        String model = field(request,"model",100);
        require(principals.employees.containsKey(actor), "员工未启用或已被移除");
        require(principals.models.containsKey(model), "模型配置不可用");
        String session = field(request,"task",160);
        String purpose = page.content().purpose();
        require(!purpose.isBlank(), "请先为词条指定工作用途");
        String summary = field(request,"summary",1200);
        require(!TextIndex.sensitive(summary), "请勿在授权摘要中填写凭据");
        long now = System.currentTimeMillis();
        long expires = time(request,"expires",0);
        require(expires > now && expires <= now + 31L * 86400000, "请指定未来 31 天内的到期时间");
        var grant = new Grant(id(),actor,page.page(),page.version(),session,model,summary,expires,true,purpose);
        db.update("""
                UPDATE access SET active=0 WHERE page=? AND employee=? AND task=? AND model=?
                """,page.page(),actor,session,model);
        db.update("INSERT INTO access VALUES(?,?,?,?,?,?,?,?,?,1)",grant.id,actor,principals.binding(actor,model),page.page(),
                page.version(),session,model,summary,expires);
        db.changed("share",grant.id);
        return grant;
    }

    static List<Grant> visible(Store.Tx tx, Principals principals) throws SQLException {
        var pages = Wiki.pages(tx, Long.MAX_VALUE);
        var result = new ArrayList<Grant>();
        var current = new HashMap<String,Wiki.Page>();
        for (var page : pages) current.put(page.page(), page);
        var rows = tx.all("""
                SELECT id,employee,page,version,task,model,summary,expires,active,profile FROM access ORDER BY rowid DESC
                """, r -> {
            var page = current.get(r.getString(3));
            if (page == null) return null;
            String employee = r.getString(2);
            boolean valid = r.getInt(9) != 0 && r.getLong(8) > System.currentTimeMillis()
                    && !page.stale() && page.version() == r.getInt(4)
                    && principals.binding(employee, r.getString(6)).equals(r.getString(10));
            return new Grant(r.getString(1),employee,r.getString(3),r.getInt(4),r.getString(5),r.getString(6),
                    valid ? r.getString(7) : "",r.getLong(8),valid,page.content().purpose());
        });
        for (var grant : rows) if (grant != null) result.add(grant);
        return result;
    }

    static Grant use(Store.Tx tx, String grant, String session, String model, Principals principals) throws SQLException {
        return visible(tx,principals).stream().filter(g -> g.id.equals(grant) && g.active && g.task.equals(session)
                        && g.model.equals(model)).findFirst()
                .orElseThrow(() -> new IllegalStateException("员工授权已失效，或不适用于本会话和当前模型"));
    }

    static void log(Store.Tx tx, String actor, String task, String ref, String model, long input, long output) throws SQLException {
        tx.update("INSERT INTO use_log(at,actor,task,ref,model,input,output) VALUES(?,?,?,?,?,?,?)",
                System.currentTimeMillis(),actor,task,ref,model,input,output);
    }

    /** Status-only read for previous turns. No body, employee profile or approved summary is returned. */
    static String status(Store.Tx tx, JsonNode input, Principals principals) throws SQLException {
        String grant = optional(input,"grant",40);
        if (!grant.isEmpty()) {
            return visible(tx,principals).stream().anyMatch(g -> g.id.equals(grant) && g.active)
                    ? "current" : "unavailable";
        }
        boolean changed = false;
        var refs = strings(input,"refs",13,38);
        if (refs.isEmpty()) return "unavailable";
        for (String ref : refs) {
            var hit = Evidence.find(tx,ref);
            if (hit == null) return "unavailable";
            changed |= !hit.current();
        }
        String page = optional(input,"page",40);
        if (!page.isEmpty()) {
            var latest = Wiki.latest(tx,page);
            int version = input.path("version").asInt(-1);
            if (latest == null || !Wiki.versionVisible(tx, page, version)) return "unavailable";
            changed |= latest.stale() || latest.version()!=input.path("activeVersion").asInt(version);
        }
        return changed ? "changed" : "current";
    }
}
