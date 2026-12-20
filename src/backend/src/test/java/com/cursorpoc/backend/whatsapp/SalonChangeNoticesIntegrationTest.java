package com.cursorpoc.backend.whatsapp;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;

import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.FeatureFlag;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceCategory;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.WhatsAppMessage;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.FeatureFlagRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceCategoryRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.repository.WhatsAppMessageRepository;
import com.cursorpoc.backend.repository.WhatsAppOptOutRepository;
import com.cursorpoc.backend.repository.WhatsAppTemplateStatusRepository;
import com.cursorpoc.backend.repository.WhatsAppUnreachableRepository;
import com.cursorpoc.backend.service.AppointmentService;
import com.cursorpoc.backend.web.dto.AppointmentResponse;
import com.cursorpoc.backend.web.dto.AppointmentStatusUpdateRequest;
import com.cursorpoc.backend.web.dto.AppointmentUpdateRequest;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * HU-WAP-04 criterio 10: what the client is told when the SALON changes or cancels her turno from
 * the agenda — against the real context and the fake provider, going through the real {@link
 * AppointmentService} like the controller does.
 */
@SpringBootTest
@ActiveProfiles("test")
class SalonChangeNoticesIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();
  private static final AtomicLong PHONE_SEQ = new AtomicLong(300_000);

  /** A future start, so the service accepts the edit. */
  private static final Instant START =
      Instant.now().plus(5, ChronoUnit.DAYS).truncatedTo(ChronoUnit.HOURS);

  @Autowired com.cursorpoc.backend.booking.SalonChangeNotices notices;
  @Autowired FakeManageLinkProvider links;
  @Autowired PropertyBookingMessagingSettings settings;
  @Autowired AppointmentService appointmentService;
  @Autowired AppointmentRepository appointmentRepository;
  @Autowired FakeWhatsAppGateway gateway;
  @Autowired FakeFallbackEmailSender emails;
  @Autowired WhatsAppConsentService consent;
  @Autowired WhatsAppTemplateStatusService templateStatus;
  @Autowired WhatsAppMessageRepository messages;
  @Autowired WhatsAppOptOutRepository optOuts;
  @Autowired WhatsAppUnreachableRepository unreachable;
  @Autowired WhatsAppTemplateStatusRepository statusRepository;
  @Autowired FeatureFlagRepository flags;
  @Autowired TenantRepository tenantRepository;
  @Autowired TierRepository tierRepository;
  @Autowired ClientRepository clientRepository;
  @Autowired ProfessionalRepository professionalRepository;
  @Autowired ServiceCategoryRepository categoryRepository;
  @Autowired SalonServiceRepository serviceRepository;
  @Autowired PlatformTransactionManager txManager;
  @Autowired com.cursorpoc.backend.repository.BookingSettingsRepository bookingSettings;

  /**
   * Phone and email are UNIQUE per test: the fake gateway and the fake email sender are singletons
   * shared with the other WhatsApp test classes of the same Spring context, and their asynchronous
   * sends can land at any time. Every assertion looks only at what went to THIS test's recipient.
   */
  private String phoneForm;

  private String phone;
  private String email;

  private TransactionTemplate tx;
  private Tenant tenant;
  private Professional professional;
  private SalonService service;

  @BeforeEach
  void setUp() {
    tx = new TransactionTemplate(txManager);
    long n = PHONE_SEQ.incrementAndGet();
    phoneForm = "0981" + n;
    phone = "+595981" + n;
    email = "ana" + n + "@example.com";
    gateway.clear();
    emails.clear();
    optOuts.deleteAll();
    unreachable.deleteAll();
    statusRepository.deleteAll();
    setFlag(WhatsAppAccess.FLAG, true);
    setFlag(WhatsAppAccess.BOOKING_FLAG, true);
    links.setAvailable(true);
    templateStatus.refresh();

    Tier tier = new Tier();
    tier.setName("t-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tierRepository.save(tier);
    tenant = new Tenant();
    tenant.setName("Salón Bella " + SEQ.incrementAndGet());
    tenant.setTier(tier);
    tenant = tenantRepository.save(tenant);
    settings.override(tenant.getId(), null);

    professional = new Professional();
    professional.setTenant(tenant);
    professional.setFullName("Laura");
    professional.setActive(true);
    professional = professionalRepository.save(professional);

    ServiceCategory category = new ServiceCategory();
    category.setTenant(tenant);
    category.setName("Cat " + System.nanoTime());
    category.setActive(true);
    category = categoryRepository.save(category);
    service = new SalonService();
    service.setTenant(tenant);
    service.setCategory(category);
    service.setName("Corte");
    service.setPriceMinor(new BigDecimal("50000"));
    service.setDurationMinutes(30);
    service.setActive(true);
    service = serviceRepository.save(service);
  }

  private void setFlag(String key, boolean on) {
    FeatureFlag f = flags.findByFlagKey(key).orElseGet(FeatureFlag::new);
    f.setFlagKey(key);
    f.setEnabled(on);
    flags.save(f);
  }

  private long tenantId() {
    return tenant.getId();
  }

  private Client client(String fullName, String phoneText, String emailText, boolean optIn) {
    Client c = new Client();
    c.setTenant(tenant);
    c.setFullName(fullName);
    c.setPhone(phoneText);
    c.setEmail(emailText);
    c.setActive(true);
    c.setVisitCount(0);
    c.setWhatsappOptIn(optIn);
    c.setWhatsappOptInPhone(optIn ? this.phone : null); // the consent is for THIS test's number
    return clientRepository.save(c);
  }

  private Appointment appointment(Client client, Instant start) {
    Appointment a = new Appointment();
    a.setTenant(tenant);
    a.setClient(client);
    a.setProfessional(professional);
    a.setSalonService(service);
    a.setStartAt(start);
    a.setEndAt(start.plusSeconds(1800));
    a.setStatus(AppointmentStatus.PENDING);
    return appointmentRepository.save(a);
  }

  private Appointment appointment(Client client, Instant start, AppointmentStatus status) {
    Appointment a = appointment(client, start);
    a.setStatus(status);
    return appointmentRepository.save(a);
  }

  private Professional otherProfessional() {
    Professional p = new Professional();
    p.setTenant(tenant);
    p.setFullName("Marta");
    p.setActive(true);
    return professionalRepository.save(p);
  }

  private List<FakeWhatsAppGateway.SentMessage> sentToMe() {
    return gateway.sentMessages().stream().filter(m -> phone.equals(m.message().to())).toList();
  }

  private List<FakeFallbackEmailSender.SentEmail> emailsToMe() {
    return emails.sentEmails().stream().filter(e -> email.equals(e.to())).toList();
  }

  private AppointmentResponse get(Appointment a) {
    return appointmentService.get(tenantId(), a.getId());
  }

  /** The salon edits the turno (what the controller does): load, update, then tell the client. */
  private AppointmentResponse edit(Appointment a, long professionalId, Instant start) {
    AppointmentResponse before = get(a);
    AppointmentResponse after =
        appointmentService.update(
            tenantId(),
            a.getId(),
            new AppointmentUpdateRequest(
                a.getClient().getId(), professionalId, service.getId(), start.toString()));
    notices.afterEdit(tenantId(), before, after);
    return after;
  }

  private void cancel(Appointment a) {
    AppointmentResponse before = get(a);
    AppointmentResponse after =
        appointmentService.updateStatus(
            tenantId(), a.getId(), new AppointmentStatusUpdateRequest("CANCELLED", null));
    notices.afterStatusChange(tenantId(), before, after);
  }

  private void awaitSent(int n) {
    await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> assertThat(sentToMe()).hasSize(n));
  }

  @Test
  void aNewTime_sendsTheConfirmedTemplate_withTheNewDataAndTheNewLink() {
    Client c = client("María José", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);

    edit(a, professional.getId(), START.plus(2, ChronoUnit.HOURS));

    awaitSent(1);
    WhatsAppOutboundMessage sent = sentToMe().get(0).message();
    assertThat(sent.templateName()).isEqualTo("pelu_turno_confirmado");
    assertThat(sent.bodyParameters().get(0)).isEqualTo("María");
    assertThat(sent.bodyParameters().get(2)).isEqualTo("Corte");
    assertThat(sent.buttons()).hasSize(1);
    assertThat(emailsToMe()).isEmpty();
  }

  @Test
  void onlyAnotherProfessional_sameTime_alsoNotifies_withTheNewProfessional() {
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);
    Professional marta = otherProfessional();

    edit(a, marta.getId(), START);

    awaitSent(1);
    WhatsAppOutboundMessage sent = sentToMe().get(0).message();
    assertThat(sent.templateName()).isEqualTo("pelu_turno_confirmado");
    assertThat(sent.bodyParameters().get(5)).isEqualTo("Marta");
  }

  @Test
  void twoChangesOfTheSameTime_areTwoNotices_notDeduplicated() {
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);
    Professional marta = otherProfessional();

    edit(a, marta.getId(), START);
    edit(a, professional.getId(), START);

    awaitSent(2);
    assertThat(sentToMe().get(0).message().bodyParameters().get(5)).isEqualTo("Marta");
    assertThat(sentToMe().get(1).message().bodyParameters().get(5)).isEqualTo("Laura");
  }

  @Test
  void nothingRelevantChanged_sendsNothing() {
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);

    edit(a, professional.getId(), START);

    assertThat(sentToMe()).isEmpty();
    assertThat(emailsToMe()).isEmpty();
    assertThat(messages.findByTenantIdAndAppointmentIdOrderByIdDesc(tenantId(), a.getId()))
        .isEmpty();
  }

  @Test
  void aCancellationFromTheAgenda_sendsTheCancelledTemplate_withTheBookAgainLink() {
    com.cursorpoc.backend.domain.BookingSettings page =
        new com.cursorpoc.backend.domain.BookingSettings(tenant);
    page.setSlug("bella-" + tenantId());
    bookingSettings.save(page);
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);

    cancel(a);

    awaitSent(1);
    WhatsAppOutboundMessage sent = sentToMe().get(0).message();
    assertThat(sent.templateName()).isEqualTo("pelu_turno_cancelado_v2");
    assertThat(sent.bodyParameters()).hasSize(4);
    assertThat(sent.buttons()).containsExactly(WhatsAppButton.url(0, "bella-" + tenantId()));
  }

  @Test
  void otherStatusChanges_tellTheClientNothing() {
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);

    AppointmentResponse before = get(a);
    AppointmentResponse after =
        appointmentService.updateStatus(
            tenantId(), a.getId(), new AppointmentStatusUpdateRequest("IN_PROGRESS", null));
    notices.afterStatusChange(tenantId(), before, after);

    assertThat(messages.findByTenantIdAndAppointmentIdOrderByIdDesc(tenantId(), a.getId()))
        .isEmpty();
  }

  @Test
  void aClientWithoutConsent_getsTheNoticeByEmail() {
    Client c = client("Ana", phoneForm, email, false);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);

    edit(a, professional.getId(), START.plus(1, ChronoUnit.HOURS));

    await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> assertThat(emailsToMe()).hasSize(1));
    assertThat(sentToMe()).isEmpty();
  }

  @Test
  void anOnlineTurnoStillWaitingForApproval_getsThePendingNotice_neverAFalseConfirmation() {
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.PENDING);
    a.setSource(com.cursorpoc.backend.domain.enums.AppointmentSource.ONLINE);
    a.setContactPhone(phoneForm);
    a.setContactEmail(email);
    a.setContactWhatsappOptIn(true);
    appointmentRepository.save(a);

    edit(a, professional.getId(), START.plus(1, ChronoUnit.HOURS));

    awaitSent(1);
    assertThat(sentToMe().get(0).message().templateName()).isEqualTo("pelu_turno_pendiente");
  }

  @Test
  void aSalonWithoutALink_sendsTheEditNoticeByEmail_withoutALink_andTheEditStillWorks() {
    links.setAvailable(false);
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);

    AppointmentResponse after = edit(a, professional.getId(), START.plus(1, ChronoUnit.HOURS));

    assertThat(after.startAt()).isEqualTo(START.plus(1, ChronoUnit.HOURS).toString());
    await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> assertThat(emailsToMe()).hasSize(1));
    FakeFallbackEmailSender.SentEmail mail = emailsToMe().get(0);
    assertThat(mail.subject()).isEqualTo("Tu turno está confirmado");
    assertThat(mail.body()).contains("Corte").doesNotContain("botón").doesNotContain("/r/");
    assertThat(sentToMe()).isEmpty(); // WhatsApp cannot carry it: the template needs a link
    assertThat(messages.findByTenantIdAndAppointmentIdOrderByIdDesc(tenantId(), a.getId()))
        .singleElement()
        .satisfies(m -> assertThat(m.getErrorCode()).isEqualTo(BookingNotifier.REASON_NO_LINK));
  }

  @Test
  void aCancellationOfASalonWithoutABookingAddress_goesByEmail() {
    // This tenant has no BookingSettings at all: no slug, so no link for the button.
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);

    cancel(a);

    await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> assertThat(emailsToMe()).hasSize(1));
    assertThat(emailsToMe().get(0).subject()).isEqualTo("Tu turno fue cancelado");
    assertThat(emailsToMe().get(0).body()).contains("quedó cancelado").doesNotContain("/r/");
    assertThat(sentToMe()).isEmpty();
  }

  @Test
  void noLinkAndNoEmail_isOnlyRecorded_andNothingIsSent() {
    links.setAvailable(false);
    Client c = client("Ana", phoneForm, null, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);

    edit(a, professional.getId(), START.plus(1, ChronoUnit.HOURS));

    assertThat(messages.findByTenantIdAndAppointmentIdOrderByIdDesc(tenantId(), a.getId()))
        .singleElement()
        .satisfies(m -> assertThat(m.getErrorCode()).isEqualTo(BookingNotifier.REASON_NO_LINK));
    assertThat(sentToMe()).isEmpty();
    assertThat(emailsToMe()).isEmpty();
  }

  @Test
  void aQueuedReminderOfTheSameTime_survivesAChangeOfProfessionalOnly() {
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CONFIRMED);
    WhatsAppMessage reminder = new WhatsAppMessage();
    reminder.setTenantId(tenantId());
    reminder.setAppointmentId(a.getId());
    reminder.setPurpose("REMINDER");
    reminder.setStatus(WhatsAppMessage.QUEUED);
    reminder.setDedupKey("appt:" + a.getId() + ":REMINDER:" + START.getEpochSecond());
    reminder.setPayload("{}");
    reminder.setTemplate("pelu_recordatorio_turno");
    reminder.setRecipient(phone);
    reminder.setQueuedAt(Instant.now());
    // Saved straight to the table (no dispatch), so it stays QUEUED while the test looks.
    reminder.setNextAttemptAt(Instant.now().plus(1, ChronoUnit.DAYS));
    reminder = messages.save(reminder);

    edit(a, otherProfessional().getId(), START);

    assertThat(messages.findById(reminder.getId()).orElseThrow().getStatus())
        .isEqualTo(WhatsAppMessage.QUEUED);
  }

  // ---- HU-110: the salon BOOKS a turno (the agenda, or the assistant's card) ----

  @Test
  void aTurnoBookedByTheSalon_sendsTheConfirmedTemplate_withTheLink() {
    Client c = client("María José", phoneForm, email, true);
    Appointment a = appointment(c, START);

    notices.afterCreate(tenantId(), get(a));

    awaitSent(1);
    WhatsAppOutboundMessage sent = sentToMe().get(0).message();
    assertThat(sent.templateName()).isEqualTo("pelu_turno_confirmado");
    assertThat(sent.bodyParameters().get(0)).isEqualTo("María");
    assertThat(sent.bodyParameters().get(2)).isEqualTo("Corte");
    assertThat(sent.buttons()).hasSize(1);
    assertThat(emailsToMe()).isEmpty();
  }

  @Test
  void aTurnoBookedByTheSalon_forAClientWithoutConsent_goesByEmail() {
    Client c = client("Ana", phoneForm, email, false);
    Appointment a = appointment(c, START);

    notices.afterCreate(tenantId(), get(a));

    await().atMost(Duration.ofSeconds(10)).untilAsserted(() -> assertThat(emailsToMe()).hasSize(1));
    assertThat(sentToMe()).isEmpty();
  }

  @Test
  void aTurnoBookedByTheSalon_forAClientWithNeitherPhoneNorEmail_sendsAndLogsNothing() {
    Client c = client("Ana", null, null, false);
    Appointment a = appointment(c, START);

    notices.afterCreate(tenantId(), get(a));

    assertThat(sentToMe()).isEmpty();
    assertThat(emailsToMe()).isEmpty();
    assertThat(messages.findByTenantIdAndAppointmentIdOrderByIdDesc(tenantId(), a.getId()))
        .isEmpty();
  }

  @Test
  void aTurnoAlreadyInThePast_sendsNothing() {
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, Instant.now().minus(2, ChronoUnit.HOURS));

    notices.afterCreate(tenantId(), get(a));

    assertThat(sentToMe()).isEmpty();
    assertThat(emailsToMe()).isEmpty();
  }

  @Test
  void aClosedTurno_sendsNothing() {
    Client c = client("Ana", phoneForm, email, true);
    Appointment a = appointment(c, START, AppointmentStatus.CANCELLED);

    notices.afterCreate(tenantId(), get(a));

    assertThat(sentToMe()).isEmpty();
    assertThat(emailsToMe()).isEmpty();
  }
}
