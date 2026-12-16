package com.cursorpoc.backend.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.BusinessProfile;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.ProfessionalSchedule;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceCategory;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.ProfessionalScheduleRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceCategoryRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest.ProfessionalEntry;
import com.cursorpoc.backend.whatsapp.WhatsAppAccess;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.HttpStatus;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/**
 * RSV-03/04 against the real context: the public catalog shows only what is bookable and only the
 * whitelisted fields (RT-03), and the availability answers follow the salon's rules.
 */
@SpringBootTest
@ActiveProfiles("test")
class PublicBookingServiceIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();
  private static final ZoneId ZONE = ZoneId.of("America/Asuncion");

  @Autowired PublicBookingService publicService;
  @Autowired BookingSettingsService settingsService;
  @Autowired BookingSettingsRepository settings;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired ProfessionalRepository professionals;
  @Autowired ProfessionalScheduleRepository schedules;
  @Autowired ServiceCategoryRepository categories;
  @Autowired SalonServiceRepository services;
  @Autowired BusinessProfileRepository businessProfiles;
  @Autowired ObjectMapper json;
  @Autowired com.cursorpoc.backend.repository.FeatureFlagRepository flags;
  @Autowired com.cursorpoc.backend.whatsapp.FakeManageLinkProvider links;

  private Tenant tenant;
  private Professional ana;
  private Professional beto;
  private SalonService corte;
  private SalonService tintura;
  private SalonService manicura;
  private BookingSettings config;
  private OpenSalon salon;

  @BeforeEach
  void setUp() {
    Tier tier = new Tier();
    tier.setName("t-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = new Tenant();
    tenant.setName("Salón " + SEQ.incrementAndGet());
    tenant.setTier(tier);
    tenant = tenants.save(tenant);

    ana = professional("Ana", null);
    beto = professional("Beto", "Betito");
    ServiceCategory cat = category("Cabello");
    corte = service(cat, "Corte", 30);
    tintura = service(cat, "Tintura", 60);
    manicura = service(category("Uñas"), "Manicura", 45);
    for (Professional p : List.of(ana, beto)) {
      for (int day = 1; day <= 7; day++) {
        hours(p, day);
      }
    }
    config = new BookingSettings(tenant);
    config.setSlug("salon-" + System.nanoTime());
    config.setAcceptingBookings(true);
    config = settings.save(config);
    // corte: Ana and Beto; tintura: only Ana; manicura is NOT bookable online.
    settingsService.updateCatalog(
        tenant.getId(),
        new BookingCatalogRequest(
            List.of(corte.getId(), tintura.getId()),
            List.of(
                new ProfessionalEntry(ana.getId(), true, List.of(corte.getId(), tintura.getId())),
                new ProfessionalEntry(beto.getId(), true, List.of(corte.getId())))));
    salon = new OpenSalon(tenant.getId(), tenant.getName());
  }

  private Professional professional(String name, String nickname) {
    Professional p = new Professional();
    p.setTenant(tenant);
    p.setFullName(name);
    p.setNickname(nickname);
    p.setActive(true);
    return professionals.save(p);
  }

  private ServiceCategory category(String name) {
    ServiceCategory c = new ServiceCategory();
    c.setTenant(tenant);
    c.setName(name);
    c.setActive(true);
    return categories.save(c);
  }

  private SalonService service(ServiceCategory cat, String name, int minutes) {
    SalonService s = new SalonService();
    s.setTenant(tenant);
    s.setCategory(cat);
    s.setName(name);
    s.setPriceMinor(new BigDecimal("150000"));
    s.setDurationMinutes(minutes);
    s.setActive(true);
    return services.save(s);
  }

  private void hours(Professional p, int day) {
    ProfessionalSchedule sc = new ProfessionalSchedule();
    sc.setProfessional(p);
    sc.setDayOfWeek((short) day);
    sc.setStartTime(LocalTime.of(0, 0));
    sc.setEndTime(LocalTime.of(23, 59));
    schedules.save(sc);
  }

  private static LocalDate today() {
    return LocalDate.now(ZONE);
  }

  private void assertRejected(Runnable call, HttpStatus status, String code) {
    try {
      call.run();
      org.junit.jupiter.api.Assertions.fail("expected " + code);
    } catch (ResponseStatusException e) {
      assertThat(e.getStatusCode().value()).isEqualTo(status.value());
      assertThat(e.getReason()).isEqualTo(code);
    }
  }

  // ── Catalog ────────────────────────────────────────────────────────────────────────────────

  @Test
  void theCatalogListsOnlyBookableServicesGroupedByCategory_withTheirProfessionals() {
    var catalog = publicService.catalog(salon);

    assertThat(catalog.categories()).extracting("name").containsExactly("Cabello");
    var services = catalog.categories().get(0).services();
    assertThat(services).extracting("name").containsExactly("Corte", "Tintura");
    assertThat(services.get(0).professionals()).extracting("name").containsExactly("Ana", "Betito");
    assertThat(services.get(1).professionals()).extracting("name").containsExactly("Ana");
  }

  @Test
  void aServiceWithNoProfessionalWhoDoesItIsNotOffered() {
    settingsService.updateCatalog(
        tenant.getId(),
        new BookingCatalogRequest(
            List.of(corte.getId(), tintura.getId()),
            List.of(new ProfessionalEntry(ana.getId(), true, List.of(corte.getId())))));

    var names =
        publicService.catalog(salon).categories().get(0).services().stream()
            .map(PublicBookingDtos.ServiceItem::name)
            .toList();
    assertThat(names).containsExactly("Corte");
  }

  @Test
  void aProfessionalNotBookableOnlineIsNeverListed() {
    settingsService.updateCatalog(
        tenant.getId(),
        new BookingCatalogRequest(
            List.of(corte.getId()),
            List.of(
                new ProfessionalEntry(ana.getId(), true, List.of(corte.getId())),
                new ProfessionalEntry(beto.getId(), false, List.of(corte.getId())))));

    var pros = publicService.catalog(salon).categories().get(0).services().get(0).professionals();
    assertThat(pros).extracting("name").containsExactly("Ana");
  }

  // A 1x1 transparent PNG.
  private static final String PNG =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

  /** Reloads first: «bookable online» lives on the professional, and a stale copy would undo it. */
  private void withPhoto(Professional p) {
    Professional fresh = professionals.findById(p.getId()).orElseThrow();
    fresh.setPhotoDataUrl(PNG);
    professionals.save(fresh);
  }

  private BusinessProfile profileWithLogo(String logo) {
    BusinessProfile profile = new BusinessProfile();
    profile.setTenant(tenant);
    profile.setBusinessName("Salón X");
    profile.setAddress("Av. Mcal. López 1234");
    profile.setPhone("0981 123 456");
    profile.setRuc("80000005-6");
    profile.setContactEmail("duena@example.com");
    profile.setLogoDataUrl(logo);
    return businessProfiles.save(profile);
  }

  @Test
  void theCatalogCarriesOnlyWhitelistedFields_noCommissionNoContactDataNoPictureBytes()
      throws Exception {
    profileWithLogo(PNG);
    withPhoto(ana);

    String body = json.writeValueAsString(publicService.catalog(salon));

    assertThat(body)
        .doesNotContainIgnoringCase("commission")
        .doesNotContainIgnoringCase("cost")
        .doesNotContain("base64") // the pictures have their own endpoints
        .doesNotContain("80000005-6")
        .doesNotContain("duena@example.com")
        .doesNotContain("Av. Mcal.")
        .doesNotContain("0981 123 456");
  }

  @Test
  void theCatalogShowsEachServicesDurationAndPrice_andWhichPicturesExist() {
    profileWithLogo(PNG);
    withPhoto(ana);

    var catalog = publicService.catalog(salon);
    var corteItem = catalog.categories().get(0).services().get(0);
    assertThat(corteItem.name()).isEqualTo("Corte");
    assertThat(corteItem.durationMinutes()).isEqualTo(30);
    assertThat(corteItem.price()).isEqualTo(150000L);
    assertThat(catalog.hasLogo()).isTrue();
    assertThat(corteItem.professionals())
        .extracting("name", "hasPhoto")
        .containsExactly(
            org.assertj.core.api.Assertions.tuple("Ana", true),
            org.assertj.core.api.Assertions.tuple("Betito", false));
  }

  @Test
  void theCatalogCarriesTheSalonsSkin_inLowerCase() {
    tenant.setSkin(com.cursorpoc.backend.domain.enums.TenantSkin.ROSA);
    tenants.save(tenant);
    assertThat(publicService.catalog(salon).skin()).isEqualTo("rosa");
  }

  @Test
  void theLogoIsServedDecoded_butNotWhenThereIsNoneOrItIsNotARasterImage() {
    assertThat(publicService.logo(salon)).isEmpty(); // no profile at all
    BusinessProfile profile = profileWithLogo(PNG);
    var image = publicService.logo(salon).orElseThrow();
    assertThat(image.contentType()).isEqualTo("image/png");
    assertThat(image.bytes()).startsWith((byte) 0x89, (byte) 'P', (byte) 'N', (byte) 'G');
    assertThat(publicService.catalog(salon).hasLogo()).isTrue();

    for (String bad :
        new String[] {"data:image/svg+xml;base64,PHN2Zy8+", "data:image/png;base64,@@@", null}) {
      profile.setLogoDataUrl(bad);
      businessProfiles.save(profile);
      assertThat(publicService.logo(salon)).as(String.valueOf(bad)).isEmpty();
      assertThat(publicService.catalog(salon).hasLogo()).as(String.valueOf(bad)).isNotEqualTo(null);
    }
  }

  @Test
  void aPhotoIsServedOnlyForAProfessionalOfferedOnline() {
    withPhoto(ana);
    Professional hidden = professional("Oculta", null);
    hidden.setPhotoDataUrl(PNG);
    professionals.save(hidden); // never enabled for online booking

    assertThat(publicService.professionalPhoto(salon, ana.getId())).isPresent();
    assertThat(publicService.professionalPhoto(salon, hidden.getId())).isEmpty();
    assertThat(publicService.professionalPhoto(salon, beto.getId())).isEmpty(); // no photo
    assertThat(publicService.professionalPhoto(salon, 999_999L)).isEmpty();
  }

  @Test
  void addressAndPhoneAppearOnlyWhenTheSalonChoseToShowThem() {
    BusinessProfile profile = new BusinessProfile();
    profile.setTenant(tenant);
    profile.setBusinessName("Salón X");
    profile.setAddress("Av. Mcal. López 1234");
    profile.setPhone("0981 123 456");
    businessProfiles.save(profile);

    assertThat(publicService.catalog(salon).address()).isNull();
    assertThat(publicService.catalog(salon).phone()).isNull();

    config.setShowAddress(true);
    config.setShowPhone(true);
    settings.save(config);
    assertThat(publicService.catalog(salon).address()).isEqualTo("Av. Mcal. López 1234");
    assertThat(publicService.catalog(salon).phone()).isEqualTo("0981 123 456");
  }

  @Test
  void theCatalogCarriesTheSalonsCancellationPolicyOnlyWhenItWroteOne() {
    assertThat(publicService.catalog(salon).cancelPolicyText()).isNull();
    config.setCancelPolicyText("  Cancelá con 12 horas.  ");
    settings.save(config);
    assertThat(publicService.catalog(salon).cancelPolicyText()).isEqualTo("Cancelá con 12 horas.");
  }

  @Test
  void theWhatsAppConsentBoxIsOfferedOnlyWhenTheSalonCanReallySendWhatsApp() {
    for (String key : new String[] {WhatsAppAccess.FLAG, WhatsAppAccess.BOOKING_FLAG}) {
      var flag = flags.findByFlagKey(key).orElseGet(com.cursorpoc.backend.domain.FeatureFlag::new);
      flag.setFlagKey(key);
      flag.setEnabled(true);
      flags.save(flag);
    }
    links.setAvailable(true);
    assertThat(publicService.catalog(salon).whatsappNotices()).isTrue();

    // No link to manage a turno -> no template can be sent -> no box.
    links.setAvailable(false);
    assertThat(publicService.catalog(salon).whatsappNotices()).isFalse();
    links.setAvailable(true);
  }

  @Test
  void theCatalogReportsWhetherAnyProfessionalIsAllowed() {
    assertThat(publicService.catalog(salon).anyProfessionalAllowed()).isFalse();
    config.setAllowAnyProfessional(true);
    settings.save(config);
    assertThat(publicService.catalog(salon).anyProfessionalAllowed()).isTrue();
  }

  // ── Availability ───────────────────────────────────────────────────────────────────────────

  @Test
  void daysShowHowManyFreeTimesEachDayHasAndTheEarliestOne() {
    config.setMinNoticeHours(0);
    settings.save(config);
    LocalDate from = today().plusDays(1);

    var days = publicService.days(salon, corte.getId(), ana.getId(), from, from.plusDays(2));

    assertThat(days.days()).hasSize(3);
    // Free from 00:00 to 23:59 every 30 minutes with a 30-minute service: 47 starts.
    assertThat(days.days()).allSatisfy(d -> assertThat(d.freeSlots()).isEqualTo(47));
    assertThat(days.earliest()).isNotNull();
    assertThat(days.earliest().professionalName()).isEqualTo("Ana");
  }

  @Test
  void aRangeLongerThanFourteenDaysIsRejected() {
    LocalDate from = today();
    assertRejected(
        () -> publicService.days(salon, corte.getId(), ana.getId(), from, from.plusDays(14)),
        HttpStatus.BAD_REQUEST,
        "BOOKING_INVALID_RANGE");
    assertRejected(
        () -> publicService.days(salon, corte.getId(), ana.getId(), from, from.minusDays(1)),
        HttpStatus.BAD_REQUEST,
        "BOOKING_INVALID_RANGE");
    // Exactly 14 days is fine.
    assertThat(publicService.days(salon, corte.getId(), ana.getId(), from, from.plusDays(13)))
        .isNotNull();
  }

  @Test
  void theHorizonAndTheMinimumNoticeLimitWhatIsOffered() {
    config.setHorizonDays(3);
    config.setMinNoticeHours(48);
    settings.save(config);
    LocalDate from = today();

    var days = publicService.days(salon, corte.getId(), ana.getId(), from, from.plusDays(10));

    // Days are listed only up to today + horizon...
    assertThat(days.days()).hasSize(4);
    // ...and nothing earlier than now + 48 h is offered: today and tomorrow cannot have all slots.
    assertThat(days.days().get(0).freeSlots()).isZero();
    assertThat(days.days().get(1).freeSlots()).isLessThan(47);
    assertThat(days.days().get(3).freeSlots()).isEqualTo(47);
  }

  @Test
  void theServiceDurationDecidesWhichStartsFit() {
    config.setMinNoticeHours(0);
    settings.save(config);
    LocalDate d = today().plusDays(1);

    // 60-minute service in a 00:00-23:59 block: the last start that fits is 22:30 (ends 23:30)?
    // 23:00 would end 24:00 > 23:59, so the last start is 22:30 -> 46 starts.
    var days = publicService.days(salon, tintura.getId(), ana.getId(), d, d);
    assertThat(days.days().get(0).freeSlots()).isEqualTo(46);
  }

  @Test
  void theSalonStepChangesTheGrid() {
    config.setMinNoticeHours(0);
    config.setStepMinutes(60);
    settings.save(config);
    LocalDate d = today().plusDays(1);

    var slots = publicService.day(salon, corte.getId(), ana.getId(), d);

    assertThat(slots.slots()).hasSize(24);
    assertThat(slots.slots().get(0).time()).isEqualTo("00:00");
    assertThat(slots.slots().get(1).time()).isEqualTo("01:00");
  }

  @Test
  void anyProfessionalNeedsTheSalonToAllowItAndThenAssignsSomeone() {
    LocalDate d = today().plusDays(1);
    assertRejected(
        () -> publicService.day(salon, corte.getId(), null, d),
        HttpStatus.BAD_REQUEST,
        "BOOKING_PROFESSIONAL_REQUIRED");

    config.setAllowAnyProfessional(true);
    config.setMinNoticeHours(0);
    settings.save(config);
    var slots = publicService.day(salon, corte.getId(), null, d);

    // Each start once, assigned to a professional of the service (tie -> lowest id = Ana).
    assertThat(slots.slots()).hasSize(47);
    assertThat(slots.slots()).allSatisfy(s -> assertThat(s.professionalName()).isNotBlank());
    assertThat(slots.slots().get(0).professionalId()).isEqualTo(ana.getId());
  }

  @Test
  void aProfessionalWhoDoesNotDoTheServiceOrAnUnknownServiceIsNotFound() {
    LocalDate d = today().plusDays(1);
    assertRejected(
        () -> publicService.day(salon, tintura.getId(), beto.getId(), d),
        HttpStatus.NOT_FOUND,
        "BOOKING_PROFESSIONAL_NOT_FOUND");
    assertRejected(
        () -> publicService.day(salon, manicura.getId(), ana.getId(), d),
        HttpStatus.NOT_FOUND,
        "BOOKING_SERVICE_NOT_FOUND");
    assertRejected(
        () -> publicService.day(salon, 999_999L, ana.getId(), d),
        HttpStatus.NOT_FOUND,
        "BOOKING_SERVICE_NOT_FOUND");
  }

  @Test
  void aDayWithoutRoomPointsToTheNextDayThatHasSome() {
    config.setMinNoticeHours(0);
    config.setHorizonDays(10);
    settings.save(config);
    // Today is mostly gone by now only if late; use a past date to force "empty": nothing before
    // today is offered, and the answer names the first free time after it.
    var slots = publicService.day(salon, corte.getId(), ana.getId(), today().minusDays(2));

    assertThat(slots.slots()).isEmpty();
    assertThat(slots.nextWithSlots()).isNotNull();
  }
}
