package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.WhatsAppPlatformConfig;
import com.cursorpoc.backend.domain.WhatsAppUsageDaily;
import com.cursorpoc.backend.quota.UsageQuotaService;
import com.cursorpoc.backend.repository.WhatsAppMessageRepository;
import com.cursorpoc.backend.repository.WhatsAppUsageDailyRepository;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.TreeMap;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * HU-WAP-08: what each salon sends. Counts every message that Meta accepted (per salon, day and
 * purpose), refuses to send once a daily cap is reached (the caller then falls back to email) and
 * tells the platform when a cap, a reminders threshold or an abnormal failure rate is hit. It never
 * calculates or charges any cost (criterio 5): only quantities.
 */
@Service
public class WhatsAppUsageService {

  private static final Logger log = LoggerFactory.getLogger(WhatsAppUsageService.class);

  public static final String OTP = "OTP";
  static final List<String> REMINDER_PURPOSES = List.of("REMINDER");

  /** Messages of one salon in a month, by purpose. */
  public record SalonUsage(long tenantId, long otp, long booking, long reminder, long other) {
    public long total() {
      return otp + booking + reminder + other;
    }
  }

  /** Today's totals by purpose (all salons). */
  public record Today(String date, Map<String, Long> byPurpose, long total) {}

  private final WhatsAppUsageDailyRepository usage;
  private final WhatsAppMessageRepository messages;
  private final WhatsAppPlatformConfigService config;
  private final PlatformAlertService alerts;
  private final FemmeTimeProperties timeProperties;
  private final PlatformTransactionManager txManager;
  private final UsageQuotaService quota;

  public WhatsAppUsageService(
      WhatsAppUsageDailyRepository usage,
      WhatsAppMessageRepository messages,
      WhatsAppPlatformConfigService config,
      PlatformAlertService alerts,
      FemmeTimeProperties timeProperties,
      PlatformTransactionManager txManager,
      UsageQuotaService quota) {
    this.txManager = txManager;
    this.quota = quota;
    this.usage = usage;
    this.messages = messages;
    this.config = config;
    this.alerts = alerts;
    this.timeProperties = timeProperties;
  }

  private LocalDate today() {
    return LocalDate.now(timeProperties.zoneId());
  }

  static String bucket(String purpose) {
    return switch (purpose == null ? "" : purpose) {
      case "OTP", "BOOKING", "REMINDER" -> purpose;
      default -> "OTHER";
    };
  }

  // ── Count ─────────────────────────────────────────────────────────────────────────────────

  /** One more message accepted by Meta for this salon and purpose. Never throws. */
  public void record(long tenantId, String purpose) {
    try {
      String p = bucket(purpose);
      LocalDate day = today();
      if (inNewTx(() -> usage.increment(tenantId, day, p)) == 0) {
        try {
          inNewTx(() -> usage.saveAndFlush(new WhatsAppUsageDaily(tenantId, day, p)));
        } catch (DataIntegrityViolationException raced) {
          // another thread created the row first: just add to it
        }
        inNewTx(() -> usage.increment(tenantId, day, p));
      }
      quota.onWhatsappSent(tenantId); // monthly quota: warns near it, alerts at it
      if (REMINDER_PURPOSES.contains(p)) {
        long n = usage.sumForSalon(tenantId, day, p);
        int threshold = config.get().getRemindersAlertPerSalonDay();
        if (threshold > 0 && n >= threshold) {
          alerts.raise(
              "WHATSAPP_REMINDERS_HIGH",
              "salon:" + tenantId + ":" + day,
              "The salon sent " + n + " reminders today (alert threshold " + threshold + ")");
        }
      }
    } catch (RuntimeException e) {
      log.error("WHATSAPP usage count failed tenantId={} error={}", tenantId, e.toString());
    }
  }

  /** Each counter step on its own transaction, so a lost race never poisons the caller's. */
  private <T> T inNewTx(java.util.function.Supplier<T> work) {
    TransactionTemplate t = new TransactionTemplate(txManager);
    t.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
    return t.execute(status -> work.get());
  }

  // ── Caps ──────────────────────────────────────────────────────────────────────────────────

