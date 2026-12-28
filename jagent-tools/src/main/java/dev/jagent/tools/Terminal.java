package dev.jagent.tools;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.*;
import java.io.IOException;
import java.nio.file.*;
import java.time.Duration;
import java.util.*;

/** Commands require individual approval unless the desktop host has granted this turn full access. */
public final class Terminal implements Tool {
    public enum Shell { BASH, POWERSHELL }
    private final LocalPath folder;
    private final LocalPath program;
    private final Shell shell;
    private final Duration timeout;
    private final Spec spec;
    private static final String POWER_INPUT = "$ErrorActionPreference='Stop';"
            + "$OutputEncoding=[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false);"
            + "$source=[IO.StreamReader]::new([Console]::OpenStandardInput(),$OutputEncoding).ReadToEnd();"
            + "& ([ScriptBlock]::Create($source));if($null -ne $LASTEXITCODE){exit $LASTEXITCODE}";

    public Terminal(Path workspace, Path program, Shell shell, Duration timeout) throws IOException {
        folder = LocalPath.directory(workspace);
        this.program = LocalPath.executable(program, folder.path());
        this.shell = Objects.requireNonNull(shell);
        this.timeout = Objects.requireNonNull(timeout);
        var engine = shell == Shell.BASH ? "Bash" : "PowerShell";
        this.spec = new Spec(engine.toLowerCase(Locale.ROOT),
                "Run a non-interactive " + engine + " command from the active folder. User approval required every time. "
                + "Prefer file tools or git_log. Never read credentials, install background jobs, or bypass a refusal.",
                Json.parse("""
                {"type":"object","properties":{"command":{"type":"string","description":"Exact plain text command, no secrets or interactive prompts."}},
                 "required":["command"],"additionalProperties":false}
                """), Risk.EXECUTE);
    }

    @Override public Spec spec() { return spec; }

    /** A turn-local wrapper. Keep the validated command, executable, working directory and runtime checks. */
    public Tool forApprovedTurn() {
        var approved = new Spec(spec.name(), spec.description().replace("User approval required every time.",
                "Already approved for this turn."), spec.schema(), spec.risk());
        return new Tool() {
            @Override public Spec spec() { return approved; }
            @Override public Prepared prepare(JsonNode arguments) throws IOException {
                var prepared = Terminal.this.prepare(arguments);
                return new Prepared(prepared.preview(), false, prepared.handler());
            }
            @Override public String invoke(JsonNode args, RunContext context) {
                return Terminal.this.invoke(args, context);
            }
        };
    }

    @Override public Prepared prepare(JsonNode arguments) throws IOException {
        String command = arguments.path("command").textValue();
        if (command == null || command.isBlank() || command.length() > 8192
                || command.codePoints().anyMatch(c -> (Character.isISOControl(c) && c != '\n' && c != '\t')
                || Character.getType(c) == Character.FORMAT || c == 0x2028 || c == 0x2029))
            throw new IllegalArgumentException("Provide a visible command of 1–8192 characters; use LF for new lines");
        folder.check();
        program.check();
        Path root = folder.path(), executable = program.path();
        var preview = new Preview("运行 " + (shell == Shell.BASH ? "Bash" : "PowerShell"), "",
                List.of(new Change("启动目录", null, root.toString()), new Change("程序", null, executable.toString())),
                List.of("命令使用当前系统账号，可能访问目录以外的文件或联网。输出会返回所选模型。"));
        return new Prepared(preview, true, (args, context) -> {
            folder.check();
            program.check();
            // Send UTF-8 via stdin. Neither the OS command line nor another shell reparses the model's text.
            var argv = shell == Shell.BASH
                    ? List.of(executable.toString(), "--noprofile", "--norc", "-s")
                    : List.of(executable.toString(), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command", POWER_INPUT);
            int limit = context.limits().toolResultChars();
            var result = LocalProcess.run(root, argv, command + "\n", Map.of(), timeout, limit, context);
            var text = result.output();
            var output = Json.write(result);
            while (output.length() > limit && !text.isEmpty()) {
                int n = Math.max(0, text.length() - Math.max(1, (output.length() - limit + 1) / 2));
                if (n > 0 && Character.isHighSurrogate(text.charAt(n - 1))) n--;
                text = text.substring(0, n);
                output = Json.write(new LocalProcess.Result(result.exitCode(), text, true));
            }
            return output;
        });
    }

    @Override public String invoke(JsonNode args, RunContext context) {
        throw new IllegalStateException("Use the approval-aware run context");
    }
}
