package com.cursorpoc.backend.web.dto;

import java.time.Instant;

/**
 * Issue #284: one audit-trail row as shown in "Auditoría" (never a request body). {@code detail} is
 * the free-text reason a person gave for the action; only the platform's own view carries it (null
 * in the salon's).
 */
public record AuditLogResponse(
    long id,
    Long tenantId,
    String tenantName,
    String userEmail,
    String userRole,
    String httpMethod,
    String resource,
    String operation,
    String entityId,
    int statusCode,
    Instant createdAt,
    String detail) {}