  /**
   * Throws {@link WhatsAppErrorCode#MONTHLY_CAP_REACHED} when the salon used its monthly quota, and
   * {@link WhatsAppErrorCode#DAILY_CAP_REACHED} when a daily cap applies and is reached: the
   * salon's verification codes, the platform's verification codes, or every message of the
   * platform. The platform is alerted once per day and cap.
   */
  public void requireWithinCap(long tenantId, String purpose) {
    // The salon's monthly quota (every purpose): reached → the caller falls back to email.
    if (quota.whatsappQuotaReached(tenantId)) {
      quota.alertWhatsappReached(tenantId);
      throw new WhatsAppSendException(WhatsAppErrorCode.MONTHLY_CAP_REACHED);
    }
    WhatsAppPlatformConfig c = config.get();
    LocalDate day = today();
    String p = bucket(purpose);
    if (p.equals(OTP)) {
      if (c.getOtpPerSalonPerDay() > 0
          && usage.sumForSalon(tenantId, day, OTP) >= c.getOtpPerSalonPerDay()) {
        hit(
            "salon:" + tenantId + ":otp:" + day,
            "Salon " + tenantId + " reached its daily codes cap");
      }
      if (c.getOtpGlobalPerDay() > 0 && usage.sumGlobal(day, OTP) >= c.getOtpGlobalPerDay()) {
        hit("global:otp:" + day, "The platform reached its daily verification codes cap");
      }
    }
    if (c.getMessagesGlobalPerDay() > 0 && usage.sumGlobalAll(day) >= c.getMessagesGlobalPerDay()) {
      hit("global:messages:" + day, "The platform reached its daily messages cap");
    }
  }

  private void hit(String subject, String detail) {
    alerts.raise("WHATSAPP_CAP_REACHED", subject, detail);
    throw new WhatsAppSendException(WhatsAppErrorCode.DAILY_CAP_REACHED);
  }

  // ── Failures ──────────────────────────────────────────────────────────────────────────────

  /** An expired token or missing permission: the whole channel stops working. */
  public void onSendFailure(WhatsAppErrorCode code) {
    if (code == WhatsAppErrorCode.AUTH_FAILED) {
      alerts.raise(
          "WHATSAPP_CREDENTIAL_EXPIRED",
          "whatsapp",
          "Meta rejected the credential (expired token or missing permission)");
    }
  }

  /** Alerts when, over the last hour, an abnormal share of the messages sent failed. */
  @Transactional
  public void checkFailureRate(Instant now) {
    WhatsAppPlatformConfig c = config.get();
    Instant since = now.minus(Duration.ofHours(1));
    long attempted = messages.countAttemptedSince(since);
    if (c.getFailureRateMinMessages() <= 0 || attempted < c.getFailureRateMinMessages()) {
      return;
    }
    long failed = messages.countFailedSince(since);
    if (failed * 100 >= attempted * (long) c.getFailureRatePercent()) {
      alerts.raise(
          "WHATSAPP_HIGH_FAILURE_RATE",
          "whatsapp",
          failed + " of " + attempted + " messages failed in the last hour");
    } else {
      alerts.resolveAll("WHATSAPP_HIGH_FAILURE_RATE", "whatsapp");
    }
  }

  // ── Reports ───────────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public Today today(boolean unused) {
    LocalDate day = today();
    Map<String, Long> by = new TreeMap<>();
    for (String p : List.of("OTP", "BOOKING", "REMINDER", "OTHER")) {
      by.put(p, usage.sumGlobal(day, p));
    }
    return new Today(day.toString(), by, usage.sumGlobalAll(day));
  }

  /** The month of the salon's current day (the counters are kept by salon day). */
  public YearMonth currentMonth() {
    return YearMonth.from(today());
  }

  /** Monthly totals per salon and purpose (criterio 5). Quantities only. */
  @Transactional(readOnly = true)
  public List<SalonUsage> monthly(YearMonth month) {
    Map<Long, long[]> acc = new TreeMap<>();
    for (Object[] row : usage.totalsBetween(month.atDay(1), month.plusMonths(1).atDay(1))) {
      long tenantId = ((Number) row[0]).longValue();
      long n = ((Number) row[2]).longValue();
      long[] a = acc.computeIfAbsent(tenantId, k -> new long[4]);
      switch (String.valueOf(row[1])) {
        case "OTP" -> a[0] += n;
        case "BOOKING" -> a[1] += n;
        case "REMINDER" -> a[2] += n;
        default -> a[3] += n;
      }
    }
    List<SalonUsage> out = new ArrayList<>();
    acc.forEach((t, a) -> out.add(new SalonUsage(t, a[0], a[1], a[2], a[3])));
    return out;
  }
}
