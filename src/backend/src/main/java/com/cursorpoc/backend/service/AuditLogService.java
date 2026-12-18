package com.cursorpoc.backend.service;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.AuditLog;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.repository.AuditLogRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.web.dto.AuditLogResponse;
import com.cursorpoc.backend.web.dto.PageResponse;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Issue #284: the audit trail ("quién hizo qué"). {@link #record} is called by {@code
 * AuditLogFilter} for every successful data-changing API call; {@link #search} backs the
 * "Auditoría" screens (salon administrator: own tenant only; platform root: every tenant).
 */
@Service
public class AuditLogService {

  private static final Logger log = LoggerFactory.getLogger(AuditLogService.class);

  /** Largest page a client may ask for. */
  static final int MAX_PAGE_SIZE = 100;

  /** HU-83: where the platform saves a salon's fiscal data (audited by its controller). */
  public static final String PLATFORM_FISCAL_DATA_PATTERN =
      "/api/platform/tenants/{id}/fiscal-data";

  /** HU-83: resource / operation under which that change is recorded. */
  public static final String FISCAL_DATA_RESOURCE = "tenants";

  public static final String FISCAL_DATA_OPERATION = "fiscal-data";

  private static final Set<String> MUTATING_METHODS = Set.of("POST", "PUT", "PATCH", "DELETE");

  /**
   * Endpoints that are never audited: authentication (no user yet / token plumbing), machine
   * callers, e2e test support, and housekeeping that changes no business data.
   */
  private static final List<String> EXCLUDED_PREFIXES =
      List.of(
          "/api/auth/",
          "/api/integration",
          "/api/admin/seed",
          "/api/whatsapp/webhook",
          // Public booking: nobody is logged in; what changes a salon's data is recorded where it
          // happens (the booking itself), not as an anonymous HTTP row.
          "/api/public/",
          "/api/me/tour-state",
          "/api/sso/",
          // The assistant: chat traffic would be an audit row per message and carries no business
          // change. What a person CONFIRMS from a draft (an invoice, an appointment) is recorded by
          // the confirm endpoint itself, as the business action it is, with source ASSISTANT (see
          // recordBusinessAction) — not as an opaque "assistant/confirm" HTTP row.
          "/api/assistant/");

  /** Routing prefixes that say who may call, not what is touched: skipped to find the resource. */
  private static final Set<String> PREFIX_SEGMENTS = Set.of("platform", "admin");

  private final AuditLogRepository auditLogRepository;
  private final TenantRepository tenantRepository;
  private final FemmeTimeProperties timeProperties;

  public AuditLogService(
      AuditLogRepository auditLogRepository,
      TenantRepository tenantRepository,
      FemmeTimeProperties timeProperties) {
    this.auditLogRepository = auditLogRepository;
    this.tenantRepository = tenantRepository;
    this.timeProperties = timeProperties;
  }

  /** Whether a call to {@code pattern} with {@code method} is part of the audit trail. */
  public static boolean isAuditable(String method, String pattern) {
    if (method == null || pattern == null || !MUTATING_METHODS.contains(method.toUpperCase())) {
      return false;
    }
    if (!pattern.startsWith("/api/")) {
      return false;
    }
    // HU-83: the platform's fiscal-data change is recorded by its own controller, against the
    // salon and with the reason; the generic row would repeat it with no tenant.
    if (pattern.contains("-test-support")
        || pattern.endsWith("/validate-headers")
        || pattern.equals(PLATFORM_FISCAL_DATA_PATTERN)) {
      return false;
    }
    return EXCLUDED_PREFIXES.stream().noneMatch(pattern::startsWith);
  }

  /**
   * Splits {@code /api/invoices/{id}/void} into resource {@code invoices} and operation {@code
   * void}; the first literal segment after {@code /api} (skipping a {@code platform}/{@code admin}
   * routing prefix) is the resource, and a trailing literal segment after it is the operation.
   */
  static String[] resourceAndOperation(String pattern) {
    String[] parts = pattern.replaceFirst("^/api/?", "").split("/");
    List<String> literals =
        java.util.Arrays.stream(parts).filter(p -> !p.isBlank() && !p.startsWith("{")).toList();
    int start = literals.size() > 1 && PREFIX_SEGMENTS.contains(literals.get(0)) ? 1 : 0;
    if (literals.size() <= start) {
      return new String[] {literals.isEmpty() ? "api" : literals.get(0), null};
    }
    String resource = literals.get(start);
    String last = literals.get(literals.size() - 1);
    // The operation is the last literal only when the URL ends with it ("…/{id}/void"), so that
    // "/api/clients/{id}" (PUT) has none, and "/api/professionals/{id}/schedules" reads
    // "schedules".
    boolean endsWithLiteral = !parts[parts.length - 1].startsWith("{");
    String operation =
        literals.size() - start > 1 && endsWithLiteral && !last.equals(resource) ? last : null;
    return new String[] {resource, operation};
  }

  /**
   * Records one call. Never throws: auditing must not break (or even slow down failing) the request
   * it describes. Runs in its own transaction so a rollback of the request's does not erase it, and
   * vice-versa.
   */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void record(
      FemmeUserPrincipal principal,
      String method,
      String pattern,
      String entityId,
      int statusCode) {
    try {
      String[] ro = resourceAndOperation(pattern);
      AuditLog row = new AuditLog();
      row.setTenantId(principal.getTenantIdOrNull());
      row.setUserId(principal.getUserId());
      row.setUserEmail(principal.getUsername());
      // Issue #310: an impersonation session acts as ADMIN, but who did it is the Platform Admin.
      row.setUserRole(
          principal.isImpersonation()
              ? UserRole.PLATFORM_ADMIN.name()
              : principal.getRole() != null ? principal.getRole().name() : null);
      row.setHttpMethod(method.toUpperCase());
      row.setResource(truncate(ro[0], 64));
      row.setOperation(truncate(ro[1], 64));
      row.setPathPattern(truncate(pattern, 255));
      row.setEntityId(truncate(entityId, 64));
      row.setStatusCode(statusCode);
      row.setCreatedAt(Instant.now());
      auditLogRepository.save(row);
    } catch (RuntimeException e) {
      log.error("audit: could not record {} {} ({})", method, pattern, e.toString());
    }
  }

  /** Where an audited action came from, when it did not come straight from the API. */
  public static final String SOURCE_ASSISTANT = "ASSISTANT";

  /**
   * Records a business action performed on the person's behalf by a feature that is not a plain
   * REST call — today the assistant's confirmed drafts — as the resource it touched ({@code
   * invoices}/{@code issue}, {@code appointments}/{@code create}) with its {@code source}. Same
   * guarantees as {@link #record}: never throws, own transaction (call it after the action
   * committed).
   */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void recordBusinessAction(
      FemmeUserPrincipal principal,
      String resource,
      String operation,
      String entityId,
      String source) {
    try {
      AuditLog row = new AuditLog();
      row.setTenantId(principal.getTenantIdOrNull());
      row.setUserId(principal.getUserId());
      row.setUserEmail(principal.getUsername());
      row.setUserRole(
          principal.isImpersonation()
              ? UserRole.PLATFORM_ADMIN.name()
              : principal.getRole() != null ? principal.getRole().name() : null);
      row.setHttpMethod("POST");
      row.setResource(truncate(resource, 64));
      row.setOperation(truncate(operation, 64));
      row.setPathPattern(truncate("/api/" + resource + "/" + operation, 255));
      row.setEntityId(truncate(entityId, 64));
      row.setStatusCode(201);
      row.setSource(truncate(source, 16));
      row.setCreatedAt(Instant.now());
      auditLogRepository.save(row);
    } catch (RuntimeException e) {
      log.error("audit: could not record {}/{} ({})", resource, operation, e.toString());
    }
  }

  /**
   * As {@link #recordBusinessAction} with the free-text reason the person gave (RT-08), kept in
   * {@code audit_log.detail}: e.g. the correction of a technical record of a charged ficha.
   */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void recordBusinessActionWithDetail(
      FemmeUserPrincipal principal,
      String resource,
      String operation,
      String entityId,
      String detail) {
    try {
      AuditLog row = new AuditLog();
      row.setTenantId(principal.getTenantIdOrNull());
      row.setUserId(principal.getUserId());
      row.setUserEmail(principal.getUsername());
      row.setUserRole(principal.getRole() != null ? principal.getRole().name() : null);
      row.setHttpMethod("PUT");
      row.setResource(truncate(resource, 64));
      row.setOperation(truncate(operation, 64));
      row.setPathPattern(truncate("/api/" + resource + "/" + operation, 255));
      row.setEntityId(truncate(entityId, 64));
      row.setStatusCode(200);
      row.setDetail(truncate(detail, 500));
      row.setCreatedAt(Instant.now());
      auditLogRepository.save(row);
    } catch (RuntimeException e) {
      log.error("audit: could not record {}/{} ({})", resource, operation, e.toString());
    }
  }

  /**
   * HU-83: records an action the Platform Admin takes ON a salon from the platform console (not
   * inside it), against that salon's trail, with the optional reason they gave. Same guarantees as
   * {@link #record}: never throws, own transaction.
   */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void recordPlatformAction(
      FemmeUserPrincipal principal,
      long tenantId,
      String resource,
      String operation,
      String entityId,
      String detail) {
    try {
      AuditLog row = new AuditLog();
      row.setTenantId(tenantId);
      row.setUserId(principal.getUserId());
      row.setUserEmail(principal.getUsername());
      row.setUserRole(UserRole.PLATFORM_ADMIN.name());
      row.setHttpMethod("PUT");
      row.setResource(truncate(resource, 64));
      row.setOperation(truncate(operation, 64));
      row.setPathPattern(truncate("/api/platform/tenants/{id}/" + operation, 255));
      row.setEntityId(truncate(entityId, 64));
      row.setStatusCode(200);
      row.setDetail(truncate(detail, 500));
      row.setCreatedAt(Instant.now());
      auditLogRepository.save(row);
    } catch (RuntimeException e) {
      log.error("audit: could not record {}/{} ({})", resource, operation, e.toString());
    }
  }

  /** The newest row of {@code resource}/{@code operation} on a salon, if any. */
  @Transactional(readOnly = true)
  public java.util.Optional<AuditLog> lastAction(long tenantId, String resource, String operation) {
    return auditLogRepository.findFirstByTenantIdAndResourceAndOperationOrderByCreatedAtDescIdDesc(
        tenantId, resource, operation);
  }

  /** Source of the actions a client takes by replying over WhatsApp (HU-WAP-06). */
  public static final String SOURCE_WHATSAPP = "WHATSAPP";

  /** Source of the actions a client takes from her management link (RSV-06). */
  public static final String SOURCE_MANAGE_LINK = "MANAGE_LINK";

  /**
   * Records an action taken by someone who is not a logged-in user — the client answering a
   * WhatsApp notice — against a salon's resource. Same guarantees as {@link #record}: never throws,
   * own transaction.
   */
  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void recordExternalAction(
      long tenantId,
      String actor,
      String resource,
      String operation,
      String entityId,
      String source) {
    try {
      AuditLog row = new AuditLog();
      row.setTenantId(tenantId);
      row.setUserEmail(truncate(actor, 255));
      row.setHttpMethod("POST");
      row.setResource(truncate(resource, 64));
      row.setOperation(truncate(operation, 64));
      row.setPathPattern(truncate("/api/" + resource + "/" + operation, 255));
      row.setEntityId(truncate(entityId, 64));
      row.setStatusCode(200);
      row.setSource(truncate(source, 16));
      row.setCreatedAt(Instant.now());
      auditLogRepository.save(row);
    } catch (RuntimeException e) {
      log.error("audit: could not record {}/{} ({})", resource, operation, e.toString());
    }
  }

  /** The salon's view: rows never carry the free-text reason (see {@link AuditLogResponse}). */
  @Transactional(readOnly = true)
  public PageResponse<AuditLogResponse> search(
      Long tenantId, String from, String to, String resource, String q, int page, int size) {
    return search(tenantId, from, to, resource, q, page, size, false);
  }

  /** The platform's view: rows carry the reason the person gave, when there is one. */
  @Transactional(readOnly = true)
  public PageResponse<AuditLogResponse> searchForPlatform(
      Long tenantId, String from, String to, String resource, String q, int page, int size) {
    return search(tenantId, from, to, resource, q, page, size, true);
  }

  private PageResponse<AuditLogResponse> search(
      Long tenantId,
      String from,
      String to,
      String resource,
      String q,
      int page,
      int size,
      boolean withDetail) {
    Instant fromInstant =
        SearchRangeLimits.resolveFrom(
            parseDayStart(from), timeProperties.zoneId(), SearchRangeLimits.TOO_OLD);
    // "to" is a calendar day, inclusive: everything before the start of the next day.
    Instant toInstant = parseDayStart(to) == null ? null : parseDayStart(to).plusSeconds(86_400);
    if (fromInstant != null && toInstant != null && !fromInstant.isBefore(toInstant)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_DATE_RANGE");
    }
    int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
    Page<AuditLog> result =
        auditLogRepository.search(
            tenantId,
            fromInstant,
            toInstant,
            blankToNull(resource),
            blankToNull(q),
            PageRequest.of(Math.max(page, 0), safeSize));

    Map<Long, String> tenantNames = new HashMap<>();
    List<AuditLogResponse> content =
        result.getContent().stream()
            .map(
                a ->
                    new AuditLogResponse(
                        a.getId(),
                        a.getTenantId(),
                        a.getTenantId() == null
                            ? null
                            : tenantNames.computeIfAbsent(a.getTenantId(), this::tenantName),
                        a.getUserEmail(),
                        a.getUserRole(),
                        a.getHttpMethod(),
                        a.getResource(),
                        a.getOperation(),
                        a.getEntityId(),
                        a.getStatusCode(),
                        a.getCreatedAt(),
                        withDetail ? a.getDetail() : null))
            .toList();
    return new PageResponse<>(
        content,
        result.getNumber(),
        result.getSize(),
        result.getTotalElements(),
        result.getTotalPages());
  }

  private String tenantName(Long tenantId) {
    return tenantRepository.findById(tenantId).map(Tenant::getName).orElse(null);
  }

  /** {@code yyyy-MM-dd} → that day's 00:00 in the business timezone, as an instant. */
  private Instant parseDayStart(String day) {
    if (day == null || day.isBlank()) {
      return null;
    }
    try {
      return LocalDate.parse(day.trim()).atStartOfDay(timeProperties.zoneId()).toInstant();
    } catch (DateTimeParseException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_DATE_RANGE");
    }
  }

  private static String blankToNull(String s) {
    return s == null || s.isBlank() ? null : s.trim();
  }

  private static String truncate(String s, int max) {
    return s == null || s.length() <= max ? s : s.substring(0, max);
  }
}
