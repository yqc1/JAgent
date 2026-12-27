package dev.jagent.spring.web;

import dev.jagent.team.review.ReviewWorkspace;
import jakarta.servlet.http.HttpServletRequest;

/**
 * Resolve an already authorized workspace per request. Returning null denies access. Never use
 * a user id, tenant id, record id or directory supplied by the browser as the authority.
 */
@FunctionalInterface
public interface ReviewAccess {
    ReviewWorkspace current(HttpServletRequest request);
}
