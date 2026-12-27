package dev.jagent.spring.web;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;
import dev.jagent.team.board.*;
import dev.jagent.team.review.ReviewWorkspace;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Optional Spring MVC adapter for JAgentTeamReview. Import explicitly and supply ReviewAccess.
 * The host retains login, record authorization and CSRF policy. No raw agent or business write
 * endpoints are registered. An SSE notice carries a version only, never a complete board.
 */
@RestController
@RequestMapping("${jagent.review.path:/api/jagent}")
public final class JAgentReviewController {
    private static final int MAX_BYTES = 512 * 1024;
    private final ReviewAccess access;

    public JAgentReviewController(ReviewAccess access) { this.access = Objects.requireNonNull(access); }

    private ReviewWorkspace scope(HttpServletRequest request) {
        var workspace = access.current(request);
        if (workspace == null) throw new NoSuchElementException();
        return workspace;
    }

    @ModelAttribute
    void headers(HttpServletResponse response) {
        response.setHeader("Cache-Control", "no-store");
        response.setHeader("X-Content-Type-Options", "nosniff");
    }

    @GetMapping("/boards")
    public Map<String,?> directory(HttpServletRequest request) {
        var workspace = scope(request);
        var service = workspace.boards();
        var visible = service.list().stream().filter(i -> workspace.contains(i.preset(),i.binding())).toList();
        return Map.of("boards",visible,"library",service.catalog(),"presets",service.presets(),"planners",List.of());
    }

    @PostMapping(value="/plans",consumes=MediaType.APPLICATION_JSON_VALUE)
    public TeamPlan plan(HttpServletRequest request) throws IOException {
        var workspace = scope(request);
        var in = body(request);
        var record = in.path("record");
        var binding = new Board.Binding(required(record,"panelId"),required(record,"recordId"));
        var existing = in.hasNonNull("boardId") ? required(in,"boardId") : null;
        var preset = existing == null ? required(in,"preset") : workspace.view(existing).board().preset;
        if (!workspace.contains(preset,binding)) throw new NoSuchElementException();
        if (in.hasNonNull("model") || existing != null && in.hasNonNull("preset"))
            throw new IllegalArgumentException();
        return workspace.boards().plan(existing,required(in,"goal"),binding.recordId(),"local",null,
                existing == null ? preset : null);
    }

    @PostMapping(value="/boards",consumes=MediaType.APPLICATION_JSON_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    public BoardService.View create(HttpServletRequest request) throws IOException {
        var workspace = scope(request);
        var in = body(request);
        var preset = required(in,"preset");
        var service = workspace.boards();
        if (!"blank".equals(required(in,"template")) || !workspace.contains(preset,service.requirePreset("blank",preset)))
            throw new NoSuchElementException();
        return service.create(required(in,"id"),required(in,"title"),"blank",preset);
    }

    @GetMapping("/boards/{id}")
    public BoardService.View view(HttpServletRequest request, @PathVariable("id") String id) {
        return scope(request).view(id);
    }

    @GetMapping("/boards/{id}/tasks/{task}/impact")
    public ReworkPlan impact(HttpServletRequest request, @PathVariable("id") String id, @PathVariable("task") String task) {
        var workspace = scope(request);
        workspace.view(id);
        return workspace.boards().impact(id,task);
    }

    @PostMapping(value="/boards/{id}/commands",consumes=MediaType.APPLICATION_JSON_VALUE)
    public BoardService.View command(HttpServletRequest request, @PathVariable("id") String id) throws IOException {
        var workspace = scope(request);
        workspace.view(id);
        var in = body(request);
        var input = in.path("input");
        var type = required(in,"type");
        // Keep the review-only integration narrow. No free-form assignment, host commands or public messages.
        boolean allowed = switch(type) {
            case "assignTeam" -> input.path("start").isBoolean() && input.path("start").booleanValue();
            case "review" -> "pass".equals(required(input,"verdict"));
            case "post" -> "reply".equals(required(input,"kind")) && !input.hasNonNull("file");
            case "pause", "resume", "retry", "rework" -> true;
            default -> false;
        };
        var version = in.path("expectedVersion");
        if (!allowed || !version.isIntegralNumber() || !version.canConvertToLong()) throw new IllegalArgumentException();
        return workspace.boards().execute(id,new BoardService.Command(
                required(in,"commandId"),version.longValue(),type,input));
    }

    @GetMapping(value="/boards/{id}/events",produces=MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter events(HttpServletRequest request, @PathVariable("id") String id,
                             @RequestHeader(value="Last-Event-ID",defaultValue="0") long cursor) {
        var workspace = scope(request);
        if (cursor < 0 || cursor > workspace.view(id).board().version) throw new IllegalArgumentException();
        var emitter = new SseEmitter(45_000L);
        var finished = new AtomicBoolean();
        var thread = Thread.ofVirtual().name("jagent-review-events").unstarted(() -> {
            try {
                long after = cursor;
                // Reconnect periodically, so the host re-evaluates session and record access.
                long until = System.nanoTime() + Duration.ofSeconds(35).toNanos();
                emitter.send(SseEmitter.event().comment("connected"));
                while (!finished.get() && System.nanoTime() < until) {
                    long next = workspace.boards().awaitVersion(id,after,8000);
                    if (finished.get()) break;
                    if (next > after) {
                        emitter.send(SseEmitter.event().id(Long.toString(next)).data(Map.of("version",next)));
                        after = next;
                    } else emitter.send(SseEmitter.event().comment("keepalive"));
                }
                if (!finished.get()) emitter.complete();
            } catch (InterruptedException stopped) {
                Thread.currentThread().interrupt();
                if (!finished.get()) emitter.complete();
            } catch (IOException | IllegalStateException disconnected) {
                // The servlet container completes an emitter on a disconnected client.
            }
        });
        Runnable cancel = () -> { finished.set(true); thread.interrupt(); };
        emitter.onCompletion(cancel);
        emitter.onTimeout(cancel);
        emitter.onError(error -> cancel.run());
        thread.start();
        return emitter;
    }

    private static JsonNode body(HttpServletRequest request) throws IOException {
        byte[] bytes = request.getInputStream().readNBytes(MAX_BYTES + 1);
        if (bytes.length > MAX_BYTES) throw new IllegalArgumentException();
        var value = Json.parse(new String(bytes,StandardCharsets.UTF_8));
        if (!value.isObject()) throw new IllegalArgumentException();
        return value;
    }

    private static String required(JsonNode body,String key) {
        var value = body.path(key);
        if (!value.isTextual() || value.textValue().isBlank()) throw new IllegalArgumentException();
        return value.textValue();
    }

    @ExceptionHandler(NoSuchElementException.class)
    ResponseEntity<?> missing() { return ResponseEntity.notFound().build(); }
    @ExceptionHandler(IllegalArgumentException.class)
    ResponseEntity<?> invalid() { return ResponseEntity.badRequest().body(Map.of("error","Invalid request")); }
    @ExceptionHandler(IllegalStateException.class)
    ResponseEntity<?> stale() { return ResponseEntity.status(409).body(Map.of("error","Refresh this review")); }
}
