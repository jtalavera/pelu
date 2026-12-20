package com.cursorpoc.backend.booking;

import static org.assertj.core.api.Assertions.assertThat;

import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.BusinessProfile;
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
import com.cursorpoc.backend.repository.AuditLogRepository;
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
import com.cursorpoc.backend.web.dto.AppointmentStatusUpdateRequest;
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
 * RSV-06 against the real context: the signed link (regenerable, killed by every change, never
 * another salon's), what the person sees, the deadline for cancelling and moving, the move itself
 * and the notices it produces.
 */
@SpringBootTest
@ActiveProfiles("test")
class PublicManageIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();
  private static final ZoneId ZONE = ZoneId.of("America/Asuncion");

  @Autowired PublicManageService manage;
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
  @Autowired AuditLogRepository auditLogs;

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
    a.setStatus(AppointmentStatus.CONFIRMED);
    a.setSource(AppointmentSource.ONLINE);
    a.setContactPhone("+595981555666");
    a.setContactEmail("maria@example.com");
    a.setContactWhatsappOptIn(true);
    return appointments.saveAndFlush(a);
  }

  private String token() {
    return links.token(appointments.findById(appt.getId()).orElseThrow());
  }

  private Appointment reload() {
    return appointments.findById(appt.getId()).orElseThrow();
  }

  private void assertNotFound(Runnable call) {
    try {
      call.run();
      org.junit.jupiter.api.Assertions.fail("expected 404");
    } catch (ResponseStatusException e) {
      assertThat(e.getStatusCode().value()).isEqualTo(404);
      assertThat(e.getReason()).isEqualTo("MANAGE_LINK_NOT_FOUND");
    }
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

  // ── The link ───────────────────────────────────────────────────────────────────────────────

  @Test
  void theTokenIsRegeneratedNotStored_andOpensExactlyThatTurno() {
    String t = token();
    assertThat(t).isEqualTo(token()); // same inputs, same token
    assertThat(links.verify(tenant.getId(), t)).map(Appointment::getId).contains(appt.getId());
    assertThat(links.linkSuffix(tenant.getId(), appt.getId()))
        .contains(config.getSlug() + "/turno/" + t);
    assertThat(links.url(reload())).hasValueSatisfying(u -> assertThat(u).endsWith("/turno/" + t));
  }

  @Test
  void aWrongOrMalformedOrForeignTokenOpensNothing() {
    String t = token();
    String id = t.substring(0, t.indexOf('.'));
    String mac = t.substring(t.indexOf('.') + 1);
    assertThat(links.verify(tenant.getId(), id + "." + "0".repeat(mac.length()))).isEmpty();
    assertThat(links.verify(tenant.getId(), t + "x")).isEmpty();
    assertThat(links.verify(tenant.getId(), "garbage")).isEmpty();
    assertThat(links.verify(tenant.getId(), "." + mac)).isEmpty();
    assertThat(links.verify(tenant.getId(), id + ".")).isEmpty();
    assertThat(links.verify(tenant.getId(), null)).isEmpty();
    // Another salon cannot open it, even with the right token.
    assertThat(links.verify(other.getId(), t)).isEmpty();
  }

  @Test
  void everyBadLinkAnswersTheSameNotFound() {
    assertNotFound(() -> manage.view(salon, "garbage"));
    assertNotFound(() -> manage.view(salon, "1.abc"));
    assertNotFound(() -> manage.view(otherSalon, token()));
    assertNotFound(() -> manage.cancel(otherSalon, token(), null));
  }

  // ── What she sees ──────────────────────────────────────────────────────────────────────────

  @Test
  void sheSeesOnlyThatTurno_andTheAddressAndPhoneOnlyIfTheSalonShowsThem() {
    BusinessProfile profile = new BusinessProfile();
    profile.setTenant(tenant);
    profile.setBusinessName("Salón X");
    profile.setAddress("Av. Mcal. López 1234");
    profile.setPhone("0981 123 456");
    profile.setRuc("80000005-6");
    businessProfiles.save(profile);
    config.setCancelPolicyText("Cancelá con 2 horas.");
    settings.save(config);

    var v = manage.view(salon, token());

    assertThat(v.serviceName()).isEqualTo("Corte");
    assertThat(v.professionalName()).isEqualTo("Ana");
    assertThat(v.status()).isEqualTo("CONFIRMED");
    assertThat(v.time()).isEqualTo("10:00");
    assertThat(v.canCancel()).isTrue();
    assertThat(v.canReschedule()).isTrue();
    assertThat(v.cancelPolicyText()).isEqualTo("Cancelá con 2 horas.");
    assertThat(v.address()).isNull();
    assertThat(v.phone()).isNull();
    assertThat(Instant.parse(v.deadline())).isEqualTo(slot.minus(Duration.ofHours(2)));
    assertThat(v.today()).isEqualTo(LocalDate.now(ZONE).toString());
    assertThat(v.horizonDays()).isEqualTo(config.getHorizonDays());

    config.setShowAddress(true);
    config.setShowPhone(true);
    settings.save(config);
    var shown = manage.view(salon, token());
    assertThat(shown.address()).isEqualTo("Av. Mcal. López 1234");
    assertThat(shown.phone()).isEqualTo("0981 123 456");
  }

  // ── Cancel ─────────────────────────────────────────────────────────────────────────────────

  @Test
  void cancelling_inTime_cancelsTheTurno_freesTheTime_killsTheLink_andNotifiesHer() {
    var done = manage.cancel(salon, token(), "Me surgió algo");

    assertThat(done.status()).isEqualTo("CANCELLED");
    Appointment a = reload();
    assertThat(a.getStatus()).isEqualTo(AppointmentStatus.CANCELLED);
    assertThat(a.getCancelReason()).isEqualTo("CLIENT_LINK: Me surgió algo");
    // The time is free again.
    assertThat(publicService.slotAt(salon, corte.getId(), ana.getId(), slot)).isPresent();
    // The link that did it no longer opens anything.
    assertNotFound(() -> manage.view(salon, links.token(a)));
    assertThat(links.verify(tenant.getId(), "x")).isEmpty();
    // She is told (WhatsApp with consent; the notice is recorded either way).
    assertThat(messages.findByTenantIdAndAppointmentIdOrderByIdDesc(tenant.getId(), appt.getId()))
        .anySatisfy(m -> assertThat(m.getTemplate()).isEqualTo("pelu_turno_cancelado_v2"));
  }

  @Test
  void theReasonIsOptionalAndLimitedTo200Characters() {
    assertRejected(
        () -> manage.cancel(salon, token(), "x".repeat(201)),
        HttpStatus.BAD_REQUEST,
        "REASON_TOO_LONG");
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.CONFIRMED);
    manage.cancel(salon, token(), "  ");
    assertThat(reload().getCancelReason()).isEqualTo("CLIENT_LINK");
  }

  @Test
  void theDeadlineIsExactlyTheSalonsHours_atTheEdgeAndJustPast() {
    long hoursLeft = Duration.between(Instant.now(), slot).toHours();
    // Deadline = whole hours left: the turno is still more than that away -> allowed.
    config.setCancelDeadlineHours((int) hoursLeft);
    settings.save(config);
    assertThat(manage.view(salon, token()).canCancel()).isTrue();

    // One more hour than there is left -> no longer allowed, for cancelling and for moving.
    config.setCancelDeadlineHours((int) hoursLeft + 1);
    settings.save(config);
    assertThat(manage.view(salon, token()).canCancel()).isFalse();
    assertThat(manage.view(salon, token()).canReschedule()).isFalse();
    assertRejected(
        () -> manage.cancel(salon, token(), null), HttpStatus.CONFLICT, "MANAGE_DEADLINE_PASSED");
    assertRejected(
        () -> manage.reschedule(salon, token(), slot.plus(Duration.ofHours(1))),
        HttpStatus.CONFLICT,
        "MANAGE_DEADLINE_PASSED");
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.CONFIRMED);
  }

  @Test
  void aTurnoThatIsOverOrStartedCannotBeManaged() {
    String t = token();
    appointmentService.updateStatus(
        tenant.getId(), appt.getId(), new AppointmentStatusUpdateRequest("COMPLETED", null));
    assertNotFound(() -> manage.view(salon, t));

    Appointment past = booking(Instant.now().minus(Duration.ofHours(1)));
    assertNotFound(() -> manage.view(salon, links.token(past)));
    Appointment cancelled = booking(slot.plus(Duration.ofDays(1)));
    appointmentService.updateStatus(
        tenant.getId(), cancelled.getId(), new AppointmentStatusUpdateRequest("CANCELLED", null));
    assertNotFound(() -> manage.view(salon, links.token(cancelled)));
  }

  @Test
  void theStaffChangingTheStatusKillsTheLinksAlreadySent() {
    String before = token();
    int version = reload().getManageTokenVersion();
    appointmentService.updateStatus(
        tenant.getId(), appt.getId(), new AppointmentStatusUpdateRequest("NO_SHOW", null));
    assertThat(reload().getManageTokenVersion()).isEqualTo(version + 1);
    assertThat(links.verify(tenant.getId(), before)).isEmpty();
  }

  // ── Move ───────────────────────────────────────────────────────────────────────────────────

  @Test
  void movingKeepsTheServiceAndProfessional_restartsTheReminder_andGivesANewLink() {
    appt.setReminderSentAt(Instant.now());
    appointments.saveAndFlush(appt);
    String oldToken = token();
    Instant newSlot = slot.plus(Duration.ofHours(3));

    var done = manage.reschedule(salon, oldToken, newSlot);

    Appointment a = reload();
    assertThat(a.getStartAt()).isEqualTo(newSlot);
    assertThat(a.getEndAt()).isEqualTo(newSlot.plus(Duration.ofMinutes(30)));
    assertThat(a.getProfessional().getId()).isEqualTo(ana.getId());
    assertThat(a.getSalonService().getId()).isEqualTo(corte.getId());
    assertThat(a.getReminderSentAt()).isNull();
    assertThat(a.getStatus()).isEqualTo(AppointmentStatus.CONFIRMED);
    assertThat(done.time()).isEqualTo("13:00");
    // The old link is dead and the answer carries the new one.
    assertNotFound(() -> manage.view(salon, oldToken));
    assertThat(done.manageUrl()).endsWith("/turno/" + links.token(a));
    assertThat(manage.view(salon, links.token(a)).time()).isEqualTo("13:00");
    // The old time is free; the new notice carries the NEW link.
    assertThat(publicService.slotAt(salon, corte.getId(), ana.getId(), slot)).isPresent();
    assertThat(messages.findByTenantIdAndAppointmentIdOrderByIdDesc(tenant.getId(), appt.getId()))
        .anySatisfy(
            m -> {
              assertThat(m.getTemplate()).isEqualTo("pelu_turno_confirmado");
              assertThat(m.getPayload()).contains("/turno/" + links.token(a));
            });
  }

  @Test
  void theTurnoDoesNotBlockItselfWhenItMovesALittle() {
    config.setStepMinutes(15);
    settings.save(config);
    // Fifteen minutes later overlaps its own current time: that must be allowed.
    var done = manage.reschedule(salon, token(), slot.plus(Duration.ofMinutes(15)));
    assertThat(done.time()).isEqualTo("10:15");
  }

  @Test
  void movingToATakenTimeAnswers409WithTheClosestFreeOnes_andToTheSameTimeIsRefused() {
    Instant taken = slot.plus(Duration.ofHours(2));
    booking(taken); // somebody else
    try {
      manage.reschedule(salon, token(), taken);
      org.junit.jupiter.api.Assertions.fail("expected SLOT_NO_LONGER_AVAILABLE");
    } catch (SlotNoLongerAvailableException e) {
      assertThat(e.getStatusCode().value()).isEqualTo(409);
      assertThat(e.alternatives()).hasSize(3);
      assertThat(e.alternatives()).noneMatch(s -> s.startAt().equals(taken.toString()));
    }
    assertRejected(
        () -> manage.reschedule(salon, token(), slot), HttpStatus.BAD_REQUEST, "SAME_START");
    assertThat(reload().getStartAt()).isEqualTo(slot);
  }

  @Test
  void anOnlineTurnoGoesBackToPendingWhenTheSalonApprovesByHand_aSalonMadeOneKeepsItsState() {
    config.setRequireApproval(true);
    settings.save(config);
    manage.reschedule(salon, token(), slot.plus(Duration.ofHours(3)));
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.PENDING);

    Appointment staffMade = booking(slot.plus(Duration.ofDays(1)));
    staffMade.setSource(AppointmentSource.STAFF);
    appointments.saveAndFlush(staffMade);
    manage.reschedule(
        salon, links.token(staffMade), slot.plus(Duration.ofDays(1)).plus(Duration.ofHours(3)));
    assertThat(appointments.findById(staffMade.getId()).orElseThrow().getStatus())
        .isEqualTo(AppointmentStatus.CONFIRMED);
  }

  @Test
  void theTimesOfferedForMovingAreRealAndIgnoreTheTurnoItself() {
    LocalDate day = slot.atZone(ZONE).toLocalDate();
    var times = manage.day(salon, token(), day);
    assertThat(times.slots()).extracting("time").contains("10:00"); // its own time is free for it
    var days = manage.days(salon, token(), day, day.plusDays(2));
    assertThat(days.days()).hasSize(3);
  }

  @Test
  void aServiceNoLongerOfferedOnlineCannotBeMoved_butCanStillBeSeenAndCancelled() {
    corte.setBookableOnline(false);
    services.save(corte);
    var v = manage.view(salon, token());
    assertThat(v.canCancel()).isTrue();
    assertThat(v.canReschedule()).isFalse();
    assertRejected(
        () -> manage.reschedule(salon, token(), slot.plus(Duration.ofHours(3))),
        HttpStatus.CONFLICT,
        "RESCHEDULE_NOT_AVAILABLE");
    manage.cancel(salon, token(), null);
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.CANCELLED);
  }

  // ── HU-104: confirm from the link ──────────────────────────────────────────────────────────

  /** A turno the salon booked in its own agenda: PENDING, never «awaiting approval». */
  private Appointment staffPending(Instant startAt) {
    Appointment a = booking(startAt);
    a.setSource(AppointmentSource.STAFF);
    a.setStatus(AppointmentStatus.PENDING);
    return appointments.saveAndFlush(a);
  }

  @Test
  void aPendingTurnoOfTheSalonOffersConfirm_andConfirmingMakesItConfirmedAndAuditsIt() {
    Appointment staff = staffPending(slot.plus(Duration.ofDays(1)));
    String t = links.token(staff);
    var before = manage.view(salon, t);
    assertThat(before.canConfirm()).isTrue();
    assertThat(before.confirmedByClient()).isFalse();

    var after = manage.confirm(salon, t);

    Appointment saved = appointments.findById(staff.getId()).orElseThrow();
    assertThat(saved.getStatus()).isEqualTo(AppointmentStatus.CONFIRMED);
    assertThat(saved.getClientConfirmedAt()).isNotNull();
    assertThat(after.status()).isEqualTo("CONFIRMED");
    assertThat(after.canConfirm()).isFalse();
    assertThat(after.confirmedByClient()).isTrue();
    assertThat(
            auditLogs.findFirstByTenantIdAndResourceAndOperationOrderByCreatedAtDescIdDesc(
                tenant.getId(), "appointments", "client-confirm"))
        .hasValueSatisfying(
            r -> assertThat(r.getEntityId()).isEqualTo(String.valueOf(staff.getId())));
  }

  @Test
  void confirmingTwiceChangesNothing_andTheLinkStillWorksToMoveOrCancel() {
    Appointment staff = staffPending(slot.plus(Duration.ofDays(1)));
    String t = links.token(staff);
    manage.confirm(salon, t);
    Instant first = appointments.findById(staff.getId()).orElseThrow().getClientConfirmedAt();

    var again = manage.confirm(salon, t);

    assertThat(appointments.findById(staff.getId()).orElseThrow().getClientConfirmedAt())
        .isEqualTo(first);
    assertThat(again.confirmedByClient()).isTrue();
    // The link is not used up: she can still see, move or cancel the turno.
    assertThat(manage.view(salon, t).canCancel()).isTrue();
    manage.cancel(salon, t, null);
    assertThat(appointments.findById(staff.getId()).orElseThrow().getStatus())
        .isEqualTo(AppointmentStatus.CANCELLED);
  }

  @Test
  void anAlreadyConfirmedTurnoDoesNotOfferConfirm_butConfirmingRecordsHerAnswer() {
    assertThat(manage.view(salon, token()).canConfirm()).isFalse();
    var v = manage.confirm(salon, token());
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.CONFIRMED);
    assertThat(reload().getClientConfirmedAt()).isNotNull();
    assertThat(v.confirmedByClient()).isTrue();
  }

  @Test
  void anOnlineRequestStillAwaitingTheSalonCannotBeConfirmedByHer() {
    appt.setStatus(AppointmentStatus.PENDING);
    appointments.saveAndFlush(appt);
    assertThat(manage.view(salon, token()).canConfirm()).isFalse();
    assertRejected(
        () -> manage.confirm(salon, token()), HttpStatus.CONFLICT, "CONFIRM_NOT_AVAILABLE");
    assertThat(reload().getStatus()).isEqualTo(AppointmentStatus.PENDING);
    assertThat(reload().getClientConfirmedAt()).isNull();
  }

  @Test
  void confirmingWithABadOrForeignOrFinishedLinkIsTheSameNotFound() {
    Appointment staff = staffPending(slot.plus(Duration.ofDays(1)));
    String t = links.token(staff);
    assertNotFound(() -> manage.confirm(salon, "garbage"));
    assertNotFound(() -> manage.confirm(otherSalon, t));
    appointmentService.updateStatus(
        tenant.getId(), staff.getId(), new AppointmentStatusUpdateRequest("CANCELLED", null));
    assertNotFound(() -> manage.confirm(salon, t));
  }
}
