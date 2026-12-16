package com.cursorpoc.backend.whatsapp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.cursorpoc.backend.domain.AppUser;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.whatsapp.WhatsAppPlatformConfigService.Limits;
import java.time.YearMonth;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-WAP-08 against the real context: the counters per salon, day and purpose, the daily caps (the
 * caller falls back to email), the emergency switch, the number's health, the alerts emailed to the
 * platform administrators and the validation of the limits.
 */
@SpringBootTest
@ActiveProfiles("test")
class WhatsAppUsageIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();

  @Autowired WhatsAppUsageService usage;
  @Autowired WhatsAppPlatformConfigService config;
  @Autowired WhatsAppNumberHealthService health;
  @Autowired PlatformAlertService alerts;
  @Autowired WhatsAppAccess access;
  @Autowired FakeFallbackEmailSender emails;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired AppUserRepository users;

  private Limits original;
  private Tenant tenant;
  private Tenant other;
  private String adminEmail;

  @BeforeEach
  void setUp() {
    var c = config.get();
    original = WhatsAppPlatformConfigService.limitsOf(c);
    config.setEmergencyOff(false);
    emails.clear();
    Tier tier = new Tier();
    tier.setName("usage-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = newTenant(tier, "Salón Uno");
    other = newTenant(tier, "Salón Dos");
    adminEmail = "usage-admin-" + System.nanoTime() + "@example.com";
    AppUser admin = new AppUser();
    admin.setTenant(null);
    admin.setEmail(adminEmail);
    admin.setPasswordHash("irrelevant-hash-value");
    admin.setRole(UserRole.PLATFORM_ADMIN);
    admin.setEnabled(true);
    users.save(admin);
  }

  @AfterEach
  void tearDown() {
    config.updateLimits(original);
    config.setEmergencyOff(false);
    users.findByRole(UserRole.PLATFORM_ADMIN).stream()
        .filter(u -> u.getEmail().equals(adminEmail))
        .forEach(users::delete);
  }

  private Tenant newTenant(Tier tier, String name) {
    Tenant t = new Tenant();
    t.setName(name + " " + SEQ.incrementAndGet());
    t.setTier(tier);
    return tenants.save(t);
  }

  private Limits limits(int otpSalon, int otpGlobal, int messagesGlobal) {
    return new Limits(
        otpSalon,
        otpGlobal,
        messagesGlobal,
        original.remindersAlertPerSalonDay(),
        original.abusePhonesPerIpPerHour(),
        original.abusePhonesPerSalonPerHour(),
        original.failureRateMinMessages(),
        original.failureRatePercent());
  }

  private long openAlerts(String category) {
    return alerts.listOpen().stream().filter(a -> a.getCategory().equals(category)).count();
  }

  // ── Counters ───────────────────────────────────────────────────────────────────────────────

  @Test
  void messagesAreCountedPerSalonAndPurpose_andTheMonthlyReportSumsThem() {
    usage.record(tenant.getId(), "OTP");
    usage.record(tenant.getId(), "OTP");
    usage.record(tenant.getId(), "BOOKING");
    usage.record(tenant.getId(), "REMINDER");
    usage.record(tenant.getId(), "SOMETHING_ELSE");
    usage.record(other.getId(), "OTP");

    var report = usage.monthly(YearMonth.now(java.time.ZoneId.of("America/Asuncion")));

    var mine =
        report.stream().filter(r -> r.tenantId() == tenant.getId()).findFirst().orElseThrow();
    assertThat(mine.otp()).isEqualTo(2);
    assertThat(mine.booking()).isEqualTo(1);
    assertThat(mine.reminder()).isEqualTo(1);
    assertThat(mine.other()).isEqualTo(1);
    assertThat(mine.total()).isEqualTo(5);
    var theirs =
        report.stream().filter(r -> r.tenantId() == other.getId()).findFirst().orElseThrow();
    assertThat(theirs.total()).isEqualTo(1);
  }

  @Test
  void concurrentCountsOfTheSameCounterAreNotLost() throws Exception {
    var pool = java.util.concurrent.Executors.newFixedThreadPool(6);
    try {
      var tasks = new java.util.ArrayList<java.util.concurrent.Future<?>>();
      for (int i = 0; i < 12; i++) {
        tasks.add(pool.submit(() -> usage.record(tenant.getId(), "REMINDER")));
      }
      for (var t : tasks) {
        t.get();
      }
    } finally {
      pool.shutdown();
    }
    var mine =
        usage.monthly(YearMonth.now(java.time.ZoneId.of("America/Asuncion"))).stream()
            .filter(r -> r.tenantId() == tenant.getId())
            .findFirst()
            .orElseThrow();
    assertThat(mine.reminder()).isEqualTo(12);
  }

  // ── Caps ───────────────────────────────────────────────────────────────────────────────────

  @Test
  void theSalonCodesCapStopsOnlyThatSalon_andAlertsThePlatformByEmail() {
    config.updateLimits(limits(2, 1_000_000, 1_000_000));
    usage.record(tenant.getId(), "OTP");
    usage.requireWithinCap(tenant.getId(), "OTP"); // 1 of 2: still fine
    usage.record(tenant.getId(), "OTP");

    assertThatThrownBy(() -> usage.requireWithinCap(tenant.getId(), "OTP"))
        .isInstanceOf(WhatsAppSendException.class)
        .extracting(e -> ((WhatsAppSendException) e).getCode())
        .isEqualTo(WhatsAppErrorCode.DAILY_CAP_REACHED);
    usage.requireWithinCap(other.getId(), "OTP"); // the other salon is not affected

    assertThat(openAlerts("WHATSAPP_CAP_REACHED")).isGreaterThanOrEqualTo(1);
    assertThat(emails.sentEmails())
        .anySatisfy(
            m -> {
              assertThat(m.to()).isEqualTo(adminEmail);
              assertThat(m.subject()).contains("WHATSAPP_CAP_REACHED");
            });
  }

  @Test
  void anAlertIsEmailedOnlyTheFirstTimeWhileItStaysOpen() {
    config.updateLimits(limits(1, 1_000_000, 1_000_000));
    usage.record(tenant.getId(), "OTP");
    for (int i = 0; i < 3; i++) {
      assertThatThrownBy(() -> usage.requireWithinCap(tenant.getId(), "OTP"))
          .isInstanceOf(WhatsAppSendException.class);
    }
    long toAdmin =
        emails.sentEmails().stream()
            .filter(m -> m.to().equals(adminEmail) && m.body().contains("salon:" + tenant.getId()))
            .count();
    assertThat(toAdmin).isEqualTo(1);
  }

  @Test
  void theGlobalMessagesCapStopsEveryPurpose() {
    config.updateLimits(limits(1_000_000, 1_000_000, 1));
    usage.record(tenant.getId(), "REMINDER");

    assertThatThrownBy(() -> usage.requireWithinCap(other.getId(), "REMINDER"))
        .isInstanceOf(WhatsAppSendException.class);
    assertThatThrownBy(() -> usage.requireWithinCap(other.getId(), "BOOKING"))
        .isInstanceOf(WhatsAppSendException.class);
  }

  @Test
  void aCapOfZeroMeansNoCap() {
    config.updateLimits(limits(0, 0, 0));
    for (int i = 0; i < 5; i++) {
      usage.record(tenant.getId(), "OTP");
    }
    usage.requireWithinCap(tenant.getId(), "OTP");
  }

  // ── Emergency switch ───────────────────────────────────────────────────────────────────────

  @Test
  void theEmergencySwitchTurnsTheChannelOffAtOnce_andBackOn() {
    assertThat(config.isEmergencyOff()).isFalse();

    config.setEmergencyOff(true);
    assertThat(config.isEmergencyOff()).isTrue();
    assertThat(access.isChannelAvailable(tenant.getId())).isFalse();
    assertThatThrownBy(() -> access.requireAvailable(tenant.getId()))
        .isInstanceOf(WhatsAppSendException.class)
        .extracting(e -> ((WhatsAppSendException) e).getCode())
        .isEqualTo(WhatsAppErrorCode.CHANNEL_UNAVAILABLE);
    assertThat(openAlerts("WHATSAPP_EMERGENCY_OFF")).isEqualTo(1);

    config.setEmergencyOff(false);
    assertThat(config.isEmergencyOff()).isFalse();
    assertThat(openAlerts("WHATSAPP_EMERGENCY_OFF")).isZero();
  }

  // ── Number health ──────────────────────────────────────────────────────────────────────────

  @Test
  void aDowngradeOrFlagIsKeptAndAlerts_anUpgradeClearsIt() {
    health.apply("DOWNGRADE", "TIER_1K");
    var h = health.get();
    assertThat(h.getQuality()).isEqualTo("YELLOW");
    assertThat(h.getMessagingLimit()).isEqualTo("TIER_1K");
    assertThat(h.getLastEvent()).isEqualTo("DOWNGRADE");
    assertThat(openAlerts("WHATSAPP_NUMBER_QUALITY_LOW")).isEqualTo(1);

    health.apply("FLAGGED", null);
    assertThat(health.get().getQuality()).isEqualTo("RED");
    assertThat(health.get().getMessagingLimit()).isEqualTo("TIER_1K"); // kept

    health.apply("UPGRADE", "TIER_10K");
    assertThat(health.get().getQuality()).isEqualTo("GREEN");
    assertThat(health.get().getMessagingLimit()).isEqualTo("TIER_10K");
    assertThat(openAlerts("WHATSAPP_NUMBER_QUALITY_LOW")).isZero();
  }

  // ── Credential ─────────────────────────────────────────────────────────────────────────────

  @Test
  void anAuthFailureAlertsThatTheCredentialExpired_otherFailuresDoNot() {
    usage.onSendFailure(WhatsAppErrorCode.TRANSIENT);
    assertThat(openAlerts("WHATSAPP_CREDENTIAL_EXPIRED")).isZero();

    usage.onSendFailure(WhatsAppErrorCode.AUTH_FAILED);
    assertThat(openAlerts("WHATSAPP_CREDENTIAL_EXPIRED")).isEqualTo(1);
    alerts.resolveAll("WHATSAPP_CREDENTIAL_EXPIRED", "whatsapp");
  }

  // ── Limits ─────────────────────────────────────────────────────────────────────────────────

  @Test
  void limitsAreValidated() {
    for (Limits bad :
        new Limits[] {
          new Limits(-1, 1, 1, 1, 1, 1, 1, 1),
          new Limits(1, 1_000_001, 1, 1, 1, 1, 1, 1),
          new Limits(1, 1, 1, 1, 1, 1, 1, 101),
        }) {
      assertThatThrownBy(() -> config.updateLimits(bad))
          .isInstanceOf(ResponseStatusException.class)
          .hasMessageContaining("INVALID_LIMIT");
    }
  }
}
