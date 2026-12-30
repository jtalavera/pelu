package com.cursorpoc.backend.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.cursorpoc.backend.booking.BookingOtpService.Channel;
import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.BookingOtp;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.FeatureFlag;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.ProfessionalSchedule;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceCategory;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.enums.AppointmentSource;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.BookingOtpRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.FeatureFlagRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.ProfessionalScheduleRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceCategoryRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.repository.WhatsAppMessageRepository;
import com.cursorpoc.backend.web.PublicBookingController;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest.ProfessionalEntry;
import com.cursorpoc.backend.whatsapp.FakeManageLinkProvider;
import com.cursorpoc.backend.whatsapp.FakeWhatsAppGateway;
import com.cursorpoc.backend.whatsapp.WhatsAppAccess;
import com.cursorpoc.backend.whatsapp.WhatsAppErrorCode;
import com.cursorpoc.backend.whatsapp.WhatsAppTemplateStatusService;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.List;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-05 against the real context: the verification code (limits, expiry, attempts), the
 * confirmation (revalidation, client linking, the turno's own contact, the limit of future turnos)
 * and the race for one time (D5).
 */
@SpringBootTest
@ActiveProfiles("test")
@Import(PublicBookingConfirmIntegrationTest.TapConfig.class)
class PublicBookingConfirmIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();
  private static final ZoneId ZONE = ZoneId.of("America/Asuncion");

  /** Stands in for the e2e tap: remembers the last code «sent» to each phone. */
  static class CapturingTap implements BookingOtpTap {
    final Map<String, String> codes = new ConcurrentHashMap<>();

    @Override
    public void record(long tenantId, String phoneE164, String email, String channel, String code) {
      codes.put(phoneE164, code);
    }
  }

  @TestConfiguration
  static class TapConfig {
    @Bean
    CapturingTap capturingTap() {
      return new CapturingTap();
    }
  }

  @Autowired CapturingTap tap;
  @Autowired PublicBookingConfirmService confirmService;
  @Autowired PublicBookingController controller;
  @Autowired BookingOtpService otpService;
  @Autowired BookingHasher hasher;
  @Autowired BookingSettingsService settingsService;
  @Autowired BookingSettingsRepository settings;
  @Autowired BookingOtpRepository otps;
  @Autowired AppointmentRepository appointments;
  @Autowired ClientRepository clients;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired ProfessionalRepository professionals;
  @Autowired ProfessionalScheduleRepository schedules;
  @Autowired ServiceCategoryRepository categories;
  @Autowired SalonServiceRepository services;
  @Autowired FeatureFlagRepository flags;
  @Autowired FakeWhatsAppGateway gateway;
  @Autowired FakeManageLinkProvider links;
  @Autowired WhatsAppTemplateStatusService templateStatus;
  @Autowired WhatsAppMessageRepository messages;

  private Tenant tenant;
  private Professional ana;
  private Professional beto;
  private SalonService corte;
  private BookingSettings config;
  private OpenSalon salon;
  private Instant slot;
  private String phone;

  @BeforeEach
  void setUp() {
    setFlag(WhatsAppAccess.FLAG, true);
    setFlag(WhatsAppAccess.BOOKING_FLAG, true);
    for (int i = 0; ; i++) {
      try {
        templateStatus.refresh();
        break;
      } catch (org.springframework.dao.DataIntegrityViolationException e) {
        if (i >= 4) {
          throw e;
        }
      }
    }
    gateway.clear();
    links.setAvailable(true);

    Tier tier = new Tier();
    tier.setName("t-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = new Tenant();
    tenant.setName("Salón Bella " + SEQ.incrementAndGet());
    tenant.setTier(tier);
    tenant = tenants.save(tenant);

    ana = professional("Ana");
    beto = professional("Beto");
    ServiceCategory cat = new ServiceCategory();
    cat.setTenant(tenant);
    cat.setName("Cat " + System.nanoTime());
    cat.setActive(true);
    cat = categories.save(cat);
    corte = new SalonService();
    corte.setTenant(tenant);
    corte.setCategory(cat);
    corte.setName("Corte");
    corte.setPriceMinor(new BigDecimal("50000"));
    corte.setDurationMinutes(30);
    corte.setActive(true);
    corte = services.save(corte);

    config = new BookingSettings(tenant);
    config.setSlug("bella-" + System.nanoTime());
    config.setAcceptingBookings(true);
    config.setMinNoticeHours(0);
    config.setRequireApproval(false);
    config.setMaxFutureAppointments(3);
    config = settings.save(config);
    settingsService.updateCatalog(
        tenant.getId(),
        new BookingCatalogRequest(
            List.of(corte.getId()),
            List.of(
                new ProfessionalEntry(ana.getId(), true, List.of(corte.getId())),
                new ProfessionalEntry(beto.getId(), true, List.of(corte.getId())))));
    salon = new OpenSalon(tenant.getId(), tenant.getName());

    slot = LocalDate.now(ZONE).plusDays(2).atTime(LocalTime.of(10, 0)).atZone(ZONE).toInstant();
    phone = "0981" + (100000 + SEQ.incrementAndGet());
  }

  private Professional professional(String name) {
    Professional p = new Professional();
    p.setTenant(tenant);
    p.setFullName(name);
    p.setActive(true);
    p = professionals.save(p);
    for (int day = 1; day <= 7; day++) {
      ProfessionalSchedule sc = new ProfessionalSchedule();
      sc.setProfessional(p);
      sc.setDayOfWeek((short) day);
      sc.setStartTime(LocalTime.of(0, 0));
      sc.setEndTime(LocalTime.of(23, 59));
      schedules.save(sc);
    }
    return p;
  }

  private void setFlag(String key, boolean on) {
    FeatureFlag f = flags.findByFlagKey(key).orElseGet(FeatureFlag::new);
    f.setFlagKey(key);
    f.setEnabled(on);
    flags.save(f);
  }

  private static String e164(String raw) {
    return BookingOtpService.requirePhone(raw);
  }

  /** Asks for a code and reads it back from the tap. */
  private String codeFor(String rawPhone, Channel channel, String email) {
    otpService.request(salon, rawPhone, email, channel, "203.0.113." + SEQ.incrementAndGet());
    return tap.codes.get(e164(rawPhone));
  }

  /** HU-144: the CI of the person who books (required); the tests share one unless they say so. */
  private static final String DOCUMENT = "4123456";

  private PublicBookingRequests.Confirm confirmBody(
      String rawPhone, String code, String name, Long professionalId, Instant at) {
    return new PublicBookingRequests.Confirm(
        corte.getId(),
        professionalId,
        at.toString(),
        name,
        rawPhone,
        null,
        null,
        false,
        true,
        code,
        null,
        null,
        DOCUMENT);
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

  private Client client(String name, String phoneValue, String email) {
    Client c = new Client();
    c.setTenant(tenant);
    c.setFullName(name);
    c.setPhone(phoneValue);
    c.setEmail(email);
    c.setActive(true);
    c.setVisitCount(0);
    return clients.save(c);
  }

  private List<Appointment> bookedOf(Tenant t) {
    return appointments.findAll().stream()
        .filter(a -> a.getTenant().getId().equals(t.getId()))
        .toList();
  }

  // ── The code ───────────────────────────────────────────────────────────────────────────────

  @Test
  void aCodeGoesOverWhatsAppWithSixDigits_andOnlyItsHashIsStored() {
    String code = codeFor(phone, Channel.WHATSAPP, null);

    assertThat(code).matches("\\d{6}");
    assertThat(gateway.sentMessages())
        .anySatisfy(
            m -> {
              assertThat(m.message().templateName()).isEqualTo("pelu_codigo_verificacion");
              assertThat(m.message().bodyParameters()).containsExactly(code);
              assertThat(m.message().to()).isEqualTo(e164(phone));
            });
    BookingOtp row =
        otps.findAll().stream()
            .filter(o -> o.getTenantId().equals(tenant.getId()))
            .findFirst()
            .orElseThrow();
    assertThat(row.getCodeHash()).doesNotContain(code).hasSize(64);
    assertThat(row.getPhoneHash()).doesNotContain("595981").hasSize(64);
    assertThat(row.getExpiresAt()).isAfter(Instant.now().plus(Duration.ofMinutes(9)));
    assertThat(row.getExpiresAt()).isBefore(Instant.now().plus(Duration.ofMinutes(11)));
  }

  @Test
  void theUsualPhoneFormsAreNormalizedAndAnUnusableOneIsRefused() {
    assertThat(e164("0981 123 456")).isEqualTo("+595981123456");
    assertThat(e164("981123456")).isEqualTo("+595981123456");
    assertThat(e164("+595981123456")).isEqualTo("+595981123456");
    assertRejected(
        () -> otpService.request(salon, "12", null, Channel.WHATSAPP, "1.1.1.1"),
        HttpStatus.BAD_REQUEST,
        "INVALID_PHONE");
  }

  @Test
  void theEmailChannelNeedsAnEmail() {
    assertRejected(
        () -> otpService.request(salon, phone, null, Channel.EMAIL, "1.1.1.2"),
        HttpStatus.BAD_REQUEST,
        "INVALID_EMAIL");
    assertRejected(
        () -> otpService.request(salon, phone, "no-es-un-email", Channel.EMAIL, "1.1.1.2"),
        HttpStatus.BAD_REQUEST,
        "INVALID_EMAIL");
    assertThat(codeFor(phone, Channel.EMAIL, "ana@example.com")).matches("\\d{6}");
    assertThat(gateway.sentMessages()).isEmpty(); // by email, nothing over WhatsApp
  }

  @Test
  void aSecondCodeBeforeTheWaitIsUp_isRefused() {
    codeFor(phone, Channel.WHATSAPP, null);
    assertRejected(
        () -> otpService.request(salon, phone, null, Channel.WHATSAPP, "1.1.1.3"),
        HttpStatus.TOO_MANY_REQUESTS,
        "RATE_LIMITED");
  }

  @Test
  void atMostThreeCodesAnHourPerPhone() {
    String phoneHash = hasher.hash("phone", e164(phone));
    Instant long_ago = Instant.now().minus(Duration.ofMinutes(30));
    for (int i = 0; i < 3; i++) {
      otps.save(
          new BookingOtp(
              tenant.getId(),
              "WHATSAPP",
              phoneHash,
              null,
              "x",
              long_ago,
              long_ago.plus(Duration.ofMinutes(10))));
    }
    assertRejected(
        () -> otpService.request(salon, phone, null, Channel.WHATSAPP, "1.1.1.4"),
        HttpStatus.TOO_MANY_REQUESTS,
        "RATE_LIMITED");
  }

  @Test
  void whenWhatsAppCannotSend_it409sAndNothingStaysBehind_thenEmailWorks() {
    gateway.failNext(WhatsAppErrorCode.INVALID_RECIPIENT, 1);
    assertRejected(
        () -> otpService.request(salon, phone, null, Channel.WHATSAPP, "1.1.1.5"),
        HttpStatus.CONFLICT,
        "OTP_CHANNEL_UNAVAILABLE");
    assertThat(otps.findAll().stream().filter(o -> o.getTenantId().equals(tenant.getId())))
        .isEmpty();
    // The person asks again right away, now by email (nothing counted against her).
    assertThat(codeFor(phone, Channel.EMAIL, "ana@example.com")).matches("\\d{6}");
  }

  @Test
  void aWrongCodeCountsAnAttempt_andAfterFiveEvenTheRightOneIsRefused() {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    String wrong = code.equals("000000") ? "111111" : "000000";
    for (int i = 0; i < 5; i++) {
      assertRejected(
          () -> otpService.check(tenant.getId(), phone, null, wrong),
          HttpStatus.BAD_REQUEST,
          "OTP_INVALID");
    }
    assertRejected(
        () -> otpService.check(tenant.getId(), phone, null, code),
        HttpStatus.BAD_REQUEST,
        "OTP_ATTEMPTS_EXCEEDED");
  }

  @Test
  void anExpiredCodeIsRefused_andAnUnknownPhoneGetsTheSameAnswerAsAWrongCode() {
    String phoneHash = hasher.hash("phone", e164(phone));
    Instant past = Instant.now().minus(Duration.ofMinutes(20));
    otps.save(
        new BookingOtp(
            tenant.getId(),
            "WHATSAPP",
            phoneHash,
            null,
            hasher.hash("code:" + phoneHash, "123456"),
            past,
            past.plus(Duration.ofMinutes(10))));
    assertRejected(
        () -> otpService.check(tenant.getId(), phone, null, "123456"),
        HttpStatus.BAD_REQUEST,
        "OTP_EXPIRED");
    // Nobody asked for a code with this phone: same answer as a wrong code (nothing leaks).
    assertRejected(
        () -> otpService.check(tenant.getId(), "0981999999", null, "123456"),
        HttpStatus.BAD_REQUEST,
        "OTP_INVALID");
  }

  // ── The booking ────────────────────────────────────────────────────────────────────────────

  @Test
  void aVerifiedBookingCreatesTheTurnoWithItsOwnContact_aNewClientAndTheConsent() {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    var body =
        new PublicBookingRequests.Confirm(
            corte.getId(),
            ana.getId(),
            slot.toString(),
            "María Pérez",
            phone,
            "maria@example.com",
            "Alergia al amoníaco",
            true,
            true,
            code,
            null,
            null,
            DOCUMENT);

    PublicBookingDtos.Booked booked = confirmService.confirm(salon, body);

    assertThat(booked.status()).isEqualTo("CONFIRMED");
    assertThat(booked.serviceName()).isEqualTo("Corte");
    assertThat(booked.professionalName()).isEqualTo("Ana");
    assertThat(booked.time()).isEqualTo("10:00");
    // The end of the turno (for the calendar file): the service lasts 30 minutes.
    assertThat(Instant.parse(booked.endAt())).isEqualTo(slot.plus(Duration.ofMinutes(30)));
    Appointment a = bookedOf(tenant).get(0);
    assertThat(a.getSource()).isEqualTo(AppointmentSource.ONLINE);
    assertThat(a.getStatus()).isEqualTo(AppointmentStatus.CONFIRMED);
    assertThat(a.getContactPhone()).isEqualTo(e164(phone));
    assertThat(a.getContactEmail()).isEqualTo("maria@example.com");
    assertThat(a.isContactWhatsappOptIn()).isTrue();
    assertThat(a.getBookingNote()).isEqualTo("Alergia al amoníaco");
    Client c = clients.findByIdAndTenant_Id(a.getClient().getId(), tenant.getId()).orElseThrow();
    assertThat(c.getFullName()).isEqualTo("MARÍA PÉREZ");
    assertThat(c.getAcquisitionChannel().name()).isEqualTo("RESERVA_ONLINE");
    assertThat(c.isWhatsappOptIn()).isTrue();
    assertThat(c.getWhatsappOptInSource()).isEqualTo("ONLINE_BOOKING");
    assertThat(c.getWhatsappOptInPhone()).isEqualTo(e164(phone));
    // The ficha keeps the phone in the shape the Clientes form accepts, or it could not be edited.
    assertThat(c.getPhone()).matches("\\(09\\d{2}\\) \\d{3}-\\d{3}");
    assertThat(com.cursorpoc.backend.util.PhoneNumberNormalizer.normalize(c.getPhone()))
        .contains(e164(phone));
  }

  @Test
  void theStateFollowsTheSalonsApprovalSetting() {
    config.setRequireApproval(true);
    settings.save(config);
    String code = codeFor(phone, Channel.WHATSAPP, null);

    PublicBookingDtos.Booked booked =
        confirmService.confirm(salon, confirmBody(phone, code, "Ana Gómez", ana.getId(), slot));

    assertThat(booked.status()).isEqualTo("PENDING");
    assertThat(bookedOf(tenant).get(0).getStatus()).isEqualTo(AppointmentStatus.PENDING);
  }

  @Test
  void aCodeWorksOnce() {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    confirmService.confirm(salon, confirmBody(phone, code, "Ana Gómez", ana.getId(), slot));

    assertRejected(
        () ->
            confirmService.confirm(
                salon,
                confirmBody(phone, code, "Ana Gómez", ana.getId(), slot.plus(Duration.ofHours(3)))),
        HttpStatus.BAD_REQUEST,
        "OTP_INVALID");
  }

  /** An active client with this phone and CI, as the salon would have typed her. */
  private Client clientWithDocument(String name, String phoneValue, String ci, String email) {
    Client c = client(name, phoneValue, email);
    c.setIdentityDocumentNumber(ci);
    return clients.save(c);
  }

  @Test
  void
      anExistingClientIsLinkedWhenThePhoneAndTheDocumentMatch_whateverTheName_andHerFileIsNotTouched() {
    Client existing =
        clientWithDocument(
            "MARIA PEREZ RODRIGUEZ",
            "0981 " + phone.substring(4, 7) + " " + phone.substring(7),
            "4.123.456",
            "otra@example.com");
    long before = clients.count();
    String code = codeFor(phone, Channel.WHATSAPP, null);

    // Another name than the one on file: the name decides nothing.
    confirmService.confirm(salon, confirmBody(phone, code, "Mari Pérez", ana.getId(), slot));

    assertThat(clients.count()).isEqualTo(before); // nobody was created
    Appointment a = bookedOf(tenant).get(0);
    assertThat(a.getClient().getId()).isEqualTo(existing.getId());
    Client after = clients.findByIdAndTenant_Id(existing.getId(), tenant.getId()).orElseThrow();
    assertThat(after.getFullName()).isEqualTo("MARIA PEREZ RODRIGUEZ");
    assertThat(after.getEmail()).isEqualTo("otra@example.com");
    assertThat(after.isWhatsappOptIn()).isFalse();
    // The turno keeps ITS OWN verified contact.
    assertThat(a.getContactPhone()).isEqualTo(e164(phone));
  }

  @Test
  void aRucWrittenWithOrWithoutTheHyphenFindsTheSameClient() {
    Client existing = client("EMPRESA SA", phone, null);
    existing.setRuc("80000005-6");
    clients.save(existing);
    long before = clients.count();
    String code = codeFor(phone, Channel.WHATSAPP, null);

    confirmService.confirm(
        salon,
        withDocument(confirmBody(phone, code, "Otro Nombre", ana.getId(), slot), "800000056"));

    assertThat(clients.count()).isEqualTo(before);
    assertThat(bookedOf(tenant).get(0).getClient().getId()).isEqualTo(existing.getId());
  }

  @Test
  void theSamePhoneAndNameButAnotherDocumentIsANewClient() {
    Client other = clientWithDocument("MARIA PEREZ", phone, "9999999", null);
    long before = clients.count();
    String code = codeFor(phone, Channel.WHATSAPP, null);

    confirmService.confirm(salon, confirmBody(phone, code, "María Pérez", ana.getId(), slot));

    assertThat(clients.count()).isEqualTo(before + 1);
    Client created = clientOf(bookedOf(tenant).get(0));
    assertThat(created.getId()).isNotEqualTo(other.getId());
    // A CI is stored as an identity document, not as a RUC.
    assertThat(created.getIdentityDocumentNumber()).isEqualTo(DOCUMENT);
    assertThat(created.getRuc()).isNull();
    assertThat(created.getIdentityDocumentType().name()).isEqualTo("CEDULA_PARAGUAYA");
  }

  @Test
  void theSameDocumentWithAnotherPhoneIsANewClient_andAFichaWithoutDocumentNeverMatches() {
    clientWithDocument("ANA GOMEZ", "0971000111", DOCUMENT, null);
    client("MARIA PEREZ", phone, null); // same phone and name, but no document on file
    long before = clients.count();
    String code = codeFor(phone, Channel.WHATSAPP, null);

    confirmService.confirm(salon, confirmBody(phone, code, "María Pérez", ana.getId(), slot));

    assertThat(clients.count()).isEqualTo(before + 1);
  }

  @Test
  void aNewClientWithARucShapedDocumentIsStoredAsRuc() {
    String code = codeFor(phone, Channel.WHATSAPP, null);

    confirmService.confirm(
        salon,
        withDocument(confirmBody(phone, code, "Empresa SA", ana.getId(), slot), "80000005-6"));

    Client created = clientOf(bookedOf(tenant).get(0));
    assertThat(created.getRuc()).isEqualTo("80000005-6");
    assertThat(created.getIdentityDocumentNumber()).isNull();
    assertThat(created.getIdentityDocumentType().name()).isEqualTo("RUC");
  }

  @Test
  void aMissingOrMalformedDocumentIsRefusedBeforeAnyCodeAttemptIsSpent() {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    for (String bad : new String[] {null, "", "  ", "12", "41@23456", "1".repeat(21)}) {
      assertRejected(
          () ->
              confirmService.confirm(
                  salon,
                  withDocument(confirmBody(phone, code, "María Pérez", ana.getId(), slot), bad)),
          HttpStatus.BAD_REQUEST,
          "INVALID_DOCUMENT");
    }
    // The code still works: nothing was consumed or counted.
    confirmService.confirm(salon, confirmBody(phone, code, "María Pérez", ana.getId(), slot));
    assertThat(bookedOf(tenant)).hasSize(1);
  }

  @Test
  void aRucWithAWrongCheckDigitIsRefusedBeforeTheCodeIsSpent() {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    assertRejected(
        () ->
            confirmService.confirm(
                salon,
                withDocument(
                    confirmBody(phone, code, "Empresa SA", ana.getId(), slot), "80000005-7")),
        HttpStatus.BAD_REQUEST,
        "INVALID_RUC_CHECK_DIGIT");
    // The same code still works with the right check digit.
    confirmService.confirm(
        salon,
        withDocument(confirmBody(phone, code, "Empresa SA", ana.getId(), slot), "80000005-6"));
    assertThat(bookedOf(tenant)).hasSize(1);
  }

  @Test
  void byEmail_theClientLinksByPhoneAndDocument_andTheWhatsAppConsentBoxCountsForNothing() {
    Client existing = clientWithDocument("ANA GOMEZ", phone, DOCUMENT, "ana@example.com");
    String code = codeFor(phone, Channel.EMAIL, "ANA@example.com");
    var body =
        new PublicBookingRequests.Confirm(
            corte.getId(),
            ana.getId(),
            slot.toString(),
            "Ana G.",
            phone,
            "ana@example.com",
            null,
            true,
            true,
            code,
            null,
            null,
            DOCUMENT);

    confirmService.confirm(salon, body);

    Appointment a = bookedOf(tenant).get(0);
    assertThat(a.getClient().getId()).isEqualTo(existing.getId());
    // The phone was NOT verified (the code went by email): no WhatsApp consent is recorded.
    assertThat(a.isContactWhatsappOptIn()).isFalse();
  }

  @Test
  void byEmail_aFichaWithAnotherEmailOrNone_isNotReused_becauseTheCodeOnlyProvedTheEmail() {
    Client withOtherEmail = clientWithDocument("ANA GOMEZ", phone, DOCUMENT, "ana@example.com");
    String code = codeFor(phone, Channel.EMAIL, "intruso@example.com");
    confirmService.confirm(salon, emailBody(code, "intruso@example.com"));
    Appointment first = bookedOf(tenant).get(0);
    assertThat(first.getClient().getId()).isNotEqualTo(withOtherEmail.getId());

    // A ficha with no email on file cannot be vouched for by an email code either.
    String otherPhone = "+595981" + (100000 + (int) (Math.random() * 899999));
    Client noEmail = clientWithDocument("LUZ DIAZ", otherPhone, DOCUMENT, null);
    String code2 = codeFor(otherPhone, Channel.EMAIL, "luz@example.com");
    var body2 =
        new PublicBookingRequests.Confirm(
            corte.getId(),
            ana.getId(),
            slot.plusSeconds(3600).toString(),
            "Luz",
            otherPhone,
            "luz@example.com",
            null,
            false,
            true,
            code2,
            null,
            null,
            DOCUMENT);
    confirmService.confirm(salon, body2);
    assertThat(
            bookedOf(tenant).stream().anyMatch(a -> a.getClient().getId().equals(noEmail.getId())))
        .isFalse();
  }

  private PublicBookingRequests.Confirm emailBody(String code, String email) {
    return new PublicBookingRequests.Confirm(
        corte.getId(),
        ana.getId(),
        slot.toString(),
        "Ana G.",
        phone,
        email,
        null,
        false,
        true,
        code,
        null,
        null,
        DOCUMENT);
  }

  @Test
  void aDeactivatedClientWithTheSamePhoneAndDocumentIsNotReused() {
    Client old = clientWithDocument("MARIA PEREZ", phone, DOCUMENT, null);
    old.setActive(false);
    clients.save(old);
    String code = codeFor(phone, Channel.WHATSAPP, null);

    confirmService.confirm(salon, confirmBody(phone, code, "María Pérez", ana.getId(), slot));

    assertThat(bookedOf(tenant).get(0).getClient().getId()).isNotEqualTo(old.getId());
  }

  private static PublicBookingRequests.Confirm withDocument(
      PublicBookingRequests.Confirm c, String document) {
    return new PublicBookingRequests.Confirm(
        c.serviceId(),
        c.professionalId(),
        c.startAt(),
        c.fullName(),
        c.phone(),
        c.email(),
        c.note(),
        c.whatsappOptIn(),
        c.termsAccepted(),
        c.code(),
        c.website(),
        c.origin(),
        document);
  }

  @Test
  void aLostTimeAnswers409WithTheClosestFreeOnes_andTheCodeStillWorksForAnother() {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    String otherPhone = "0981" + (100000 + SEQ.incrementAndGet());
    String otherCode = codeFor(otherPhone, Channel.WHATSAPP, null);
    confirmService.confirm(
        salon, confirmBody(otherPhone, otherCode, "Otra Persona", ana.getId(), slot));

    try {
      confirmService.confirm(salon, confirmBody(phone, code, "Ana Gómez", ana.getId(), slot));
      org.junit.jupiter.api.Assertions.fail("expected SLOT_NO_LONGER_AVAILABLE");
    } catch (SlotNoLongerAvailableException e) {
      assertThat(e.getStatusCode().value()).isEqualTo(409);
      assertThat(e.alternatives()).hasSize(3);
      assertThat(e.alternatives()).noneMatch(s -> s.startAt().equals(slot.toString()));
    }
    // The code was not used up: the same person picks the next time.
    Instant next = slot.plus(Duration.ofMinutes(30));
    assertThat(
            confirmService
                .confirm(salon, confirmBody(phone, code, "Ana Gómez", ana.getId(), next))
                .time())
        .isEqualTo("10:30");
  }

  @Test
  void theServerChecksEverythingAgain() {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    // In the past.
    assertRejected(
        () ->
            confirmService.confirm(
                salon,
                confirmBody(
                    phone,
                    code,
                    "Ana Gómez",
                    ana.getId(),
                    Instant.now().minus(Duration.ofDays(1)))),
        HttpStatus.CONFLICT,
        "SLOT_NO_LONGER_AVAILABLE");
    // Beyond the horizon.
    assertRejected(
        () ->
            confirmService.confirm(
                salon,
                confirmBody(phone, code, "Ana Gómez", ana.getId(), slot.plus(Duration.ofDays(90)))),
        HttpStatus.CONFLICT,
        "SLOT_NO_LONGER_AVAILABLE");
    // A professional who does not do the service, and a service that is not offered.
    Professional gina = professional("Gina");
    assertRejected(
        () ->
            confirmService.confirm(
                salon, confirmBody(phone, code, "Ana Gómez", gina.getId(), slot)),
        HttpStatus.NOT_FOUND,
        "BOOKING_PROFESSIONAL_NOT_FOUND");
    var wrongService =
        new PublicBookingRequests.Confirm(
            999_999L,
            ana.getId(),
            slot.toString(),
            "Ana Gómez",
            phone,
            null,
            null,
            false,
            true,
            code,
            null,
            null,
            DOCUMENT);
    assertRejected(
        () -> confirmService.confirm(salon, wrongService),
        HttpStatus.NOT_FOUND,
        "BOOKING_SERVICE_NOT_FOUND");
    // «Cualquiera» is refused when the salon does not allow it.
    assertRejected(
        () -> confirmService.confirm(salon, confirmBody(phone, code, "Ana Gómez", null, slot)),
        HttpStatus.BAD_REQUEST,
        "BOOKING_PROFESSIONAL_REQUIRED");
    assertThat(bookedOf(tenant)).isEmpty();
  }

  @Test
  void theFormIsValidated() {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    assertRejected(
        () ->
            confirmService.confirm(
                salon,
                new PublicBookingRequests.Confirm(
                    corte.getId(),
                    ana.getId(),
                    slot.toString(),
                    "Ana Gómez",
                    phone,
                    null,
                    null,
                    false,
                    false,
                    code,
                    null,
                    null,
                    DOCUMENT)),
        HttpStatus.BAD_REQUEST,
        "TERMS_REQUIRED");
    assertRejected(
        () -> confirmService.confirm(salon, confirmBody(phone, code, "A", ana.getId(), slot)),
        HttpStatus.BAD_REQUEST,
        "INVALID_NAME");
    assertRejected(
        () ->
            confirmService.confirm(
                salon,
                new PublicBookingRequests.Confirm(
                    corte.getId(),
                    ana.getId(),
                    slot.toString(),
                    "Ana Gómez",
                    phone,
                    null,
                    "x".repeat(201),
                    false,
                    true,
                    code,
                    null,
                    null,
                    DOCUMENT)),
        HttpStatus.BAD_REQUEST,
        "NOTE_TOO_LONG");
    assertRejected(
        () ->
            confirmService.confirm(
                salon,
                new PublicBookingRequests.Confirm(
                    corte.getId(),
                    ana.getId(),
                    "ayer",
                    "Ana Gómez",
                    phone,
                    null,
                    null,
                    false,
                    true,
                    code,
                    null,
                    null,
                    DOCUMENT)),
        HttpStatus.BAD_REQUEST,
        "INVALID_START");
    assertThat(bookedOf(tenant)).isEmpty();
  }

  @Test
  void aPhoneCannotHoldMoreFutureTurnosThanTheSalonAllows() {
    config.setMaxFutureAppointments(1);
    settings.save(config);
    String code = codeFor(phone, Channel.WHATSAPP, null);
    confirmService.confirm(salon, confirmBody(phone, code, "Ana Gómez", ana.getId(), slot));

    // Another code for the same phone (the wait is shortened by moving the first row back).
    otps.findAll().stream()
        .filter(o -> o.getTenantId().equals(tenant.getId()))
        .forEach(o -> otps.deleteById(o.getId()));
    String second = codeFor(phone, Channel.WHATSAPP, null);
    assertRejected(
        () ->
            confirmService.confirm(
                salon,
                confirmBody(
                    phone, second, "Ana Gómez", ana.getId(), slot.plus(Duration.ofHours(4)))),
        HttpStatus.CONFLICT,
        "BOOKING_LIMIT_REACHED");
  }

  @Test
  void anyProfessional_isAssignedByD6_theOneWithFewerTurnosThatDay() {
    config.setAllowAnyProfessional(true);
    settings.save(config);
    // Ana already has a turno that day, so at 10:00 Beto is assigned.
    String p1 = "0981" + (100000 + SEQ.incrementAndGet());
    confirmService.confirm(
        salon,
        confirmBody(
            p1,
            codeFor(p1, Channel.WHATSAPP, null),
            "Primera Persona",
            ana.getId(),
            slot.plus(Duration.ofHours(3))));

    String code = codeFor(phone, Channel.WHATSAPP, null);
    PublicBookingDtos.Booked booked =
        confirmService.confirm(salon, confirmBody(phone, code, "Ana Gómez", null, slot));

    assertThat(booked.professionalName()).isEqualTo("Beto");
  }

  @Test
  void twoPeopleConfirmingTheSameTimeAtOnce_exactlyOneWins() throws Exception {
    String p1 = "0981" + (100000 + SEQ.incrementAndGet());
    String p2 = "0981" + (100000 + SEQ.incrementAndGet());
    String c1 = codeFor(p1, Channel.WHATSAPP, null);
    String c2 = codeFor(p2, Channel.WHATSAPP, null);
    ExecutorService pool = Executors.newFixedThreadPool(2);
    CountDownLatch go = new CountDownLatch(1);
    try {
      List<Callable<String>> calls =
          List.of(
              () -> attempt(go, p1, c1, "Persona Uno"), () -> attempt(go, p2, c2, "Persona Dos"));
      List<Future<String>> futures = calls.stream().map(pool::submit).toList();
      go.countDown();
      long wins = 0;
      long lost = 0;
      for (Future<String> f : futures) {
        String r = f.get();
        if (r.equals("OK")) {
          wins++;
        } else if (r.equals("SLOT_NO_LONGER_AVAILABLE")) {
          lost++;
        }
      }
      assertThat(wins).isEqualTo(1);
      assertThat(lost).isEqualTo(1);
      assertThat(bookedOf(tenant)).hasSize(1);
    } finally {
      pool.shutdownNow();
    }
  }

  private String attempt(CountDownLatch go, String rawPhone, String code, String name)
      throws InterruptedException {
    go.await();
    try {
      confirmService.confirm(salon, confirmBody(rawPhone, code, name, ana.getId(), slot));
      return "OK";
    } catch (ResponseStatusException e) {
      return e.getReason();
    }
  }

  // ── Notices, honeypot, neutrality ──────────────────────────────────────────────────────────

  @Test
  void withAManageLinkAndConsent_theConfirmationGoesOverWhatsApp() {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    var body =
        new PublicBookingRequests.Confirm(
            corte.getId(),
            ana.getId(),
            slot.toString(),
            "María Pérez",
            phone,
            null,
            null,
            true,
            true,
            code,
            null,
            null,
            DOCUMENT);
    confirmService.confirm(salon, body);
    Appointment a = bookedOf(tenant).get(0);

    assertThat(messages.findByTenantIdAndAppointmentIdOrderByIdDesc(tenant.getId(), a.getId()))
        .anySatisfy(
            m -> {
              assertThat(m.getTemplate()).isEqualTo("pelu_turno_confirmado");
              assertThat(m.getPurpose()).isEqualTo("BOOKING");
            });
  }

  @Test
  void withoutAManageLink_noWhatsAppTemplateIsQueued_theBookingStillWorks() {
    links.setAvailable(false);
    String code = codeFor(phone, Channel.WHATSAPP, null);
    var body =
        new PublicBookingRequests.Confirm(
            corte.getId(),
            ana.getId(),
            slot.toString(),
            "María Pérez",
            phone,
            null,
            null,
            true,
            true,
            code,
            null,
            null,
            DOCUMENT);
    PublicBookingDtos.Booked booked = confirmService.confirm(salon, body);

    assertThat(booked.status()).isEqualTo("CONFIRMED");
    Appointment a = bookedOf(tenant).get(0);
    assertThat(messages.findByTenantIdAndAppointmentIdOrderByIdDesc(tenant.getId(), a.getId()))
        .isEmpty();
  }

  @Test
  void theHoneypotAnswersSuccessWithoutSendingOrCreatingAnything() {
    var otpBody = new PublicBookingRequests.Otp(phone, null, "WHATSAPP", "http://spam.example");
    var otpResponse = controller.otp(config.getSlug(), otpBody, new MockHttpServletRequest());
    assertThat(otpResponse.getStatusCode().value()).isEqualTo(200);
    assertThat(gateway.sentMessages()).isEmpty();
    assertThat(otps.findAll().stream().filter(o -> o.getTenantId().equals(tenant.getId())))
        .isEmpty();

    var confirmBody =
        new PublicBookingRequests.Confirm(
            corte.getId(),
            ana.getId(),
            slot.toString(),
            "Bot",
            phone,
            null,
            null,
            false,
            true,
            "123456",
            "x",
            null,
            DOCUMENT);
    var confirmResponse =
        controller.confirm(config.getSlug(), confirmBody, new MockHttpServletRequest());
    assertThat(confirmResponse.getStatusCode().value()).isEqualTo(200);
    assertThat(bookedOf(tenant)).isEmpty();
  }

  @Test
  void aSalonThatIsNotOpenAnswersTheNeutralBodyToTheCodeAndTheConfirmation() {
    config.setAcceptingBookings(false);
    settings.save(config);

    var otp =
        controller.otp(
            config.getSlug(),
            new PublicBookingRequests.Otp(phone, null, "WHATSAPP", null),
            new MockHttpServletRequest());
    var confirm =
        controller.confirm(
            config.getSlug(),
            confirmBody(phone, "123456", "Ana Gómez", ana.getId(), slot),
            new MockHttpServletRequest());

    assertThat(otp.getBody()).isEqualTo(PublicBookingDtos.Unavailable.instance());
    assertThat(confirm.getBody()).isEqualTo(PublicBookingDtos.Unavailable.instance());
    assertThat(gateway.sentMessages()).isEmpty();
  }

  // ── RSV-10: the origin of the link ─────────────────────────────────────────────────────────

  /** Books once with this raw {@code ?c=} value and returns the turno that was created. */
  private Appointment bookWithOrigin(String origin) {
    String code = codeFor(phone, Channel.WHATSAPP, null);
    var b = confirmBody(phone, code, "Ana Gómez", ana.getId(), slot);
    confirmService.confirm(
        salon,
        new PublicBookingRequests.Confirm(
            b.serviceId(),
            b.professionalId(),
            b.startAt(),
            b.fullName(),
            b.phone(),
            b.email(),
            b.note(),
            b.whatsappOptIn(),
            b.termsAccepted(),
            b.code(),
            b.website(),
            origin,
            DOCUMENT));
    return bookedOf(tenant).get(0);
  }

  /**
   * The client of a turno, read fresh (the turno's own reference is lazy and the session is over).
   */
  private Client clientOf(Appointment a) {
    return clients
        .findById(
            clients.findAll().stream()
                .filter(c -> c.getTenant().getId().equals(tenant.getId()))
                .filter(c -> c.getId().equals(appointmentClientId(a)))
                .findFirst()
                .orElseThrow()
                .getId())
        .orElseThrow();
  }

  private Long appointmentClientId(Appointment a) {
    return a.getClient().getId(); // the id of a lazy proxy is available without a session
  }

  @Test
  void theOriginOfTheLinkIsKeptOnTheTurno_andBecomesTheChannelOfANewClient() {
    Appointment a = bookWithOrigin(" Instagram ");

    assertThat(a.getBookingOrigin()).isEqualTo("instagram");
    assertThat(a.getBookedAt()).isNotNull();
    assertThat(clientOf(a).getAcquisitionChannel())
        .isEqualTo(com.cursorpoc.backend.domain.enums.ClientAcquisitionChannel.INSTAGRAM);
  }

  @Test
  void localMapsToPasoPorElLocal_andWhatsappToOtroWithItsDetail() {
    Appointment local = bookWithOrigin("local");
    assertThat(clientOf(local).getAcquisitionChannel())
        .isEqualTo(com.cursorpoc.backend.domain.enums.ClientAcquisitionChannel.PASO_POR_EL_LOCAL);
  }

  @Test
  void whatsappIsOtroWithTheDetailWhatsApp() {
    Appointment a = bookWithOrigin("whatsapp");
    assertThat(a.getBookingOrigin()).isEqualTo("whatsapp");
    assertThat(clientOf(a).getAcquisitionChannel())
        .isEqualTo(com.cursorpoc.backend.domain.enums.ClientAcquisitionChannel.OTRO);
    assertThat(clientOf(a).getAcquisitionChannelOther()).isEqualTo("WhatsApp");
  }

  @Test
  void anUnknownOriginIsIgnored_andTheBookingStillWorks() {
    Appointment a = bookWithOrigin("<script>");

    assertThat(a.getBookingOrigin()).isNull();
    assertThat(a.getStatus()).isNotNull();
    assertThat(clientOf(a).getAcquisitionChannel())
        .isEqualTo(com.cursorpoc.backend.domain.enums.ClientAcquisitionChannel.RESERVA_ONLINE);
  }
}
