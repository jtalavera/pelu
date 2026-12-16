package com.cursorpoc.backend.web;

import com.cursorpoc.backend.booking.BookingAccess;
import com.cursorpoc.backend.booking.OnlineRequestService;
import com.cursorpoc.backend.booking.OnlineRequestService.RequestItem;
import com.cursorpoc.backend.booking.OnlineRequestService.Requests;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-07: the administrator's list of online requests and the three answers. Only the administrator
 * (a professional never sees client phones or notes of the booking page), only with the {@code
 * ONLINE_BOOKING} flag on, always for the caller's own salon.
 */
@RestController
@RequestMapping("/api/booking/requests")
public class OnlineRequestController {

  private static final Logger log = LoggerFactory.getLogger(OnlineRequestController.class);

  public record RejectBody(String reason) {}

  private final OnlineRequestService service;
  private final BookingAccess access;

  public OnlineRequestController(OnlineRequestService service, BookingAccess access) {
    this.service = service;
    this.access = access;
  }

  @GetMapping
  public Requests list(@AuthenticationPrincipal FemmeUserPrincipal p) {
    long tenantId = admin(p);
    log.info("GET /api/booking/requests method=GET tenantId={}", tenantId);
    Requests out = service.list(tenantId);
    log.info("GET /api/booking/requests method=GET tenantId={} status=200", tenantId);
    return out;
  }

  @GetMapping("/count")
  public Map<String, Long> count(@AuthenticationPrincipal FemmeUserPrincipal p) {
    long tenantId = admin(p);
    log.info("GET /api/booking/requests/count method=GET tenantId={}", tenantId);
    return Map.of("pending", service.pendingCount(tenantId));
  }

  @PostMapping("/{id}/approve")
  public RequestItem approve(@AuthenticationPrincipal FemmeUserPrincipal p, @PathVariable long id) {
    long tenantId = admin(p);
    log.info("POST /api/booking/requests/{}/approve method=POST tenantId={}", id, tenantId);
    return done(tenantId, "approve", id, () -> service.approve(tenantId, id));
  }

  @PostMapping("/{id}/reject")
  public RequestItem reject(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable long id,
      @RequestBody(required = false) RejectBody body) {
    long tenantId = admin(p);
    log.info("POST /api/booking/requests/{}/reject method=POST tenantId={}", id, tenantId);
    return done(
        tenantId,
        "reject",
        id,
        () -> service.reject(tenantId, id, body == null ? null : body.reason()));
  }

  @PostMapping("/{id}/propose")
  public RequestItem propose(@AuthenticationPrincipal FemmeUserPrincipal p, @PathVariable long id) {
    long tenantId = admin(p);
    log.info("POST /api/booking/requests/{}/propose method=POST tenantId={}", id, tenantId);
    return done(tenantId, "propose", id, () -> service.propose(tenantId, id));
  }

  private RequestItem done(
      long tenantId, String action, long id, java.util.function.Supplier<RequestItem> call) {
    try {
      RequestItem out = call.get();
      log.info(
          "POST /api/booking/requests/{}/{} method=POST tenantId={} status=200",
          id,
          action,
          tenantId);
      return out;
    } catch (ResponseStatusException e) {
      log.error(
          "POST /api/booking/requests/{}/{} method=POST tenantId={} status={}",
          id,
          action,
          tenantId,
          e.getStatusCode().value());
      throw e;
    }
  }

  private long admin(FemmeUserPrincipal p) {
    access.requireEnabled(p);
    if (p.getRole() != UserRole.ADMIN) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    return p.getTenantId();
  }
}
