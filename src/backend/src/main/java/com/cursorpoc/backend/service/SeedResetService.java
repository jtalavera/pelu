package com.cursorpoc.backend.service;

import com.cursorpoc.backend.bootstrap.FemmeDataInitializer;
import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.TenantFeatureFlag;
import com.cursorpoc.backend.repository.AppUserActivationTokenRepository;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.repository.AppUserTourStateRepository;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.BookingOtpRepository;
import com.cursorpoc.backend.repository.BookingProfessionalServiceRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.CashMovementRepository;
import com.cursorpoc.backend.repository.CashSessionRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.FiscalStampRepository;
import com.cursorpoc.backend.repository.InvoiceLateTipRepository;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.repository.ManualTipRepository;
import com.cursorpoc.backend.repository.PasswordResetTokenRepository;
import com.cursorpoc.backend.repository.ProfessionalActivationTokenRepository;
import com.cursorpoc.backend.repository.ProfessionalBreakRepository;
import com.cursorpoc.backend.repository.ProfessionalPinLockRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.ProfessionalScheduleRepository;
import com.cursorpoc.backend.repository.ProfessionalTimeOffRepository;
import com.cursorpoc.backend.repository.SalonClosureRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceCategoryRepository;
import com.cursorpoc.backend.repository.ServiceRecordRepository;
import com.cursorpoc.backend.repository.SharedDeviceRepository;
import com.cursorpoc.backend.repository.SifenCertificateRepository;
import com.cursorpoc.backend.repository.SifenNumberVoidingEventRepository;
import com.cursorpoc.backend.repository.TenantFeatureFlagRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TipWithdrawalRepository;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Backs the e2e/dev-only {@code POST /api/admin/seed/reset} endpoint (gated behind {@code
 * femme.data-init.enabled}, disabled in production). HU-58: this tenant is no longer created by a
 * hardcoded backend boot seed — the Playwright suite provisions it dynamically via the real
 * Platform Admin tenant-creation API in {@code e2e/global-setup.ts}, and it becomes id=1 simply by
 * being the first tenant created in each run's fresh, empty database.
 */
@Service
public class SeedResetService {

  private static final Logger log = LoggerFactory.getLogger(SeedResetService.class);
  private static final long DEMO_TENANT_ID = 1L;
  private static final String SIFEN_FLAG_KEY = "SIFEN_ELECTRONIC_INVOICING";

  private final TenantRepository tenantRepository;
  private final AppUserRepository appUserRepository;
  private final BusinessProfileRepository businessProfileRepository;
  private final FiscalStampRepository fiscalStampRepository;
  private final TenantFeatureFlagRepository tenantFeatureFlagRepository;
  private final ServiceCategoryRepository serviceCategoryRepository;
  private final SalonServiceRepository salonServiceRepository;
  private final ProfessionalRepository professionalRepository;
  private final ProfessionalScheduleRepository professionalScheduleRepository;
  private final ProfessionalBreakRepository professionalBreakRepository;
  private final ProfessionalActivationTokenRepository professionalActivationTokenRepository;
  private final ProfessionalPinLockRepository professionalPinLockRepository;
  private final SharedDeviceRepository sharedDeviceRepository;
  private final AppUserActivationTokenRepository appUserActivationTokenRepository;
  private final ClientRepository clientRepository;
  private final AppointmentRepository appointmentRepository;
  private final InvoiceRepository invoiceRepository;
  private final ServiceRecordRepository serviceRecordRepository;
  private final com.cursorpoc.backend.repository.TechnicalEntryRepository technicalEntryRepository;
  private final com.cursorpoc.backend.repository.TechnicalSettingsRepository
      technicalSettingsRepository;
  private final CashSessionRepository cashSessionRepository;
  private final CashMovementRepository cashMovementRepository;
  private final PasswordResetTokenRepository passwordResetTokenRepository;
  private final AppUserTourStateRepository appUserTourStateRepository;
  private final TipWithdrawalRepository tipWithdrawalRepository;
  private final ManualTipRepository manualTipRepository;
  private final InvoiceLateTipRepository invoiceLateTipRepository;
  private final SifenNumberVoidingEventRepository sifenNumberVoidingEventRepository;
  private final SifenCertificateRepository sifenCertificateRepository;
  private final BookingProfessionalServiceRepository bookingProfessionalServiceRepository;
  private final ProfessionalTimeOffRepository professionalTimeOffRepository;
  private final SalonClosureRepository salonClosureRepository;
  private final BookingOtpRepository bookingOtpRepository;
  private final com.cursorpoc.backend.repository.WhatsAppUsageDailyRepository
      whatsAppUsageDailyRepository;
  private final FemmeDataInitializer femmeDataInitializer;

