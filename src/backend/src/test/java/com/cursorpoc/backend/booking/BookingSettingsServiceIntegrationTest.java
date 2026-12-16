package com.cursorpoc.backend.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.cursorpoc.backend.domain.BusinessProfile;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.FeatureFlag;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.ProfessionalSchedule;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceCategory;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.enums.ServiceKind;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.FeatureFlagRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.ProfessionalScheduleRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceCategoryRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.web.dto.BookingAddressResponse;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest.ProfessionalEntry;
import com.cursorpoc.backend.web.dto.BookingSettingsRequest;
import com.cursorpoc.backend.web.dto.BookingSettingsResponse;
import com.cursorpoc.backend.whatsapp.WhatsAppAccess;
import java.math.BigDecimal;
import java.time.LocalTime;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-02 against the real context: address and rules, what is bookable and who does what, the
 * readiness rule for turning bookings on, the WhatsApp section, and the isolation between salons.
 */
@SpringBootTest
@ActiveProfiles("test")
class BookingSettingsServiceIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();

  @Autowired BookingSettingsService service;
  @Autowired BookingSettingsRepository settingsRepository;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired ProfessionalRepository professionals;
  @Autowired ProfessionalScheduleRepository schedules;
  @Autowired ServiceCategoryRepository categories;
  @Autowired SalonServiceRepository services;
  @Autowired ClientRepository clients;
  @Autowired BusinessProfileRepository businessProfiles;
  @Autowired FeatureFlagRepository flags;

  private Tenant tenant;
  private Tenant other;
  private Professional ana;
  private SalonService corte;
  private SalonService tintura;
  private boolean waFlagBefore;

  @BeforeEach
  void setUp() {
    waFlagBefore =
        flags.findByFlagKey(WhatsAppAccess.FLAG).map(FeatureFlag::isEnabled).orElse(false);
    Tier tier = new Tier();
    tier.setName("t-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = tenant(tier, "Salón Uno");
    other = tenant(tier, "Salón Dos");
    ana = professional(tenant, "Ana");
    corte = service(tenant, "Corte");
    tintura = service(tenant, "Tintura");
  }

  @AfterEach
  void tearDown() {
    setFlag(WhatsAppAccess.FLAG, waFlagBefore);
  }

  private Tenant tenant(Tier tier, String name) {
    Tenant t = new Tenant();
    t.setName(name + " " + SEQ.incrementAndGet());
    t.setTier(tier);
    return tenants.save(t);
  }

  private Professional professional(Tenant t, String name) {
    Professional p = new Professional();
    p.setTenant(t);
    p.setFullName(name);
    p.setActive(true);
    return professionals.save(p);
  }

  private SalonService service(Tenant t, String name) {
    ServiceCategory cat = new ServiceCategory();
    cat.setTenant(t);
    cat.setName("Cat " + System.nanoTime());
    cat.setActive(true);
    cat = categories.save(cat);
    SalonService s = new SalonService();
    s.setTenant(t);
    s.setCategory(cat);
    s.setName(name);
    s.setPriceMinor(new BigDecimal("50000"));
    s.setDurationMinutes(30);
    s.setActive(true);
    return services.save(s);
  }

  private void workingHours(Professional p) {
    ProfessionalSchedule sc = new ProfessionalSchedule();
    sc.setProfessional(p);
    sc.setDayOfWeek((short) 1);
    sc.setStartTime(LocalTime.of(9, 0));
    sc.setEndTime(LocalTime.of(17, 0));
    schedules.save(sc);
  }

  private void setFlag(String key, boolean on) {
    FeatureFlag f = flags.findByFlagKey(key).orElseGet(FeatureFlag::new);
    f.setFlagKey(key);
    f.setEnabled(on);
    flags.save(f);
  }

  private static BookingSettingsRequest only(String slug, Boolean accepting) {
    return new BookingSettingsRequest(
        slug, accepting, null, null, null, null, null, null, null, null, null, null, null, null,
        null, null, null, null, null);
  }

  private static BookingSettingsRequest rules(
      Integer minNotice,
      Integer horizon,
      Integer step,
      Integer maxFuture,
      Integer expiry,
      Integer cancel) {
    return new BookingSettingsRequest(
        null, null, null, null, null, minNotice, horizon, step, maxFuture, null, null, expiry,
        cancel, null, null, null, null, null, null);
  }

  private static BookingSettingsRequest whatsapp(
      Boolean confirm, Boolean reminders, Boolean buttons, Boolean phone) {
    return new BookingSettingsRequest(
        null, null, null, null, null, null, null, null, null, null, null, null, null, null, null,
        confirm, reminders, buttons, phone);
  }

  private static void assertRejected(Runnable call, int status, String code) {
    assertThatThrownBy(call::run)
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> {
              assertThat(e.getStatusCode().value()).isEqualTo(status);
              assertThat(e.getReason()).isEqualTo(code);
            });
  }

  private BookingCatalogRequest fullCatalog() {
    return new BookingCatalogRequest(
        List.of(corte.getId()),
        List.of(new ProfessionalEntry(ana.getId(), true, List.of(corte.getId()))));
  }

  // ── Address and rules ──────────────────────────────────────────────────────────────────────

  @Test
  void aSalonThatNeverConfiguredItHasTheDocumentedDefaults() {
    BookingSettingsResponse r = service.get(tenant.getId());

    assertThat(r.slug()).isNull();
    assertThat(r.publicUrl()).isNull();
    assertThat(r.acceptingBookings()).isFalse();
    assertThat(r.serverConfigured()).isTrue();
    assertThat(r.minNoticeHours()).isEqualTo(2);
    assertThat(r.horizonDays()).isEqualTo(30);
    assertThat(r.stepMinutes()).isEqualTo(30);
    assertThat(r.maxFutureAppointments()).isEqualTo(3);
    assertThat(r.requireApproval()).isTrue(); // manual approval by default (D3)
    assertThat(r.approvalExpiryHours()).isEqualTo(4);
    assertThat(r.cancelDeadlineHours()).isEqualTo(12);
    assertThat(r.allowAnyProfessional()).isFalse();
    assertThat(r.showAddress()).isFalse();
    assertThat(r.showPhone()).isFalse();
    assertThat(r.readiness().ready()).isFalse();
    assertThat(r.readiness().missing()).containsExactly("SLUG", "SERVICE", "PROFESSIONAL");
  }

  @Test
  void theAddressIsNormalizedAndBecomesTheLink() {
    BookingAddressResponse r = service.setAddress(tenant.getId(), "  Salon-Bella  ");
    assertThat(r.slug()).isEqualTo("salon-bella");
    assertThat(r.publicUrl()).endsWith("/r/salon-bella");
    assertThat(service.get(tenant.getId()).slug()).isEqualTo("salon-bella");
    assertThat(service.getAddress(tenant.getId()).publicUrl()).endsWith("/r/salon-bella");
  }

  @Test
  void aSalonsOwnAdministratorCanNeverChangeTheAddress() {
    long t = tenant.getId();
    assertRejected(
        () -> service.update(t, only("salon-propio", null)), 403, "BOOKING_SLUG_PLATFORM_ONLY");
    assertRejected(() -> service.update(t, only("", null)), 403, "BOOKING_SLUG_PLATFORM_ONLY");
    assertThat(service.get(t).slug()).isNull();

    // Once the platform set it, the salon's saves of other fields leave it alone.
    service.setAddress(t, "definida");
    service.update(t, rules(1, 30, 30, 3, 4, 12));
    assertThat(service.get(t).slug()).isEqualTo("definida");
  }

  @Test
  void anInvalidAddressIsRefusedSayingWhichRuleItBroke() {
    long t = tenant.getId();
    // Length: too short, too long, empty.
    assertRejected(() -> service.setAddress(t, "ab"), 400, "BOOKING_SLUG_LENGTH_INVALID");
    assertRejected(() -> service.setAddress(t, "a".repeat(41)), 400, "BOOKING_SLUG_LENGTH_INVALID");
    assertRejected(() -> service.setAddress(t, ""), 400, "BOOKING_SLUG_LENGTH_INVALID");
    assertRejected(() -> service.setAddress(t, null), 400, "BOOKING_SLUG_LENGTH_INVALID");
    // Format: long enough, but spaces, accents, underscores or misplaced hyphens.
    assertRejected(() -> service.setAddress(t, "con espacios"), 400, "BOOKING_SLUG_FORMAT_INVALID");
    assertRejected(() -> service.setAddress(t, "salón-bella"), 400, "BOOKING_SLUG_FORMAT_INVALID");
    assertRejected(() -> service.setAddress(t, "salon_bella"), 400, "BOOKING_SLUG_FORMAT_INVALID");
    assertRejected(() -> service.setAddress(t, "-bella"), 400, "BOOKING_SLUG_FORMAT_INVALID");
    assertRejected(() -> service.setAddress(t, "be--lla"), 400, "BOOKING_SLUG_FORMAT_INVALID");
    // Reserved: valid shape and length, but a word the app uses.
    assertRejected(() -> service.setAddress(t, "admin"), 400, "BOOKING_SLUG_RESERVED");
    assertRejected(() -> service.setAddress(t, "Reservas"), 400, "BOOKING_SLUG_RESERVED");
    assertThat(service.get(t).slug()).isNull();
  }

  @Test
  void anUnknownSalonHasNoAddressToReadOrSet() {
    assertRejected(() -> service.getAddress(-1L), 404, "TENANT_NOT_FOUND");
    assertRejected(() -> service.setAddress(-1L, "no-existe"), 404, "TENANT_NOT_FOUND");
  }

  @Test
  void anAddressIsUniqueAcrossThePlatform_butYoursCanBeSavedAgain() {
    String slug = "unica-" + System.nanoTime();
    service.setAddress(tenant.getId(), slug);

    assertRejected(
        () -> service.setAddress(other.getId(), slug.toUpperCase()), 409, "BOOKING_SLUG_TAKEN");
    assertThat(service.setAddress(tenant.getId(), slug).slug()).isEqualTo(slug);
  }

  @Test
  void rulesAreCheckedAtTheirLimits() {
    long t = tenant.getId();
    BookingSettingsResponse ok = service.update(t, rules(0, 365, 60, 20, 72, 168));
    assertThat(ok.minNoticeHours()).isZero();
    assertThat(ok.horizonDays()).isEqualTo(365);
    assertThat(ok.stepMinutes()).isEqualTo(60);

    assertRejected(
        () -> service.update(t, rules(-1, null, null, null, null, null)),
        400,
        "BOOKING_MIN_NOTICE_INVALID");
    assertRejected(
        () -> service.update(t, rules(169, null, null, null, null, null)),
        400,
        "BOOKING_MIN_NOTICE_INVALID");
    assertRejected(
        () -> service.update(t, rules(null, 0, null, null, null, null)),
        400,
        "BOOKING_HORIZON_INVALID");
    assertRejected(
        () -> service.update(t, rules(null, 366, null, null, null, null)),
        400,
        "BOOKING_HORIZON_INVALID");
    assertRejected(
        () -> service.update(t, rules(null, null, 20, null, null, null)),
        400,
        "BOOKING_STEP_INVALID");
    assertRejected(
        () -> service.update(t, rules(null, null, null, 0, null, null)),
        400,
        "BOOKING_MAX_FUTURE_INVALID");
    assertRejected(
        () -> service.update(t, rules(null, null, null, null, 0, null)),
        400,
        "BOOKING_EXPIRY_INVALID");
    assertRejected(
        () -> service.update(t, rules(null, null, null, null, null, 169)),
        400,
        "BOOKING_CANCEL_DEADLINE_INVALID");
  }

  @Test
  void textsAndTheNoticeEmailAreChecked_andEmptyClearsThem() {
    long t = tenant.getId();
    BookingSettingsRequest welcome =
        new BookingSettingsRequest(
            null,
            null,
            "x".repeat(301),
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null);
    assertRejected(() -> service.update(t, welcome), 400, "BOOKING_WELCOME_TOO_LONG");
    BookingSettingsRequest email =
        new BookingSettingsRequest(
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            "no-es-un-email",
            null,
            null,
            null,
            null);
    assertRejected(() -> service.update(t, email), 400, "BOOKING_NOTIFY_EMAIL_INVALID");

    BookingSettingsRequest set =
        new BookingSettingsRequest(
            null,
            null,
            "Bienvenida",
            true,
            true,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            "Política",
            "avisos@salon.test",
            null,
            null,
            null,
            null);
    BookingSettingsResponse saved = service.update(t, set);
    assertThat(saved.welcomeMessage()).isEqualTo("Bienvenida");
    assertThat(saved.showAddress()).isTrue();
    assertThat(saved.notifyEmail()).isEqualTo("avisos@salon.test");

    BookingSettingsRequest clear =
        new BookingSettingsRequest(
            null, null, "", null, null, null, null, null, null, null, null, null, null, "", "",
            null, null, null, null);
    BookingSettingsResponse cleared = service.update(t, clear);
    assertThat(cleared.welcomeMessage()).isNull();
    assertThat(cleared.cancelPolicyText()).isNull();
    assertThat(cleared.notifyEmail()).isNull();
    assertThat(cleared.showAddress()).isTrue(); // untouched fields stay
  }

  // ── What is bookable ───────────────────────────────────────────────────────────────────────

  @Test
  void nothingIsBookableUntilTheAdministratorChooses_andOnlyActiveServices() {
    var catalog = service.catalog(tenant.getId());
    assertThat(catalog.services())
        .extracting(s -> s.name())
        .containsExactlyInAnyOrder("Corte", "Tintura");
    assertThat(catalog.services()).noneMatch(s -> s.bookable());
    assertThat(catalog.professionals()).noneMatch(p -> p.bookable());
    assertThat(catalog.professionals().get(0).hasSchedule()).isFalse();
  }

  @Test
  void aProductIsNeverOffered() {
    SalonService product = service(tenant, "Shampoo");
    product.setKind(ServiceKind.PRODUCT);
    services.save(product);
    assertThat(service.catalog(tenant.getId()).services())
        .extracting(s -> s.name())
        .doesNotContain("Shampoo");
    assertRejected(
        () ->
            service.updateCatalog(
                tenant.getId(), new BookingCatalogRequest(List.of(product.getId()), List.of())),
        400,
        "BOOKING_SERVICE_INVALID");
  }

  @Test
  void theCatalogIsReplacedAsAWhole() {
    long t = tenant.getId();
    var saved = service.updateCatalog(t, fullCatalog());
    assertThat(saved.services().stream().filter(s -> s.bookable()).map(s -> s.name()))
        .containsExactly("Corte");
    assertThat(saved.professionals().get(0).bookable()).isTrue();
    assertThat(saved.professionals().get(0).serviceIds()).containsExactly(corte.getId());

    // Replacing with nothing turns everything off again.
    var cleared = service.updateCatalog(t, new BookingCatalogRequest(List.of(), List.of()));
    assertThat(cleared.services()).noneMatch(s -> s.bookable());
    assertThat(cleared.professionals().get(0).bookable()).isFalse();
    assertThat(cleared.professionals().get(0).serviceIds()).isEmpty();
  }

  @Test
  void aProfessionalNeedsAtLeastOneBookableServiceShePerforms() {
    long t = tenant.getId();
    assertRejected(
        () ->
            service.updateCatalog(
                t,
                new BookingCatalogRequest(
                    List.of(corte.getId()),
                    List.of(new ProfessionalEntry(ana.getId(), true, List.of())))),
        400,
        "BOOKING_PROFESSIONAL_NO_SERVICES");
    // Tintura is not bookable, so she cannot be assigned to it.
    assertRejected(
        () ->
            service.updateCatalog(
                t,
                new BookingCatalogRequest(
                    List.of(corte.getId()),
                    List.of(new ProfessionalEntry(ana.getId(), true, List.of(tintura.getId()))))),
        400,
        "BOOKING_PROFESSIONAL_SERVICE_INVALID");
  }

  // ── Turning bookings on ────────────────────────────────────────────────────────────────────

  @Test
  void bookingsCannotBeTurnedOnUntilTheSalonCanTakeOne_andSaysWhatIsMissing() {
    long t = tenant.getId();
    assertRejected(() -> service.update(t, only(null, true)), 409, "BOOKING_NOT_READY");
    assertThat(service.get(t).acceptingBookings()).isFalse();

    service.setAddress(t, "lista-" + System.nanoTime());
    service.updateCatalog(t, fullCatalog());
    // The address and the catalog are there, but Ana has no working hours.
    assertThat(service.get(t).readiness().missing()).containsExactly("SCHEDULE");
    assertRejected(() -> service.update(t, only(null, true)), 409, "BOOKING_NOT_READY");

    workingHours(ana);
    assertThat(service.get(t).readiness().ready()).isTrue();
    assertThat(service.update(t, only(null, true)).acceptingBookings()).isTrue();
  }

  @Test
  void turningBookingsOffAlwaysWorks_andALiveSalonCannotBeLeftWithNothingToBook() {
    long t = tenant.getId();
    workingHours(ana);
    service.setAddress(t, "viva-" + System.nanoTime());
    service.updateCatalog(t, fullCatalog());
    service.update(t, only(null, true));

    // Removing everything bookable while accepting is refused and changes nothing.
    assertRejected(
        () -> service.updateCatalog(t, new BookingCatalogRequest(List.of(), List.of())),
        409,
        "BOOKING_NOT_READY");
    assertThat(service.catalog(t).services().stream().filter(s -> s.bookable())).hasSize(1);

    assertThat(service.update(t, only(null, false)).acceptingBookings()).isFalse();
    service.updateCatalog(t, new BookingCatalogRequest(List.of(), List.of())); // now it is fine
  }

  // ── WhatsApp section ───────────────────────────────────────────────────────────────────────

  @Test
  void withoutTheWhatsAppFlagTheSectionIsNotAvailable_andItsSwitchesAreRefused() {
    setFlag(WhatsAppAccess.FLAG, false);
    long t = tenant.getId();

    BookingSettingsResponse.Whatsapp wa = service.get(t).whatsapp();
    assertThat(wa.available()).isFalse();
    assertThat(wa.consentCount()).isZero();
    assertRejected(
        () -> service.update(t, whatsapp(true, null, null, null)),
        403,
        "WHATSAPP_REMINDERS_DISABLED");
  }

  @Test
  void theSwitchesAreOffByProductionDefault_andTheSalonsChoiceIsKept() {
    setFlag(WhatsAppAccess.FLAG, true);
    long t = tenant.getId();

    var saved = service.update(t, whatsapp(true, false, true, null)).whatsapp();
    assertThat(saved.available()).isTrue();
    assertThat(saved.bookingConfirmations()).isTrue();
    assertThat(saved.reminders()).isFalse();
    assertThat(saved.replyButtons()).isTrue();
    // A later change of one switch leaves the others as they were.
    var again = service.update(t, whatsapp(null, true, null, null)).whatsapp();
    assertThat(again.bookingConfirmations()).isTrue();
    assertThat(again.reminders()).isTrue();
  }

  @Test
  void showingTheSalonPhoneNeedsAPhoneInTheProfile() {
    setFlag(WhatsAppAccess.FLAG, true);
    long t = tenant.getId();
    assertThat(service.get(t).whatsapp().salonPhoneAvailable()).isFalse();
    assertRejected(
        () -> service.update(t, whatsapp(null, null, null, true)),
        409,
        "BOOKING_SALON_PHONE_MISSING");

    BusinessProfile profile = new BusinessProfile();
    profile.setTenant(tenant);
    profile.setBusinessName("Salón Uno");
    profile.setPhone("0981 123 456");
    businessProfiles.save(profile);

    var wa = service.update(t, whatsapp(null, null, null, true)).whatsapp();
    assertThat(wa.salonPhoneAvailable()).isTrue();
    assertThat(wa.showSalonPhone()).isTrue();
  }

  @Test
  void theSectionShowsHowManyClientsAgreedToReceiveWhatsApp() {
    setFlag(WhatsAppAccess.FLAG, true);
    clients.save(client(tenant, "Con consentimiento", true));
    clients.save(client(tenant, "Otra con consentimiento", true));
    clients.save(client(tenant, "Sin consentimiento", false));
    clients.save(client(other, "De otro salón", true));

    var wa = service.get(tenant.getId()).whatsapp();

    assertThat(wa.consentCount()).isEqualTo(2);
    assertThat(wa.clientCount()).isEqualTo(3);
  }

  private Client client(Tenant t, String name, boolean optIn) {
    Client c = new Client();
    c.setTenant(t);
    c.setFullName(name);
    c.setActive(true);
    c.setVisitCount(0);
    c.setWhatsappOptIn(optIn);
    return c;
  }

  // ── Isolation ──────────────────────────────────────────────────────────────────────────────

  @Test
  void aSalonNeverSeesOrChangesAnotherSalonsConfiguration() {
    service.setAddress(tenant.getId(), "mia-" + System.nanoTime());
    service.updateCatalog(tenant.getId(), fullCatalog());

    assertThat(service.get(other.getId()).slug()).isNull();
    assertThat(service.catalog(other.getId()).services()).isEmpty();
    // The other salon cannot make my professional or my service bookable.
    assertRejected(
        () ->
            service.updateCatalog(
                other.getId(), new BookingCatalogRequest(List.of(corte.getId()), List.of())),
        400,
        "BOOKING_SERVICE_INVALID");
    assertRejected(
        () ->
            service.updateCatalog(
                other.getId(),
                new BookingCatalogRequest(
                    List.of(), List.of(new ProfessionalEntry(ana.getId(), true, List.of())))),
        404,
        "PROFESSIONAL_NOT_FOUND");
    assertThat(service.catalog(tenant.getId()).professionals().get(0).bookable()).isTrue();
  }
}
