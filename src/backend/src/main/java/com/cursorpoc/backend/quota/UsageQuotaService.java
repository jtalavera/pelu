package com.cursorpoc.backend.quota;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.WhatsAppUsageDailyRepository;
import com.cursorpoc.backend.whatsapp.PlatformAlertService;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Monthly quotas per salon. WhatsApp: the {@code N}-th message of the month is the last one Meta
 * carries; after that the salon's notices fall back to email ({@link
 * com.cursorpoc.backend.whatsapp.WhatsAppUsageService#requireWithinCap}). Invoices: only alerts —
 * issuing is NEVER blocked (it is a fiscal document), the platform owners are told so they can
 * negotiate the excess with the client; voided invoices count. 0 means "no quota". The month is the
 * business month (America/Asuncion).
 */
@Service
public class UsageQuotaService {

  private static final Logger log = LoggerFactory.getLogger(UsageQuotaService.class);
  static final int MAX_LIMIT = 1_000_000;

  public static final String WHATSAPP_WARN = "QUOTA_WHATSAPP_WARN";
  public static final String WHATSAPP_REACHED = "QUOTA_WHATSAPP_REACHED";
  public static final String INVOICES_WARN = "QUOTA_INVOICES_WARN";
  public static final String INVOICES_EXCEEDED = "QUOTA_INVOICES_EXCEEDED";

  /** The platform defaults as the quotas screen edits them. */
  public record Defaults(
      int whatsappMonthlyPerSalon, int invoicesMonthlyPerSalon, int warnPercent) {}

  /** The quota of a salon already resolved (override, else default). */
  public record Limits(int whatsapp, int invoices) {}

  /** One salon of the overview: its quota, where it comes from and what it used this month. */
  public record SalonQuota(
      long tenantId,
      String tenantName,
      Integer whatsappOverride,
      Integer invoicesOverride,
      int whatsappLimit,
      int invoicesLimit,
      long whatsappUsed,
      long invoicesUsed) {}

  public record Overview(String month, Defaults defaults, List<SalonQuota> salons) {}

  private final UsageQuotaConfigRepository configs;
  private final TenantUsageQuotaRepository overrides;
  private final WhatsAppUsageDailyRepository whatsappUsage;
  private final InvoiceRepository invoices;
  private final TenantRepository tenants;
  private final PlatformAlertService alerts;
  private final FemmeTimeProperties time;
  private final int initialWhatsapp;
  private final int initialInvoices;

  public UsageQuotaService(
      UsageQuotaConfigRepository configs,
      TenantUsageQuotaRepository overrides,
      WhatsAppUsageDailyRepository whatsappUsage,
      InvoiceRepository invoices,
      TenantRepository tenants,
      PlatformAlertService alerts,
      FemmeTimeProperties time,
      @Value("${app.femme.quota.whatsapp-monthly-per-salon:500}") int initialWhatsapp,
      @Value("${app.femme.quota.invoices-monthly-per-salon:0}") int initialInvoices) {
    this.configs = configs;
    this.overrides = overrides;
    this.whatsappUsage = whatsappUsage;
    this.invoices = invoices;
    this.tenants = tenants;
    this.alerts = alerts;
    this.time = time;
    this.initialWhatsapp = initialWhatsapp;
    this.initialInvoices = initialInvoices;
  }

  // ── Month and usage ───────────────────────────────────────────────────────────────────────

  public YearMonth currentMonth() {
    return YearMonth.from(LocalDate.now(time.zoneId()));
  }

  private Instant startOf(YearMonth m) {
    return m.atDay(1).atStartOfDay(time.zoneId()).toInstant();
  }

  /** Messages Meta accepted for the salon this month, every purpose (verification codes too). */
  @Transactional(readOnly = true)
  public long whatsappUsed(long tenantId, YearMonth month) {
    return whatsappUsage.sumForSalonBetween(tenantId, month.atDay(1), month.plusMonths(1).atDay(1));
  }

  /** Invoices of the salon issued in the month; voided ones count. */
  @Transactional(readOnly = true)
  public long invoicesUsed(long tenantId, YearMonth month) {
    return invoices.countIssuedBetween(tenantId, startOf(month), startOf(month.plusMonths(1)));
  }

