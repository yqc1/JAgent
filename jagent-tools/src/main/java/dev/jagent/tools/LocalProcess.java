package dev.jagent.tools;

import dev.jagent.core.RunContext;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

/** Non-interactive workspace process with a bounded result, not a filesystem sandbox. */
final class LocalProcess {
    private static final Set<String> KEEP = Set.of("PATH", "HOME", "USERPROFILE", "JAVA_HOME", "TEMP",
            "TMP", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "LANG", "PROGRAMFILES", "PROGRAMFILES(X86)");
    record Result(int exitCode, String output, boolean truncated) {}
    private record Text(String content, boolean truncated) {}

    private LocalProcess() {}

    static Result run(Path root, List<String> argv, String input, Map<String, String> settings,
                      Duration timeout, int maxChars, RunContext context) throws Exception {
        if (timeout.isNegative() || timeout.isZero()) throw new IllegalArgumentException("Invalid time limit");
        var builder = new ProcessBuilder(argv).directory(root.toFile()).redirectErrorStream(true);
        var env = builder.environment();
        env.keySet().removeIf(k -> !KEEP.contains(k.toUpperCase(Locale.ROOT)));
        env.put("GIT_TERMINAL_PROMPT", "0");
        env.put("GCM_INTERACTIVE", "never");
        env.put("GIT_PAGER", "cat");
        env.put("LANG", "C.UTF-8");
        env.putAll(settings);
        context.check();
        var process = builder.start();
        var descendants = new LinkedHashSet<ProcessHandle>();
        var reader = new FutureTask<>(() -> collect(process.getInputStream(), maxChars));
        var writer = new FutureTask<Void>(() -> {
            try (var out = process.getOutputStream()) {
                if (!input.isEmpty()) out.write(input.getBytes(StandardCharsets.UTF_8));
            }
            return null;
        });
        Thread.startVirtualThread(reader);
        Thread.startVirtualThread(writer);
        try {
            long start = System.nanoTime();
            while (process.isAlive()) {
                context.check();
                process.descendants().forEach(descendants::add);
                if (System.nanoTime() - start >= timeout.toNanos()) throw new IOException("Command timed out");
                process.waitFor(75, TimeUnit.MILLISECONDS);
            }
            if (process.exitValue() == 0) writer.get(1, TimeUnit.SECONDS);
            var text = reader.get(2, TimeUnit.SECONDS);
            return new Result(process.exitValue(), text.content(), text.truncated());
        } finally {
            process.descendants().forEach(descendants::add);
            for (var child : descendants.reversed()) if (child.isAlive()) child.destroyForcibly();
            if (process.isAlive()) process.destroyForcibly();
            reader.cancel(true);
            writer.cancel(true);
            process.getInputStream().close();
            process.getOutputStream().close();
        }
    }

    // Continue draining even when the output cannot be shown in full.
    private static Text collect(InputStream stream, int limit) throws IOException {
        var reader = new InputStreamReader(stream, StandardCharsets.UTF_8);
        var value = new StringBuilder();
        var block = new char[4096];
        boolean truncated = false;
        for (int n; (n = reader.read(block)) != -1;) {
            int used = Math.min(n, limit - value.length());
            value.append(block, 0, used);
            truncated |= n > used;
        }
        if (!value.isEmpty() && Character.isHighSurrogate(value.charAt(value.length() - 1)))
            value.setLength(value.length() - 1);
        return new Text(value.toString(), truncated);
    }
}
