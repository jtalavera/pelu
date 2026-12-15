package com.cursorpoc.backend.quota;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.cursorpoc.backend.domain.AppUser;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.whatsapp.FakeFallbackEmailSender;
import com.cursorpoc.backend.whatsapp.PlatformAlertService;
import com.cursorpoc.backend.whatsapp.WhatsAppErrorCode;
import com.cursorpoc.backend.whatsapp.WhatsAppSendException;
import com.cursorpoc.backend.whatsapp.WhatsAppUsageService;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

/**
 * Monthly WhatsApp quota per salon against the real context: it counts every purpose, warns near
 * the quota, alerts (and emails the platform administrators) when it is reached, refuses the next
 * send with {@code MONTHLY_CAP_REACHED} (the caller falls back to email), never touches another
 * salon, and a salon's own quota beats the platform default.
 */
@SpringBootTest
@ActiveProfiles("test")
class UsageQuotaIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();

  @Autowired UsageQuotaService quota;
  @Autowired WhatsAppUsageService usage;
  @Autowired PlatformAlertService alerts;
  @Autowired FakeFallbackEmailSender emails;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired AppUserRepository users;

  private Tenant tenant;
  private Tenant other;
  private String adminEmail;
  private UsageQuotaService.Defaults originalDefaults;

  @BeforeEach
  void setUp() {
    originalDefaults = UsageQuotaService.defaultsOf(quota.config());
    emails.clear();
    Tier tier = new Tier();
    tier.setName("quota-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = newTenant(tier, "Salón Cupo Uno");
    other = newTenant(tier, "Salón Cupo Dos");
    adminEmail = "quota-admin-" + System.nanoTime() + "@example.com";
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
    quota.updateDefaults(originalDefaults);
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

  private long openAlerts(String category, Tenant t) {
    return alerts.listOpen().stream()
        .filter(a -> a.getCategory().equals(category))
        .filter(a -> a.getSubject().startsWith("salon:" + t.getId() + ":"))
        .count();
  }

  private void send(Tenant t, String purpose, int times) {
    for (int i = 0; i < times; i++) {
      usage.requireWithinCap(t.getId(), purpose);
      usage.record(t.getId(), purpose);
    }
  }

  @Test
  void reachingTheQuotaWarnsThenAlertsThenBlocksTheNextSend_everyPurposeCounts() {
    quota.setOverride(tenant.getId(), 5, null);

    send(tenant, "OTP", 1);
    send(tenant, "BOOKING", 2);
    send(tenant, "REMINDER", 1); // 4 of 5 = 80 %
    assertThat(openAlerts(UsageQuotaService.WHATSAPP_WARN, tenant)).isEqualTo(1);
    assertThat(openAlerts(UsageQuotaService.WHATSAPP_REACHED, tenant)).isZero();

    send(tenant, "OTHER", 1); // 5 of 5
    assertThat(openAlerts(UsageQuotaService.WHATSAPP_REACHED, tenant)).isEqualTo(1);
    assertThat(quota.whatsappUsed(tenant.getId(), quota.currentMonth())).isEqualTo(5);

    for (String purpose : new String[] {"OTP", "BOOKING", "REMINDER"}) {
      assertThatThrownBy(() -> usage.requireWithinCap(tenant.getId(), purpose))
          .isInstanceOfSatisfying(
              WhatsAppSendException.class,
              ex -> assertThat(ex.getCode()).isEqualTo(WhatsAppErrorCode.MONTHLY_CAP_REACHED));
    }
    // One open alert per salon and month, however many sends were refused.
    assertThat(openAlerts(UsageQuotaService.WHATSAPP_REACHED, tenant)).isEqualTo(1);
    // The platform owners are told by email, with the salon named.
    assertThat(emails.sentEmails())
        .anySatisfy(
            e -> {
              assertThat(e.to()).isEqualTo(adminEmail);
              assertThat(e.subject()).contains(UsageQuotaService.WHATSAPP_REACHED);
              assertThat(e.body()).contains(tenant.getName());
            });
  }

  @Test
  void anotherSalonIsNotAffected_andRaisingTheQuotaLetsTheSalonSendAgain() {
    quota.setOverride(tenant.getId(), 2, null);
    send(tenant, "BOOKING", 2);
    assertThatThrownBy(() -> usage.requireWithinCap(tenant.getId(), "BOOKING"))
        .isInstanceOf(WhatsAppSendException.class);

    usage.requireWithinCap(other.getId(), "BOOKING"); // the other salon is not affected

    quota.setOverride(tenant.getId(), 3, null);
    usage.requireWithinCap(tenant.getId(), "BOOKING"); // one more is allowed now
  }

  @Test
  void aSalonOwnQuotaBeatsTheDefault_andClearingItGoesBackToTheDefault() {
    quota.updateDefaults(new UsageQuotaService.Defaults(2, 0, 80));
    send(tenant, "BOOKING", 2);
    assertThatThrownBy(() -> usage.requireWithinCap(tenant.getId(), "BOOKING"))
        .isInstanceOf(WhatsAppSendException.class);

    quota.setOverride(tenant.getId(), 10, null);
    assertThat(quota.limitsOf(tenant.getId()).whatsapp()).isEqualTo(10);
    usage.requireWithinCap(tenant.getId(), "BOOKING");

    quota.setOverride(tenant.getId(), null, null);
    assertThat(quota.limitsOf(tenant.getId()).whatsapp()).isEqualTo(2);
    assertThatThrownBy(() -> usage.requireWithinCap(tenant.getId(), "BOOKING"))
        .isInstanceOf(WhatsAppSendException.class);
  }

  @Test
  void zeroMeansNoQuota() {
    quota.setOverride(tenant.getId(), 0, 0);
    send(tenant, "BOOKING", 6);
    usage.requireWithinCap(tenant.getId(), "BOOKING");
    assertThat(openAlerts(UsageQuotaService.WHATSAPP_WARN, tenant)).isZero();
    assertThat(openAlerts(UsageQuotaService.WHATSAPP_REACHED, tenant)).isZero();
  }

  @Test
  void invalidLimitsAreRejected_andAnUnknownSalonIs404() {
    for (int bad : new int[] {-1, 1_000_001}) {
      assertThatThrownBy(() -> quota.setOverride(tenant.getId(), bad, null))
          .isInstanceOfSatisfying(
              ResponseStatusException.class,
              ex -> assertThat(ex.getReason()).isEqualTo("INVALID_LIMIT"));
      assertThatThrownBy(() -> quota.updateDefaults(new UsageQuotaService.Defaults(bad, 0, 80)))
          .isInstanceOf(ResponseStatusException.class);
    }
    for (int badPercent : new int[] {0, 101}) {
      assertThatThrownBy(
              () -> quota.updateDefaults(new UsageQuotaService.Defaults(500, 0, badPercent)))
          .isInstanceOf(ResponseStatusException.class);
    }
    assertThatThrownBy(() -> quota.setOverride(987_654_321L, 1, 1))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            ex -> assertThat(ex.getReason()).isEqualTo("TENANT_NOT_FOUND"));
  }

  @Test
  void overviewListsEverySalonWithItsQuotaAndWhatItUsed() {
    quota.setOverride(tenant.getId(), 7, 9);
    send(tenant, "BOOKING", 3);

    var overview = quota.overview(quota.currentMonth());
    var mine =
        overview.salons().stream()
            .filter(s -> s.tenantId() == tenant.getId())
            .findFirst()
            .orElseThrow();
    assertThat(mine.whatsappLimit()).isEqualTo(7);
    assertThat(mine.invoicesLimit()).isEqualTo(9);
    assertThat(mine.whatsappOverride()).isEqualTo(7);
    assertThat(mine.whatsappUsed()).isEqualTo(3);
    assertThat(mine.invoicesUsed()).isZero();
    var theirs =
        overview.salons().stream()
            .filter(s -> s.tenantId() == other.getId())
            .findFirst()
            .orElseThrow();
    assertThat(theirs.whatsappOverride()).isNull();
    assertThat(theirs.whatsappLimit()).isEqualTo(overview.defaults().whatsappMonthlyPerSalon());
  }
}
