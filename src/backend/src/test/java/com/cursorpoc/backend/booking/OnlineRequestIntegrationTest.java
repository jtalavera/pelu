package com.cursorpoc.backend.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.domain.Appointment;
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
import com.cursorpoc.backend.repository.WhatsAppMessageRepository;
import com.cursorpoc.backend.service.AppointmentService;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest.ProfessionalEntry;
import com.cursorpoc.backend.whatsapp.FakeManageLinkProvider;
import com.cursorpoc.backend.whatsapp.FakeWhatsAppGateway;
import com.cursorpoc.backend.whatsapp.WhatsAppAccess;
import com.cursorpoc.backend.whatsapp.WhatsAppTemplateStatusService;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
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

/**
 * RSV-07 against the real context: the salon's list of online requests, approving, rejecting
 * (reason required, never sent), proposing another time (her pick confirms directly), the expiry
 * job, isolation between salons and the «awaiting approval» policy that silences reminders.
 */
@SpringBootTest
@ActiveProfiles("test")
class OnlineRequestIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();
  private static final ZoneId ZONE = ZoneId.of("America/Asuncion");

  @Autowired PublicManageService manage;
  @Autowired OnlineRequestService requests;
  @Autowired OnlineRequestExpiry expiry;
  @Autowired com.cursorpoc.backend.whatsapp.AwaitingApprovalPolicy policy;
  @Autowired com.cursorpoc.backend.whatsapp.WhatsAppReminderNotifier reminderNotifier;
  @Autowired ManageLinks links;
  @Autowired PublicBookingService publicService;
  @Autowired BookingSettingsService settingsService;
  @Autowired BookingSettingsRepository settings;
  @Autowired AppointmentRepository appointments;
  @Autowired AppointmentService appointmentService;
  @Autowired ClientRepository clients;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired ProfessionalRepository professionals;
  @Autowired ProfessionalScheduleRepository schedules;
  @Autowired ServiceCategoryRepository categories;
  @Autowired SalonServiceRepository services;
  @Autowired BusinessProfileRepository businessProfiles;
  @Autowired FeatureFlagRepository flags;
  @Autowired FakeWhatsAppGateway gateway;
  @Autowired FakeManageLinkProvider linkProvider;
  @Autowired WhatsAppTemplateStatusService templateStatus;
  @Autowired WhatsAppMessageRepository messages;

  private Tenant tenant;
  private Tenant other;
  private Professional ana;
  private SalonService corte;
  private BookingSettings config;
  private OpenSalon salon;
  private OpenSalon otherSalon;
  private Client client;
  private Appointment appt;
  private Instant slot;

  @BeforeEach
  void setUp() {
    for (String key : new String[] {WhatsAppAccess.FLAG, WhatsAppAccess.BOOKING_FLAG}) {
      FeatureFlag f = flags.findByFlagKey(key).orElseGet(FeatureFlag::new);
      f.setFlagKey(key);
      f.setEnabled(true);
      flags.save(f);
    }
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
    linkProvider.setAvailable(true);

    Tier tier = new Tier();
    tier.setName("t-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = newTenant(tier, "Salón Bella");
    other = newTenant(tier, "Salón Otro");
    otherSalon = new OpenSalon(other.getId(), other.getName());

    ana = professional(tenant, "Ana");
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
    config.setCancelDeadlineHours(2);
    config = settings.save(config);
    settingsService.updateCatalog(
        tenant.getId(),
        new BookingCatalogRequest(
            List.of(corte.getId()),
            List.of(new ProfessionalEntry(ana.getId(), true, List.of(corte.getId())))));
    salon = new OpenSalon(tenant.getId(), tenant.getName());

    client = new Client();
    client.setTenant(tenant);
    client.setFullName("MARÍA PÉREZ");
    client.setPhone("0981 555 666");
    client.setEmail("maria@example.com");
    client.setActive(true);
    client.setVisitCount(0);
    client = clients.save(client);

    slot = LocalDate.now(ZONE).plusDays(3).atTime(LocalTime.of(10, 0)).atZone(ZONE).toInstant();
    config.setRequireApproval(true);
    config.setApprovalExpiryHours(24);
    settings.save(config);
    appt = booking(slot);
  }

  private Tenant newTenant(Tier tier, String name) {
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

  /** An online turno, as the booking leaves it. */
  private Appointment booking(Instant startAt) {
    Appointment a = new Appointment();
    a.setTenant(tenant);
    a.setClient(client);
    a.setProfessional(ana);
    a.setSalonService(corte);
    a.setStartAt(startAt);
    a.setEndAt(startAt.plus(Duration.ofMinutes(30)));
    a.setStatus(AppointmentStatus.PENDING);
    a.setRequestedAt(Instant.now());
    a.setSource(AppointmentSource.ONLINE);
    a.setContactPhone("+595981555666");
    a.setContactEmail("maria@example.com");
    a.setContactWhatsappOptIn(true);
    return appointments.saveAndFlush(a);
  }

  private Appointment reload() {
    return appointments.findById(appt.getId()).orElseThrow();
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

  private List<String> templates() {
    return messages
        .findByTenantIdAndAppointmentIdOrderByIdDesc(tenant.getId(), appt.getId())
        .stream()
        .map(m -> m.getTemplate())
        .toList();
  }

  @Test
  void theListShowsTheWaitingRequestsOfThisSalonOnly() {
    var out = requests.list(tenant.getId());
    assertThat(out.requests()).extracting(r -> r.id()).containsExactly(appt.getId());
    assertThat(out.requests().get(0).clientPhone()).isEqualTo("+595981555666");
    assertThat(out.requests().get(0).expiresAt()).isNotNull();
    assertThat(requests.pendingCount(tenant.getId())).isEqualTo(1);
    assertThat(requests.list(other.getId()).requests()).isEmpty();
    assertThat(requests.pendingCount(other.getId())).isZero();
  }

  @Test
  void approvingConfirmsAndTellsTheClientOnce_andASecondApprovalChangesNothing() {
    requests.approve(tenant.getId(), appt.getId());

    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.CONFIRMED);
    assertThat(reload().getRequestedAt()).isNull();
    assertThat(templates()).containsExactly("pelu_turno_confirmado");
    assertRejected(
        () -> requests.approve(tenant.getId(), appt.getId()),
        HttpStatus.CONFLICT,
        "REQUEST_NOT_PENDING");
    assertThat(templates()).hasSize(1);
    assertThat(requests.pendingCount(tenant.getId())).isZero();
  }

  @Test
  void rejectingNeedsAReason_cancelsAndNeverSendsTheReason() {
    assertRejected(
        () -> requests.reject(tenant.getId(), appt.getId(), "  "),
        HttpStatus.BAD_REQUEST,
        "REASON_REQUIRED");
    assertRejected(
        () -> requests.reject(tenant.getId(), appt.getId(), "x".repeat(201)),
        HttpStatus.BAD_REQUEST,
        "REASON_TOO_LONG");
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.PENDING);

    requests.reject(tenant.getId(), appt.getId(), "Ese día estamos cerrados por duelo");

    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.CANCELLED);
    assertThat(reload().getCancelReason()).contains("duelo");
    assertThat(templates()).containsExactly("pelu_turno_no_disponible");
    assertThat(
            messages
                .findByTenantIdAndAppointmentIdOrderByIdDesc(tenant.getId(), appt.getId())
                .get(0)
                .getPayload())
        .doesNotContain("duelo");
    assertRejected(
        () -> requests.reject(tenant.getId(), appt.getId(), "otra vez"),
        HttpStatus.CONFLICT,
        "REQUEST_NOT_PENDING");
  }

  @Test
  void anotherSalonCannotAnswerMyRequest_orASalonTurno() {
    assertRejected(
        () -> requests.approve(other.getId(), appt.getId()),
        HttpStatus.NOT_FOUND,
        "REQUEST_NOT_FOUND");
    assertRejected(
        () -> requests.reject(other.getId(), appt.getId(), "no"),
        HttpStatus.NOT_FOUND,
        "REQUEST_NOT_FOUND");
    assertRejected(
        () -> requests.propose(other.getId(), appt.getId()),
        HttpStatus.NOT_FOUND,
        "REQUEST_NOT_FOUND");
    Appointment own = reload();
    own.setSource(AppointmentSource.STAFF);
    appointments.saveAndFlush(own);
    assertRejected(
        () -> requests.approve(tenant.getId(), appt.getId()),
        HttpStatus.NOT_FOUND,
        "REQUEST_NOT_FOUND");
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.PENDING);
  }

  @Test
  void proposingKeepsItPending_andHerPickFromTheLinkConfirmsDirectly() {
    requests.propose(tenant.getId(), appt.getId());
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.PENDING);
    assertThat(reload().getProposalSentAt()).isNotNull();
    assertThat(templates()).containsExactly("pelu_propuesta_horario");

    Instant other10 = slot.plus(Duration.ofDays(1));
    manage.reschedule(salon, links.token(reload()), other10);

    Appointment after = reload();
    assertThat(after.getStatus()).isEqualTo(AppointmentStatus.CONFIRMED);
    assertThat(after.getStartAt()).isEqualTo(other10);
    assertThat(after.getProposalSentAt()).isNull();
    assertThat(templates()).contains("pelu_turno_confirmado");
  }

  @Test
  void withoutAProposalAMoveGoesBackToPending() {
    requests.approve(tenant.getId(), appt.getId());
    manage.reschedule(salon, links.token(reload()), slot.plus(Duration.ofDays(1)));
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.PENDING);
    assertThat(reload().getRequestedAt()).isNotNull();
  }

  @Test
  void theExpiryJobRejectsOnlyTheRequestsLeftWaitingTooLong() {
    Instant now = Instant.now();
    expiry.expireDue(now.plus(Duration.ofHours(23)));
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.PENDING);

    expiry.expireDue(now.plus(Duration.ofHours(25)));

    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.CANCELLED);
    assertThat(templates()).containsExactly("pelu_turno_no_disponible");
    expiry.expireDue(now.plus(Duration.ofHours(30))); // already closed: no second notice
    assertThat(templates()).hasSize(1);
  }

  @Test
  void aProposalRestartsTheClock() {
    Instant now = Instant.now();
    requests.propose(tenant.getId(), appt.getId());
    // The request is 30 h old but the proposal is new: still waiting for her pick.
    Appointment a = reload();
    a.setRequestedAt(now.minus(Duration.ofHours(30)));
    appointments.saveAndFlush(a);
    expiry.expireDue(now.plus(Duration.ofHours(1)));
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.PENDING);
    expiry.expireDue(now.plus(Duration.ofHours(25)));
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.CANCELLED);
  }

  @Test
  void aRequestIsAwaitingApproval_aSalonTurnOrAnApprovedOneIsNot() {
    assertThat(policy.isAwaitingApproval(reload())).isTrue();
    requests.approve(tenant.getId(), appt.getId());
    assertThat(policy.isAwaitingApproval(reload())).isFalse();
    Appointment staff = reload();
    staff.setStatus(AppointmentStatus.PENDING);
    staff.setSource(AppointmentSource.STAFF);
    assertThat(policy.isAwaitingApproval(staff)).isFalse();
  }
}
