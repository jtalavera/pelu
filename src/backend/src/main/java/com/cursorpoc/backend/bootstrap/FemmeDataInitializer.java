package com.cursorpoc.backend.bootstrap;

import com.cursorpoc.backend.domain.AppUser;
import com.cursorpoc.backend.domain.BusinessProfile;
import com.cursorpoc.backend.domain.FeatureFlag;
import com.cursorpoc.backend.domain.FiscalStamp;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.FeatureFlagRepository;
import com.cursorpoc.backend.repository.FiscalStampRepository;
import com.cursorpoc.backend.repository.TierRepository;
import java.time.LocalDate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Profile;
import org.springframework.security.crypto.password.PasswordEncoder;

@Configuration
public class FemmeDataInitializer {

  private static final Logger log = LoggerFactory.getLogger(FemmeDataInitializer.class);

  private final AppUserRepository appUserRepository;
  private final BusinessProfileRepository businessProfileRepository;
  private final FiscalStampRepository fiscalStampRepository;
  private final FeatureFlagRepository featureFlagRepository;
  private final TierRepository tierRepository;
  private final PasswordEncoder passwordEncoder;

  public FemmeDataInitializer(
      AppUserRepository appUserRepository,
      BusinessProfileRepository businessProfileRepository,
      FiscalStampRepository fiscalStampRepository,
      FeatureFlagRepository featureFlagRepository,
      TierRepository tierRepository,
      PasswordEncoder passwordEncoder) {
    this.appUserRepository = appUserRepository;
    this.businessProfileRepository = businessProfileRepository;
    this.fiscalStampRepository = fiscalStampRepository;
    this.featureFlagRepository = featureFlagRepository;
    this.tierRepository = tierRepository;
    this.passwordEncoder = passwordEncoder;
  }

  // HU-56: this runner used to also reconcile the salon catalog (categories/services) and client
  // list against static seed CSVs for the first tenant on every boot — that logic hard-deleted
  // clients that had gained real invoices/appointments since the CSV was last updated, tripping
  // fk_inv_client / fk_appt_client and crash-looping the container in prod (2026-07-14). HU-56
  // removed that reconciliation from system boot entirely. HU-58 went further and removed this
  // runner's own creation of a demo tenant + admin user too — per the PRD's "Sin seed hardcodeado"
  // (no tenant/user/service/client/professional is created automatically at boot, only the first
  // Platform Admin — see PlatformAdminBootstrap below). The Playwright e2e suite now provisions its
  // own tenant + tenant admin dynamically via the real Platform Admin API (see
  // e2e/global-setup.ts), the same way a real onboarding would, instead of relying on a
  // backend-seeded tenant id=1. What remains below (feature flags, tiers) is genuinely
  // tenant-independent platform configuration, not a specific tenant's business data — Flyway's
  // equivalent inserts (V28, V41, V43) don't reach the `e2e` profile (Flyway disabled there, JPA
  // create-drop only builds the schema), so this runner is what makes them exist for Playwright.
  // Re-enable this runner by setting femme.data-init.enabled=true (dev opt-in / e2e).
  @Bean
  @Profile("!test")
  @ConditionalOnProperty(name = "femme.data-init.enabled", havingValue = "true")
  CommandLineRunner femmeSeed() {
    return args -> {
      if (featureFlagRepository.findByFlagKey("GUIDED_TOUR").isEmpty()) {
        FeatureFlag guidedTour = new FeatureFlag();
        guidedTour.setFlagKey("GUIDED_TOUR");
        guidedTour.setEnabled(true);
        guidedTour.setDescription("Show guided tour tooltips on every screen");
        featureFlagRepository.save(guidedTour);
        log.info("Seeded feature flag GUIDED_TOUR (enabled=true)");
      }

      // SIFEN HU-22 (Fase 5): same idempotent seed as GUIDED_TOUR above. V28's Flyway INSERT only
      // reaches dev/prod (Flyway is disabled for the `e2e` profile, JPA create-drop only builds the
      // schema, not row data), so this runner is what actually makes the flag exist for Playwright.
      if (featureFlagRepository.findByFlagKey("SIFEN_ELECTRONIC_INVOICING").isEmpty()) {
        FeatureFlag sifenElectronicInvoicing = new FeatureFlag();
        sifenElectronicInvoicing.setFlagKey("SIFEN_ELECTRONIC_INVOICING");
        // Global default ON since the conjunctive-resolution change (V53): under global AND tier
        // AND tenant, a global OFF could no longer be lifted by a tier/tenant. Tenants that must
        // NOT route through SIFEN carry an explicit OFF at the tier or tenant level.
        sifenElectronicInvoicing.setEnabled(true);
        sifenElectronicInvoicing.setDescription(
            "Route new invoices through the SIFEN electronic-invoicing pipeline instead of the"
                + " traditional generator");
        featureFlagRepository.save(sifenElectronicInvoicing);
        log.info("Seeded feature flag SIFEN_ELECTRONIC_INVOICING (enabled=true)");
      }

      // SIFEN transmission channel: same flag as V76 (Flyway is disabled for `e2e`). Keep the
      // description in sync with V76.
      seedFlag(
          "SIFEN_SYNC_SUBMISSION",
          true,
          "SIFEN transmission channel. On \u2192 envío inmediato (synchronous SiRecepDE). Off at"
              + " any level \u2192 envío por lote (asynchronous SiRecepLoteDE + consulta-lote).");

      // Stock integration (HU-59): same flags as V69 (Flyway is disabled for `e2e`). STOCK_MODULE
      // starts OFF globally; STOCK_HOST_MOVEMENTS_ALLOW_NEGATIVE is deliberately not registered.
      seedFlag(
          "STOCK_MODULE",
          false,
          "The tenant has the stock module. Off \u2192 user API answers 403"
              + " STOCK_MODULE_DISABLED.");
      seedFlag("STOCK_PHYSICAL_COUNT", true, "Physical inventory (counts) available.");
      seedFlag("STOCK_TOURS", true, "Guided tours in the Stock SPA.");
      // Módulo de comisiones (HU-COM-11): same flag as V80, OFF globally until a Platform Admin
      // enables it (Flyway is disabled for `e2e`).
      seedFlag(
          "COMMISSIONS",
          false,
          "Commissions module (rules, accrual on invoice issue, settlements). Off -> API answers"
              + " 403 FEATURE_NOT_ENABLED.");

      // Asistente conversacional: same flag as V105, OFF globally until a Platform Admin enables it
      // (Flyway is disabled for `e2e`).
      seedFlag(
          "ASSISTANT_CHATBOT",
          false,
          "Conversational assistant in the side panel (queries; later invoicing and booking).");

      // Reserva online + canal WhatsApp: same flags as V107 / V108, OFF globally until a Platform
      // Admin enables them (Flyway is disabled for `e2e`).
      seedFlag(
          "ONLINE_BOOKING",
          false,
          "Online booking page for clients (public link, verification code, manage-your-appointment"
              + " link).");
      seedFlag(
          "WHATSAPP_REMINDERS",
          false,
          "WhatsApp channel: booking confirmations, reminders and replies (needs ONLINE_BOOKING).");

      // Ficha técnica y fórmulas (Épica B): same flag as V127, OFF globally until a Platform Admin
      // enables it (Flyway is disabled for `e2e`).
      seedFlag(
          "TECHNICAL_RECORD",
          false,
          "Technical record of each visit (templates, color formula, history and patch tests)"
              + " inside the service record.");

      // Comprobante no fiscal (tier Estándar): same flag as V97 (Flyway is disabled for `e2e`).
      seedFlag(
          "NON_FISCAL_RECEIPT",
          true,
          "Comprobante no fiscal (A4 o ticket 80 mm) cuando SIFEN no esta activo. Off -> el PDF del"
              + " comprobante responde 409 NON_FISCAL_RECEIPT_NOT_ENABLED.");

      // HU-37: the "create tenant" form needs at least one existing Tier to select from (HU-45's
      // full tier CRUD hasn't landed yet). V41's Flyway INSERT only reaches dev/prod the same way
      // V28's flag INSERT does above — Flyway is disabled for the `e2e` profile — so this runner
      // seeds the same default tier there too. HU-38 (editar tenant) needs a *second* tier to
      // exercise an actual tier change (V43's Flyway INSERT, mirrored here for the same reason).
      if (tierRepository.count() == 0) {
        Tier defaultTier = new Tier();
        defaultTier.setName("Estándar");
        defaultTier.setDescription("Tier por defecto.");
        tierRepository.save(defaultTier);
        log.info("Seeded default tier 'Estándar'");

        Tier premiumTier = new Tier();
        premiumTier.setName("Premium");
        premiumTier.setDescription("Tier con funcionalidades ampliadas.");
        tierRepository.save(premiumTier);
        log.info("Seeded tier 'Premium'");
      }
    };
  }