  // ── Configuration ─────────────────────────────────────────────────────────────────────────

  /**
   * The single configuration row, created from the {@code app.femme.quota.*} defaults if absent.
   */
  @Transactional
  public UsageQuotaConfig config() {
    return configs
        .findById(UsageQuotaConfig.ID)
        .orElseGet(
            () -> {
              UsageQuotaConfig c = new UsageQuotaConfig();
              c.setWhatsappMonthlyPerSalon(initialWhatsapp);
              c.setInvoicesMonthlyPerSalon(initialInvoices);
              return configs.save(c);
            });
  }

  @Transactional(readOnly = true)
  public Limits limitsOf(long tenantId) {
    UsageQuotaConfig c = configs.findById(UsageQuotaConfig.ID).orElseGet(this::unsavedDefaults);
    TenantUsageQuota o = overrides.findById(tenantId).orElse(null);
    return new Limits(
        o != null && o.getWhatsappMonthlyLimit() != null
            ? o.getWhatsappMonthlyLimit()
            : c.getWhatsappMonthlyPerSalon(),
        o != null && o.getInvoicesMonthlyLimit() != null
            ? o.getInvoicesMonthlyLimit()
            : c.getInvoicesMonthlyPerSalon());
  }

  private UsageQuotaConfig unsavedDefaults() {
    UsageQuotaConfig c = new UsageQuotaConfig();
    c.setWhatsappMonthlyPerSalon(initialWhatsapp);
    c.setInvoicesMonthlyPerSalon(initialInvoices);
    return c;
  }

  private int warnPercent() {
    return configs.findById(UsageQuotaConfig.ID).map(UsageQuotaConfig::getWarnPercent).orElse(80);
  }

