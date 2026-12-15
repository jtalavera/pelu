package com.cursorpoc.backend.web;

import com.cursorpoc.backend.quota.UsageQuotaService;
import com.cursorpoc.backend.quota.UsageQuotaService.Defaults;
import com.cursorpoc.backend.quota.UsageQuotaService.Overview;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.web.PlatformWhatsAppController.AlertRow;
import com.cursorpoc.backend.whatsapp.PlatformAlertService;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Platform Admin: the monthly quotas of every salon — WhatsApp messages (blocks at the quota, the
 * notices go by email) and issued invoices (only alerts the platform owners, never blocks). The
 * default for all salons, an optional quota of one salon, what each one used this month and the
 * open quota alerts. Only {@code PLATFORM_ADMIN}.
 */
@RestController
public class PlatformQuotaController {

  public record QuotaScreen(Overview overview, List<AlertRow> alerts) {}

  public record OverrideRequest(Integer whatsappMonthlyLimit, Integer invoicesMonthlyLimit) {}

  private final UsageQuotaService quota;
  private final PlatformAlertService alerts;

  public PlatformQuotaController(UsageQuotaService quota, PlatformAlertService alerts) {
    this.quota = quota;
    this.alerts = alerts;
  }

  @GetMapping("/api/platform/quotas")
  public QuotaScreen overview(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestParam(required = false) String month) {
    return PlatformWhatsAppController.run(p, "GET /api/platform/quotas", () -> screen(month));
  }

  @PutMapping("/api/platform/quotas/defaults")
  public QuotaScreen updateDefaults(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody Defaults body) {
    return PlatformWhatsAppController.run(
        p,
        "PUT /api/platform/quotas/defaults",
        () -> {
          if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST");
          }
          quota.updateDefaults(body);
          return screen(null);
        });
  }

  /** Both values {@code null} removes the salon's own quota (it goes back to the default). */
  @PutMapping("/api/platform/quotas/tenants/{tenantId}")
  public QuotaScreen setOverride(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable("tenantId") long tenantId,
      @RequestBody OverrideRequest body) {
    return PlatformWhatsAppController.run(
        p,
        "PUT /api/platform/quotas/tenants/{tenantId}",
        () -> {
          if (body == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST");
          }
          quota.setOverride(tenantId, body.whatsappMonthlyLimit(), body.invoicesMonthlyLimit());
          return screen(null);
        });
  }

  private QuotaScreen screen(String month) {
    YearMonth ym;
    try {
      ym = month == null || month.isBlank() ? quota.currentMonth() : YearMonth.parse(month.trim());
    } catch (DateTimeParseException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_MONTH");
    }
    List<AlertRow> open =
        alerts.listOpen().stream()
            .filter(a -> a.getCategory().startsWith("QUOTA_"))
            .map(
                a ->
                    new AlertRow(
                        a.getId(),
                        a.getCategory(),
                        a.getSubject(),
                        a.getDetail(),
                        a.getCreatedAt()))
            .toList();
    return new QuotaScreen(quota.overview(ym), open);
  }
}