  // HU-57: the first-ever Platform Admin is now bootstrapped by PlatformAdminBootstrap, not here
  // — that bean runs on every boot regardless of femme.data-init.enabled (production never sets
  // that flag but still needs a way in), unlike this bean which stays opt-in dev/e2e-only. See
  // PlatformAdminBootstrap's javadoc and the PRD's "Sin seed hardcodeado" definition.
  @Bean
  @Profile("!test")
  CommandLineRunner platformAdminBootstrapRunner(PlatformAdminBootstrap platformAdminBootstrap) {
    return args -> platformAdminBootstrap.bootstrapIfNeeded();
  }

  public void seedDemoTenantData(Tenant tenant) {
    if (appUserRepository.findByEmail("isabelzymanscki@gmail.com").isEmpty()) {
      AppUser user = new AppUser();
      user.setTenant(tenant);
      user.setEmail("isabelzymanscki@gmail.com");
      user.setPasswordHash(passwordEncoder.encode("Demo123!"));
      user.setRole(UserRole.ADMIN);
      appUserRepository.save(user);
    }

    if (!businessProfileRepository.existsById(tenant.getId())) {
      BusinessProfile profile = new BusinessProfile();
      profile.setTenant(tenant);
      profile.setBusinessName(tenant.getName());
      businessProfileRepository.save(profile);
    }

    if (fiscalStampRepository.countByTenant_Id(tenant.getId()) == 0) {
      LocalDate today = LocalDate.now();
      FiscalStamp stamp = new FiscalStamp();
      stamp.setTenant(tenant);
      stamp.setStampNumber("12345678");
      stamp.setValidFrom(today.minusYears(1));
      stamp.setValidUntil(today.plusYears(2));
      stamp.setRangeFrom(1);
      stamp.setRangeTo(9_999_999);
      stamp.setNextEmissionNumber(1);
      stamp.setActive(true);
      stamp.setLockedAfterInvoice(false);
      fiscalStampRepository.save(stamp);
    }

    log.info(
        "Seeded demo admin user isabelzymanscki@gmail.com (password Demo123!) on tenant id={}",
        tenant.getId());
  }

  private void seedFlag(String key, boolean enabled, String description) {
    if (featureFlagRepository.findByFlagKey(key).isEmpty()) {
      FeatureFlag flag = new FeatureFlag();
      flag.setFlagKey(key);
      flag.setEnabled(enabled);
      flag.setDescription(description);
      featureFlagRepository.save(flag);
      log.info("Seeded feature flag {} (enabled={})", key, enabled);
    }
  }
}