  public SeedResetService(
      TenantRepository tenantRepository,
      AppUserRepository appUserRepository,
      BusinessProfileRepository businessProfileRepository,
      FiscalStampRepository fiscalStampRepository,
      TenantFeatureFlagRepository tenantFeatureFlagRepository,
      ServiceCategoryRepository serviceCategoryRepository,
      SalonServiceRepository salonServiceRepository,
      ProfessionalRepository professionalRepository,
      ProfessionalScheduleRepository professionalScheduleRepository,
      ProfessionalBreakRepository professionalBreakRepository,
      ProfessionalActivationTokenRepository professionalActivationTokenRepository,
      ProfessionalPinLockRepository professionalPinLockRepository,
      SharedDeviceRepository sharedDeviceRepository,
      AppUserActivationTokenRepository appUserActivationTokenRepository,
      ClientRepository clientRepository,
      AppointmentRepository appointmentRepository,
      InvoiceRepository invoiceRepository,
      ServiceRecordRepository serviceRecordRepository,
      com.cursorpoc.backend.repository.TechnicalEntryRepository technicalEntryRepository,
      com.cursorpoc.backend.repository.TechnicalSettingsRepository technicalSettingsRepository,
      CashSessionRepository cashSessionRepository,
      CashMovementRepository cashMovementRepository,
      PasswordResetTokenRepository passwordResetTokenRepository,
      AppUserTourStateRepository appUserTourStateRepository,
      TipWithdrawalRepository tipWithdrawalRepository,
      ManualTipRepository manualTipRepository,
      InvoiceLateTipRepository invoiceLateTipRepository,
      SifenNumberVoidingEventRepository sifenNumberVoidingEventRepository,
      SifenCertificateRepository sifenCertificateRepository,
      BookingProfessionalServiceRepository bookingProfessionalServiceRepository,
      ProfessionalTimeOffRepository professionalTimeOffRepository,
      SalonClosureRepository salonClosureRepository,
      BookingOtpRepository bookingOtpRepository,
      com.cursorpoc.backend.repository.WhatsAppUsageDailyRepository whatsAppUsageDailyRepository,
      FemmeDataInitializer femmeDataInitializer) {
    this.bookingProfessionalServiceRepository = bookingProfessionalServiceRepository;
    this.professionalTimeOffRepository = professionalTimeOffRepository;
    this.salonClosureRepository = salonClosureRepository;
    this.bookingOtpRepository = bookingOtpRepository;
    this.whatsAppUsageDailyRepository = whatsAppUsageDailyRepository;
    this.tenantRepository = tenantRepository;
    this.appUserRepository = appUserRepository;
    this.businessProfileRepository = businessProfileRepository;
    this.fiscalStampRepository = fiscalStampRepository;
    this.tenantFeatureFlagRepository = tenantFeatureFlagRepository;
    this.serviceCategoryRepository = serviceCategoryRepository;
    this.salonServiceRepository = salonServiceRepository;
    this.professionalRepository = professionalRepository;
    this.professionalScheduleRepository = professionalScheduleRepository;
    this.professionalBreakRepository = professionalBreakRepository;
    this.professionalActivationTokenRepository = professionalActivationTokenRepository;
    this.professionalPinLockRepository = professionalPinLockRepository;
    this.sharedDeviceRepository = sharedDeviceRepository;
    this.appUserActivationTokenRepository = appUserActivationTokenRepository;
    this.clientRepository = clientRepository;
    this.appointmentRepository = appointmentRepository;
    this.invoiceRepository = invoiceRepository;
    this.serviceRecordRepository = serviceRecordRepository;
    this.technicalEntryRepository = technicalEntryRepository;
    this.technicalSettingsRepository = technicalSettingsRepository;
    this.cashSessionRepository = cashSessionRepository;
    this.cashMovementRepository = cashMovementRepository;
    this.passwordResetTokenRepository = passwordResetTokenRepository;
    this.appUserTourStateRepository = appUserTourStateRepository;
    this.tipWithdrawalRepository = tipWithdrawalRepository;
    this.manualTipRepository = manualTipRepository;
    this.invoiceLateTipRepository = invoiceLateTipRepository;
    this.sifenNumberVoidingEventRepository = sifenNumberVoidingEventRepository;
    this.sifenCertificateRepository = sifenCertificateRepository;
    this.femmeDataInitializer = femmeDataInitializer;
  }