  @Transactional
  public Defaults updateDefaults(Defaults d) {
    check(d.whatsappMonthlyPerSalon());
    check(d.invoicesMonthlyPerSalon());
    if (d.warnPercent() < 1 || d.warnPercent() > 100) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_LIMIT");
    }
    UsageQuotaConfig c = config();
    c.setWhatsappMonthlyPerSalon(d.whatsappMonthlyPerSalon());
    c.setInvoicesMonthlyPerSalon(d.invoicesMonthlyPerSalon());
    c.setWarnPercent(d.warnPercent());
    c.touch();
    log.info("QUOTA defaults updated");
    return defaultsOf(c);
  }

  /** A salon's own quotas; {@code null} falls back to the default, both {@code null} clears it. */
  @Transactional
  public void setOverride(long tenantId, Integer whatsapp, Integer invoicesLimit) {
    if (!tenants.existsById(tenantId)) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "TENANT_NOT_FOUND");
    }
    if (whatsapp != null) {
      check(whatsapp);
    }
    if (invoicesLimit != null) {
      check(invoicesLimit);
    }
    if (whatsapp == null && invoicesLimit == null) {
      overrides.findById(tenantId).ifPresent(overrides::delete);
      return;
    }
    TenantUsageQuota o =
        overrides.findById(tenantId).orElseGet(() -> new TenantUsageQuota(tenantId));
    o.setWhatsappMonthlyLimit(whatsapp);
    o.setInvoicesMonthlyLimit(invoicesLimit);
    overrides.save(o);
    log.info("QUOTA override updated tenantId={}", tenantId);
  }

  private static void check(int v) {
    if (v < 0 || v > MAX_LIMIT) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_LIMIT");
    }
  }

  static Defaults defaultsOf(UsageQuotaConfig c) {
    return new Defaults(
        c.getWhatsappMonthlyPerSalon(), c.getInvoicesMonthlyPerSalon(), c.getWarnPercent());
  }

  // ── Overview ──────────────────────────────────────────────────────────────────────────────

  /** Every salon with its quota and what it used in the month (the platform screen). */
  @Transactional
  public Overview overview(YearMonth month) {
    UsageQuotaConfig c = config();
    Map<Long, Long> wa = new HashMap<>();
    for (Object[] row : whatsappUsage.totalsBetween(month.atDay(1), month.plusMonths(1).atDay(1))) {
      wa.merge(((Number) row[0]).longValue(), ((Number) row[2]).longValue(), Long::sum);
    }
    Map<Long, Long> inv = new HashMap<>();
    for (Object[] row :
        invoices.countIssuedPerTenantBetween(startOf(month), startOf(month.plusMonths(1)))) {
      inv.put(((Number) row[0]).longValue(), ((Number) row[1]).longValue());
    }
    Map<Long, TenantUsageQuota> byTenant = new HashMap<>();
    overrides.findAll().forEach(o -> byTenant.put(o.getTenantId(), o));
    List<SalonQuota> out = new ArrayList<>();
    for (Tenant t : tenants.findAll()) {
      TenantUsageQuota o = byTenant.get(t.getId());
      Integer waOv = o == null ? null : o.getWhatsappMonthlyLimit();
      Integer invOv = o == null ? null : o.getInvoicesMonthlyLimit();
      out.add(
          new SalonQuota(
              t.getId(),
              t.getName(),
              waOv,
              invOv,
              waOv != null ? waOv : c.getWhatsappMonthlyPerSalon(),
              invOv != null ? invOv : c.getInvoicesMonthlyPerSalon(),
              wa.getOrDefault(t.getId(), 0L),
              inv.getOrDefault(t.getId(), 0L)));
    }
    out.sort((a, b) -> a.tenantName().compareToIgnoreCase(b.tenantName()));
    return new Overview(month.toString(), defaultsOf(c), out);
  }

  // ── WhatsApp: block at the quota, alert on the way ────────────────────────────────────────

  /** True when the salon already used its whole WhatsApp quota of the month. */
  public boolean whatsappQuotaReached(long tenantId) {
    int limit = limitsOf(tenantId).whatsapp();
    return limit > 0 && whatsappUsed(tenantId, currentMonth()) >= limit;
  }

  /** Alerts the platform that a salon hit the WhatsApp quota (called when a send is refused). */
  public void alertWhatsappReached(long tenantId) {
    safely(
        () -> {
          int limit = limitsOf(tenantId).whatsapp();
          raise(
              WHATSAPP_REACHED,
              tenantId,
              "alcanzó su cupo de WhatsApp del mes ("
                  + whatsappUsed(tenantId, currentMonth())
                  + " de "
                  + limit
                  + "): los avisos pasan a email");
        });
  }

  /** After Meta accepted one more message: warns near the quota and alerts when it is reached. */
  public void onWhatsappSent(long tenantId) {
    safely(
        () -> {
          int limit = limitsOf(tenantId).whatsapp();
          if (limit <= 0) {
            return;
          }
          long used = whatsappUsed(tenantId, currentMonth());
          if (used >= limit) {
            alertWhatsappReached(tenantId);
          } else if (used * 100 >= (long) limit * warnPercent()) {
            raise(
                WHATSAPP_WARN,
                tenantId,
                "va por " + used + " de " + limit + " mensajes de WhatsApp del mes");
          }
        });
  }

  // ── Invoices: alert only, never block ─────────────────────────────────────────────────────

  /**
   * After an invoice was issued: warns near the quota and alerts when it is exceeded. Never throws.
   */
  public void onInvoiceIssued(long tenantId) {
    safely(
        () -> {
          int limit = limitsOf(tenantId).invoices();
          if (limit <= 0) {
            return;
          }
          YearMonth month = currentMonth();
          long used = invoicesUsed(tenantId, month);
          if (used > limit) {
            raise(
                INVOICES_EXCEEDED,
                tenantId,
                "superó su cupo de facturas del mes ("
                    + used
                    + " de "
                    + limit
                    + "; las anuladas cuentan)");
          } else if (used * 100 >= (long) limit * warnPercent()) {
            raise(
                INVOICES_WARN,
                tenantId,
                "va por " + used + " de " + limit + " facturas del mes (las anuladas cuentan)");
          }
        });
  }

  // ── Plumbing ──────────────────────────────────────────────────────────────────────────────

  private void raise(String category, long tenantId, String what) {
    String name = tenants.findById(tenantId).map(Tenant::getName).orElse("#" + tenantId);
    alerts.raise(
        category,
        "salon:" + tenantId + ":" + currentMonth(),
        "El salón " + name + " " + what + ".");
  }

  private void safely(Runnable work) {
    try {
      work.run();
    } catch (RuntimeException e) {
      log.error("QUOTA check failed error={}", e.toString());
    }
  }
}
