package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.ClientNoticeLog;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.notice.ClientNoticeRetentionJob;
import com.cursorpoc.backend.repository.ClientNoticeLogRepository;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import java.time.Duration;
import java.time.Instant;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-106 · test support for Playwright (only where the demo data is seeded, i.e. e2e / local):
 * seeds an email notice of any age and status for the caller's salon, and runs the retention job
 * now. Nothing here exists in production.
 */
@RestController
@RequestMapping("/api/admin/client-notice-test-support")
@ConditionalOnExpression("'${femme.data-init.enabled:false}' == 'true'")
public class ClientNoticeTestSupportController {

  public record SeedRequest(
      String purpose,
      String recipient,
      String subject,
      String status,
      String errorCode,
      Long clientId,
      Long appointmentId,
      Integer ageDays) {}

  private final ClientNoticeLogRepository logs;
  private final ClientNoticeRetentionJob retention;

  public ClientNoticeTestSupportController(
      ClientNoticeLogRepository logs, ClientNoticeRetentionJob retention) {
    this.logs = logs;
    this.retention = retention;
  }

  @PostMapping("/seed")
  @Transactional
  public Map<String, Object> seed(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody SeedRequest body) {
    requireAdmin(p);
    if (body.recipient() == null || body.status() == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_TEST_REQUEST");
    }
    ClientNoticeLog row = new ClientNoticeLog();
    row.setTenantId(p.getTenantId());
    row.setPurpose(body.purpose() == null ? ClientNoticeLog.PURPOSE_REMINDER : body.purpose());
    row.setRecipient(body.recipient());
    row.setSubject(body.subject());
    row.setStatus(body.status());
    row.setErrorCode(body.errorCode());
    row.setClientId(body.clientId());
    row.setAppointmentId(body.appointmentId());
    row.setCreatedAt(
        Instant.now().minus(Duration.ofDays(body.ageDays() == null ? 0 : body.ageDays())));
    return Map.of("id", logs.save(row).getId());
  }

  /** Runs the retention job now with the configured period. */
  @PostMapping("/retention")
  public Map<String, Object> runRetention(@AuthenticationPrincipal FemmeUserPrincipal p) {
    requireAdmin(p);
    retention.run();
    return Map.of("ok", true);
  }

  private static void requireAdmin(FemmeUserPrincipal p) {
    if (p == null) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    if (p.getRole() != UserRole.ADMIN || !p.hasTenant()) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
  }
}
