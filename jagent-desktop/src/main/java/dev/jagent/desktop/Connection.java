package dev.jagent.desktop;

import dev.jagent.core.*;
import dev.jagent.models.Models;
import dev.jagent.server.*;
import dev.jagent.team.Team;
import java.nio.file.Path;
import java.util.Map;

/** One active backend, with separate stores for the demo and manually configured model. */
record Connection(Backend backend, String title, boolean offline, Runnable release) implements AutoCloseable {
    static Connection demo(SessionStore store) {
        var app = Application.offline(store);
        return new Connection(app.backend(), "离线演示", true, app::close);
    }

    static Connection load(Path file) throws Exception {
        var app = Application.open(file);
        return new Connection(app.backend(), file.getFileName().toString(), false, app::close);
    }

    static Connection direct(String provider, String model, String url, String key, SessionStore store) {
        if (url.isBlank() && key.isBlank()) throw new IllegalArgumentException("请填写 API 密钥或本地模型地址");
        var adapter = Models.create(provider, model, url, key, true);
        var assistant = Agent.builder().name("assistant").model(adapter).instructions("简洁回答，指出不确定之处。").build();
        var api = Agent.builder().name("contract").model(adapter).instructions("检查代码的接口契约和边界条件。").build();
        var qa = Agent.builder().name("reliability").model(adapter).instructions("检查代码的异常处理、并发和可靠性。").build();
        var writer = Agent.builder().name("report").model(adapter).instructions("合并审查意见，按严重程度输出中文报告。").build();
        var review = Team.builder().name("review").node("contract", api).node("reliability", qa)
                .node("report", writer, "contract", "reliability").build();
        var backend = new Backend(Map.of("assistant", assistant, "review", review), store, RunOptions.defaults());
        return new Connection(backend, model, false, backend::close);
    }

    @Override public void close() { release.run(); }
}
