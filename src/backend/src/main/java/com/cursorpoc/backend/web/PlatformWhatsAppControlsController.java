package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.WhatsAppNumberHealth;
import com.cursorpoc.backend.domain.WhatsAppPlatformConfig;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.whatsapp.WhatsAppNumberHealthService;
import com.cursorpoc.backend.whatsapp.WhatsAppPlatformConfigService;
import com.cursorpoc.backend.whatsapp.WhatsAppPlatformConfigService.Limits;
import com.cursorpoc.backend.whatsapp.WhatsAppUsageService;
import com.cursorpoc.backend.whatsapp.WhatsAppUsageService.SalonUsage;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-WAP-08: the platform administrator's controls over the shared WhatsApp number — the emergency
 * switch, the daily limits, the number's health, today's consumption and the monthly report per
 * salon (quantities only: no cost is calculated or charged). Only {@code PLATFORM_ADMIN}.
 */
@RestController
public class PlatformWhatsAppControlsController {

  public record Health(
      String quality, String messagingLimit, String lastEvent, Instant updatedAt) {}

  public record Controls(
      boolean emergencyOff,
      Instant emergencyOffAt,
      Limits limits,
      Health health,
      WhatsAppUsageService.Today today) {}

  public record EmergencyRequest(Boolean off) {}

  public record ReportRow(
      long tenantId,
      String tenantName,
      long otp,
      long booking,
      long reminder,
      long other,
      long total) {}

  public record Report(String month, List<ReportRow> rows, long total) {}

  private final WhatsAppPlatformConfigService config;
  private final WhatsAppNumberHealthService health;
  private final WhatsAppUsageService usage;
  private final TenantRepository tenants;

  public PlatformWhatsAppControlsController(
      WhatsAppPlatformConfigService config,
      WhatsAppNumberHealthService health,
      WhatsAppUsageService usage,
      TenantRepository tenants) {
    this.config = config;
    this.health = health;
    this.usage = usage;
    this.tenants = tenants;
  }

  @GetMapping("/api/platform/whatsapp/controls")
  public Controls controls(@AuthenticationPrincipal FemmeUserPrincipal p) {
    return PlatformWhatsAppController.run(p, "GET /api/platform/whatsapp/controls", this::build);
  }

  @PutMapping("/api/platform/whatsapp/limits")
  public Controls updateLimits(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody Limits body) {
    return PlatformWhatsAppController.run(
        p,
        "PUT /api/platform/whatsapp/limits",
        () -> {
          config.updateLimits(body);
          return build();
        });
  }

  /**
   * The emergency switch: {@code off=true} stops every WhatsApp send at once (email takes over).
   */
  @PostMapping("/api/platform/whatsapp/emergency")
  public Controls emergency(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody EmergencyRequest body) {
    return PlatformWhatsAppController.run(
        p,
        "POST /api/platform/whatsapp/emergency",
        () -> {
          if (body == null || body.off() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_REQUEST");
          }
          config.setEmergencyOff(body.off());
          return build();
        });
  }

  @GetMapping("/api/platform/whatsapp/usage/report")
  public Report report(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestParam(required = false) String month) {
    return PlatformWhatsAppController.run(
        p, "GET /api/platform/whatsapp/usage/report", () -> buildReport(month));
  }

  /** The same report as a CSV for the monthly export. */
  @GetMapping("/api/platform/whatsapp/usage/report.csv")
  public ResponseEntity<byte[]> reportCsv(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestParam(required = false) String month) {
    Report r =
        PlatformWhatsAppController.run(
            p, "GET /api/platform/whatsapp/usage/report.csv", () -> buildReport(month));
    StringBuilder csv =
        new StringBuilder("month,tenant_id,tenant,otp,booking,reminder,other,total\n");
    for (ReportRow row : r.rows()) {
      csv.append(r.month())
          .append(',')
          .append(row.tenantId())
          .append(',')
          .append(csvText(row.tenantName()))
          .append(',')
          .append(row.otp())
          .append(',')
          .append(row.booking())
          .append(',')
          .append(row.reminder())
          .append(',')
          .append(row.other())
          .append(',')
          .append(row.total())
          .append('\n');
    }
    return ResponseEntity.ok()
        .contentType(new MediaType("text", "csv", StandardCharsets.UTF_8))
        .header(
            HttpHeaders.CONTENT_DISPOSITION,
            "attachment; filename=\"whatsapp-usage-" + r.month() + ".csv\"")
        .body(csv.toString().getBytes(StandardCharsets.UTF_8));
  }

  private Controls build() {
    WhatsAppPlatformConfig c = config.get();
    WhatsAppNumberHealth h = health.get();
    return new Controls(
        c.isEmergencyOff(),
        c.getEmergencyOffAt(),
        WhatsAppPlatformConfigService.limitsOf(c),
        new Health(h.getQuality(), h.getMessagingLimit(), h.getLastEvent(), h.getUpdatedAt()),
        usage.today(true));
  }

  private Report buildReport(String month) {
    YearMonth ym;
    try {
      ym = month == null || month.isBlank() ? usage.currentMonth() : YearMonth.parse(month.trim());
    } catch (DateTimeParseException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_MONTH");
    }
    List<SalonUsage> usages = usage.monthly(ym);
    Map<Long, String> names = new HashMap<>();
    for (Tenant t : tenants.findAllById(usages.stream().map(SalonUsage::tenantId).toList())) {
      names.put(t.getId(), t.getName());
    }
    List<ReportRow> rows =
        usages.stream()
            .map(
                u ->
                    new ReportRow(
                        u.tenantId(),
                        names.getOrDefault(u.tenantId(), "#" + u.tenantId()),
                        u.otp(),
                        u.booking(),
                        u.reminder(),
                        u.other(),
                        u.total()))
            .toList();
    return new Report(ym.toString(), rows, rows.stream().mapToLong(ReportRow::total).sum());
  }

  /** A CSV text cell: quoted, and neutralised when a spreadsheet would read it as a formula. */
  static String csvText(String raw) {
    String s = raw == null ? "" : raw;
    if (!s.isEmpty() && "=+-@\t\r".indexOf(s.charAt(0)) >= 0) {
      s = "'" + s;
    }
    return "\"" + s.replace("\"", "\"\"") + "\"";
  }
}