  @Transactional
  public void resetDemoTenant() {
    log.info("POST /api/admin/seed/reset tenantId={} — starting reset", DEMO_TENANT_ID);

    Tenant tenant =
        tenantRepository
            .findById(DEMO_TENANT_ID)
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.INTERNAL_SERVER_ERROR, "DEMO_TENANT_NOT_FOUND"));

    long deletedPasswordTokens =
        passwordResetTokenRepository.deleteByUser_Tenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} password_reset_tokens", deletedPasswordTokens);

    long deletedActivationTokens =
        professionalActivationTokenRepository.deleteByProfessional_Tenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} professional_activation_tokens", deletedActivationTokens);

    long deletedAppointments = appointmentRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} appointments", deletedAppointments);

    // Must run before deleting invoices, cash sessions and professionals below: invoice_late_tips
    // has
    // FKs to all three.
    long deletedLateTips = invoiceLateTipRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} invoice_late_tips", deletedLateTips);

    List<Invoice> invoices = invoiceRepository.findAllByTenant_Id(DEMO_TENANT_ID);
    invoiceRepository.deleteAll(invoices);
    log.info("Deleted {} invoices (with lines and payment allocations)", invoices.size());

    // Must run before deleting clients/services/professionals below: service_records (and its
    // lines/tips, cascaded at the DB level) reference all three and would otherwise trip their FKs.
    // Épica B: the technical records and the salon's technical settings hang from the fichas and
    // the tenant (FKs): they go first.
    long deletedTechnicalEntries = technicalEntryRepository.deleteByTenantId(DEMO_TENANT_ID);
    log.info("Deleted {} technical_entries", deletedTechnicalEntries);
    technicalSettingsRepository.deleteById(DEMO_TENANT_ID);
    long deletedServiceRecords = serviceRecordRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} service_records (with lines and tips)", deletedServiceRecords);

    // Must run before deleting cash_sessions below: cash_movements has a non-nullable FK to it.
    long deletedCashMovements = cashMovementRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} cash_movements", deletedCashMovements);

    long deletedCashSessions = cashSessionRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} cash_sessions", deletedCashSessions);

    // Must run before deleting professionals below: tip_withdrawals has a FK to professionals.
    long deletedTipWithdrawals = tipWithdrawalRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} tip_withdrawals", deletedTipWithdrawals);

    // Same reason: manual_tips has FKs to professionals and app_users.
    long deletedManualTips = manualTipRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} manual_tips", deletedManualTips);

    // HU-66: PIN locks reference professionals and shared devices; devices reference the tenant.
    long deletedPinLocks =
        professionalPinLockRepository.deleteByProfessional_Tenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} professional_pin_locks", deletedPinLocks);
    long deletedDevices = sharedDeviceRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} shared_devices", deletedDevices);

    // RSV-02: which services each professional does (FKs to professionals and services).
    long deletedBookingServices =
        bookingProfessionalServiceRepository.deleteAllByTenantId(DEMO_TENANT_ID);
    log.info("Deleted {} booking_professional_services", deletedBookingServices);

    // RSV-01: absences reference professionals (FK), so they go first; closures belong to the
    // tenant.
    long deletedTimeOff = professionalTimeOffRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} professional_time_off", deletedTimeOff);
    long deletedClosures = salonClosureRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} salon_closures", deletedClosures);

    // RSV-05: verification codes belong to the tenant (FK).
    long deletedOtps = bookingOtpRepository.deleteByTenantId(DEMO_TENANT_ID);
    log.info("Deleted {} booking_otp", deletedOtps);

    // HU-WAP-08: the salon's WhatsApp consumption counters (FK).
    long deletedUsage = whatsAppUsageDailyRepository.deleteByTenantId(DEMO_TENANT_ID);
    log.info("Deleted {} whatsapp_usage_daily", deletedUsage);

    long deletedSchedules =
        professionalScheduleRepository.deleteByProfessional_Tenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} professional_schedules", deletedSchedules);

    // HU-79: daily breaks of the professionals (FK).
    long deletedBreaks = professionalBreakRepository.deleteByProfessional_Tenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} professional_breaks", deletedBreaks);

    long deletedProfessionals = professionalRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} professionals", deletedProfessionals);

    long deletedServices = salonServiceRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} services", deletedServices);

    long deletedCategories = serviceCategoryRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} service_categories", deletedCategories);

    // Safety net: findAllByTenant_Id above only catches invoices whose own tenant_id
    // matches. An invoice created concurrently (e.g. by a live demo visitor) or with a
    // mismatched tenant_id can still reference a demo-tenant client and would otherwise
    // trip fk_inv_client on the client delete below.
    List<Invoice> strayInvoices = invoiceRepository.findAllByClient_Tenant_Id(DEMO_TENANT_ID);
    if (!strayInvoices.isEmpty()) {
      invoiceRepository.deleteAll(strayInvoices);
      log.info("Deleted {} stray invoices referencing demo-tenant clients", strayInvoices.size());
    }

    long deletedClients = clientRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} clients", deletedClients);

    long deletedTenantFlags = tenantFeatureFlagRepository.deleteByTenantId(DEMO_TENANT_ID);
    log.info("Deleted {} tenant_feature_flags", deletedTenantFlags);

    // Must run before deleting fiscal_stamps below: sifen_number_voiding_events has a real FK to
    // fiscal_stamps (unlike its plain, unenforced invoice_id column), and a stamp can carry
    // voiding rows without ever having been invoiced against (e.g. RT-25's manual-voiding tests).
    long deletedVoidingEvents = sifenNumberVoidingEventRepository.deleteByTenantId(DEMO_TENANT_ID);
    log.info("Deleted {} sifen_number_voiding_events", deletedVoidingEvents);

    // Only unlocked (never-invoiced) stamps are reseedable placeholders. A stamp already
    // referenced by a real invoice (lockedAfterInvoice=true, e.g. tenant 1's real SIFEN timbrado)
    // must survive a reset — deleting it would let FemmeDataInitializer recreate the fake
    // "12345678" placeholder with nextEmissionNumber back at 1, reintroducing SIFEN
    // dCodRes=1002 "Documento electrónico duplicado" the next time an invoice is submitted.
    long deletedFiscalStamps =
        fiscalStampRepository.deleteByTenant_IdAndLockedAfterInvoiceFalse(DEMO_TENANT_ID);
    log.info("Deleted {} fiscal_stamps", deletedFiscalStamps);

    businessProfileRepository.deleteById(DEMO_TENANT_ID);
    log.info("Deleted business_profile for tenant id={}", DEMO_TENANT_ID);

    // Must run before deleting app_users: app_user_tour_state has a FK to app_users.
    long deletedTourState = appUserTourStateRepository.deleteByUser_Tenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} app_user_tour_state", deletedTourState);

    // HU-41: must also run before deleting app_users — app_user_activation_tokens has a FK to
    // app_users too (Platform-Admin-invited tenant ADMIN users).
    long deletedAppUserActivationTokens =
        appUserActivationTokenRepository.deleteByAppUser_Tenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} app_user_activation_tokens", deletedAppUserActivationTokens);

    // Must also run before deleting app_users — sifen_certificates has a FK to the uploader.
    long deletedCertificates = sifenCertificateRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} sifen_certificates", deletedCertificates);

    long deletedUsers = appUserRepository.deleteByTenant_Id(DEMO_TENANT_ID);
    log.info("Deleted {} app_users", deletedUsers);

    // HU-58: this used to also reconcile the catalog/clients against static seed CSVs (via the
    // now-removed DemoTenantCatalogSeedService) — that hardcoded a specific tenant's business data,
    // which the PRD's "Sin seed hardcodeado" forbids. Reset now only restores login capability
    // (the admin user), leaving the catalog empty; the e2e suite that needs a tenant WITH a
    // catalog seeds it itself via the real API/Excel-import flows (see e2e/global-setup.ts and
    // e2e/fixtures/api.ts's seedCategoryServiceProfessional/seedClient helpers).
    femmeDataInitializer.seedDemoTenantData(tenant);

    // Since V53 (conjunctive resolution) the global SIFEN_ELECTRONIC_INVOICING default is ON, so
    // without a tenant-level OFF the demo tenant would route every invoice through the SIFEN
    // pipeline. The delete above wiped the baseline that e2e/global-setup.ts sets on first
    // provision — re-establish it so the demo tenant defaults to traditional invoicing after a
    // reset (SIFEN specs still flip this to true via /api/admin/feature-flags/tenants/1/...).
    TenantFeatureFlag sifenBaseline = new TenantFeatureFlag();
    sifenBaseline.setTenantId(DEMO_TENANT_ID);
    sifenBaseline.setFlagKey(SIFEN_FLAG_KEY);
    sifenBaseline.setEnabled(false);
    tenantFeatureFlagRepository.save(sifenBaseline);
    log.info("Restored demo tenant {} baseline (SIFEN off)", DEMO_TENANT_ID);

    log.info("POST /api/admin/seed/reset tenantId={} — reset complete", DEMO_TENANT_ID);
  }
}
