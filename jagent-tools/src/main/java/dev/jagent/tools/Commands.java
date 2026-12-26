package dev.jagent.tools;

import dev.jagent.core.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;

/** The application supplies fixed argument vectors. The model can only select an alias. */
public final class Commands {
    private static final Set<String> PASSTHROUGH = Set.of("PATH", "HOME", "USERPROFILE", "JAVA_HOME", "TEMP",
            "TMP", "SYSTEMROOT", "WINDIR", "COMSPEC", "PATHEXT", "LANG");
    private Commands() {}

    public static Tool named(Path workspace, Map<String, List<String>> aliases, Duration timeout) {
        if (timeout.isZero() || timeout.isNegative() || aliases.isEmpty()) throw new IllegalArgumentException("Bad command settings");
        var commands = new TreeMap<String, List<String>>();
        aliases.forEach((name, argv) -> {
            if (argv.isEmpty()) throw new IllegalArgumentException("Missing executable");
            commands.put(Names.check(name), List.copyOf(argv));
        });
        var schema = Json.object().put("type", "object").put("additionalProperties", false);
        schema.putArray("required").add("name");
        var choices = schema.putObject("properties").putObject("name").put("type", "string").putArray("enum");
        commands.keySet().forEach(choices::add);
        var spec = new Tool.Spec("run_command", "Execute one preconfigured command in the workspace.", schema, Tool.Risk.EXECUTE);
        return Tool.of(spec, (args, context) -> {
            var argv = commands.get(args.path("name").asText());
            if (argv == null) throw new IllegalArgumentException("Unknown command");
            var builder = new ProcessBuilder(argv).directory(workspace.toFile()).redirectErrorStream(true);
            builder.environment().keySet().removeIf(k -> !PASSTHROUGH.contains(k.toUpperCase(Locale.ROOT)));
            context.check();
            var process = builder.start();
            try {
                process.getOutputStream().close();
                var output = new FutureTask<>(() -> collect(process.getInputStream(), context.limits().toolResultChars()));
                Thread.startVirtualThread(output);
                if (!process.waitFor(timeout.toMillis(), TimeUnit.MILLISECONDS)) throw new IOException("Command timed out");
                return Json.write(Map.of("exitCode", process.exitValue(), "output", output.get(2, TimeUnit.SECONDS)));
            } finally {
                process.descendants().forEach(ProcessHandle::destroyForcibly);
                if (process.isAlive()) process.destroyForcibly();
                process.getInputStream().close();
            }
        });
    }

    private static String collect(InputStream stream, int limit) throws IOException {
        var reader = new InputStreamReader(stream, StandardCharsets.UTF_8);
        char[] block = new char[4096];
        var value = new StringBuilder();
        int n;
        while ((n = reader.read(block)) >= 0) {
            value.append(block, 0, Math.min(n, limit - value.length()));
        }
        return value.toString();
    }
}
