package dev.jagent.core;

/** Composable unit of work. Agents, teams and application functions all implement this contract. */
@FunctionalInterface
public interface Worker {
    String execute(String task, RunContext context) throws Exception;

    default String name() {
        return "worker";
    }

    default RunHandle start(String task) {
        return start(task, RunOptions.defaults());
    }

    default RunHandle start(String task, RunOptions options) {
        return RunHandle.start(this, task, options);
    }

    default RunResult run(String task) {
        return start(task).await();
    }

    default RunResult run(String task, RunOptions options) {
        return start(task, options).await();
    }
}
