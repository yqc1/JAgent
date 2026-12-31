package dev.jagent.knowledge;

import com.fasterxml.jackson.databind.JsonNode;
import dev.jagent.core.Json;

import java.util.Objects;

import static dev.jagent.knowledge.Inputs.*;

/**
 * A host-facing endpoint for one authenticated reviewer and one pre-authorized draft.
 * The host selects both IDs, owns authentication, CSRF handling and record visibility, and
 * supplies fresh permission checks. Never expose the administrative space to a web client.
 */
public final class KnowledgeReviewAccess {
    public interface Policy {
        /** Includes prior content, the rule comparison and the minimal saved checks. */
        boolean canReview();
        default boolean canReadOriginal(String reference) { return false; }
        default boolean canPublish() { return false; }
    }

    private final KnowledgeSpace space;
    private final String library;
    private final String draft;
    private final Policy policy;

    public KnowledgeReviewAccess(KnowledgeSpace space, String library, String draft, Policy policy) {
        this.space = Objects.requireNonNull(space);
        this.library = Objects.requireNonNull(library);
        this.draft = Objects.requireNonNull(draft);
        this.policy = Objects.requireNonNull(policy);
    }

    public JsonNode execute(String operation, JsonNode input) throws Exception {
        require(policy.canReview() && input != null && input.isObject() && library.equals(input.path("library").textValue()),
                "未授权的核对请求");
        var request = Json.object().put("library",library).put("draft",draft);
        if ("read".equals(operation)) {
            String ref = field(input,"ref",38);
            require(policy.canReadOriginal(ref), "无权查看原始片段");
            var review = (Wiki.Review)space.execute("review",request);
            require(review.draft().content().citations().stream().anyMatch(c -> c.ref().equals(ref)),
                    "只可查看本次修订引用的原文");
            var evidence = space.execute("read",request.put("ref",ref));
            require(policy.canReview() && policy.canReadOriginal(ref),"权限已变化");
            return tree(evidence);
        }
        require(draft.equals(input.path("draft").textValue()),"请打开当前获准的修订");
        request.set("keep",tree(strings(input,"keep",60,38)));
        if ("review".equals(operation)) {
            var review = space.execute("review",request);
            require(policy.canReview(),"权限已变化");
            return tree(review);
        }
        require("publish".equals(operation) && policy.canPublish(),"未授权的核对操作");
        require(input.path("revision").isIntegralNumber() && input.path("revision").canConvertToLong(),
                "请携带核对时的版本");
        return tree(space.execute("publish",request.put("revision",input.get("revision").longValue())));
    }
}
