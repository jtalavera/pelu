package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceCategory;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceCategoryRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.web.dto.CalendarBlockResponse;
import com.cursorpoc.backend.web.dto.TimeOffRequest;
import com.cursorpoc.backend.web.dto.TimeOffResponse;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-01 against the real context: validations, overlap rule, the turnos a block would fall on,
 * what the calendar shades for the administrator and for a professional, and the isolation between
 * salons.
 */
@SpringBootTest
@ActiveProfiles("test")
class TimeOffServiceIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();
  private static final ZoneId ZONE = ZoneId.of("America/Asuncion");

  @Autowired TimeOffService service;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired ProfessionalRepository professionals;
  @Autowired ServiceCategoryRepository categories;
  @Autowired SalonServiceRepository services;
  @Autowired ClientRepository clients;
  @Autowired AppointmentRepository appointments;

  private Tenant tenant;
  private Tenant other;
  private Professional ana;
  private Professional beto;
  private LocalDate day;

  @BeforeEach
  void setUp() {
    Tier tier = new Tier();
    tier.setName("t-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = tenant(tier, "Salón Uno");
    other = tenant(tier, "Salón Dos");
    ana = professional(tenant, "Ana");
    beto = professional(tenant, "Beto");
    // A different day for every test, far ahead, so tests never collide on the shared database.
    day = LocalDate.of(2090, 1, 1).plusDays(SEQ.incrementAndGet() * 3);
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

  private static TimeOffRequest allDay(Long professionalId, LocalDate from, LocalDate to) {
    return new TimeOffRequest(
        professionalId, true, from.toString(), to.toString(), null, null, "VACATION", "Playa");
  }

  private TimeOffRequest hours(Long professionalId, String from, String to) {
    return new TimeOffRequest(
        professionalId,
        false,
        null,
        null,
        day.atTime(java.time.LocalTime.parse(from)).atZone(ZONE).toInstant().toString(),
        day.atTime(java.time.LocalTime.parse(to)).atZone(ZONE).toInstant().toString(),
        "TRAINING",
        null);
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

  private Appointment appointment(Professional p, String from, String to, AppointmentStatus st) {
    ServiceCategory cat = new ServiceCategory();
    cat.setTenant(tenant);
    cat.setName("Cat " + System.nanoTime());
    cat.setActive(true);
    cat = categories.save(cat);
    SalonService svc = new SalonService();
    svc.setTenant(tenant);
    svc.setCategory(cat);
    svc.setName("Corte");
    svc.setPriceMinor(new BigDecimal("50000"));
    svc.setDurationMinutes(30);
    svc.setActive(true);
    svc = services.save(svc);
    Client c = new Client();
    c.setTenant(tenant);
    c.setFullName("María Gómez");
    c.setActive(true);
    c.setVisitCount(0);
    c = clients.save(c);
    Appointment a = new Appointment();
    a.setTenant(tenant);
    a.setClient(c);
    a.setProfessional(p);
    a.setSalonService(svc);
    a.setStartAt(day.atTime(java.time.LocalTime.parse(from)).atZone(ZONE).toInstant());
    a.setEndAt(day.atTime(java.time.LocalTime.parse(to)).atZone(ZONE).toInstant());
    a.setStatus(st);
    return appointments.save(a);
  }

  // ── Creating, editing, deleting ────────────────────────────────────────────────────────────

  @Test
  void anAllDayAbsenceCoversWholeLocalDays_bothEndsIncluded() {
    TimeOffResponse r =
        service.createTimeOff(tenant.getId(), allDay(ana.getId(), day, day.plusDays(2)));

    assertThat(r.allDay()).isTrue();
    assertThat(Instant.parse(r.startAt())).isEqualTo(day.atStartOfDay(ZONE).toInstant());
    assertThat(Instant.parse(r.endAt())).isEqualTo(day.plusDays(3).atStartOfDay(ZONE).toInstant());
    assertThat(r.professionalName()).isEqualTo("Ana");
    assertThat(r.reason()).isEqualTo("VACATION");
    assertThat(r.note()).isEqualTo("Playa");
  }

  @Test
  void aSingleDayWithoutAnEndDateIsOneDay() {
    TimeOffResponse r =
        service.createClosure(
            tenant.getId(),
            new TimeOffRequest(null, true, day.toString(), null, null, null, "OTHER", null));
    assertThat(Instant.parse(r.endAt())).isEqualTo(day.plusDays(1).atStartOfDay(ZONE).toInstant());
  }

  @Test
  void validationsUseTheDocumentedCodes() {
    long t = tenant.getId();
    assertRejected(
        () -> service.createTimeOff(t, hours(ana.getId(), "12:00", "10:00")),
        400,
        "TIME_OFF_END_BEFORE_START");
    assertRejected(
        () -> service.createTimeOff(t, hours(ana.getId(), "10:00", "10:00")),
        400,
        "TIME_OFF_END_BEFORE_START");
    assertRejected(
        () -> service.createTimeOff(t, allDay(ana.getId(), day, day.plusDays(400))),
        400,
        "TIME_OFF_RANGE_TOO_LONG");
    assertRejected(
        () ->
            service.createTimeOff(
                t,
                new TimeOffRequest(ana.getId(), true, "no-date", null, null, null, "OTHER", null)),
        400,
        "INVALID_DATE_FORMAT");
    assertRejected(
        () ->
            service.createTimeOff(
                t,
                new TimeOffRequest(
                    ana.getId(), true, day.toString(), null, null, null, "NOPE", null)),
        400,
        "TIME_OFF_REASON_INVALID");
    assertRejected(
        () ->
            service.createTimeOff(
                t,
                new TimeOffRequest(
                    ana.getId(), true, day.toString(), null, null, null, "OTHER", "x".repeat(301))),
        400,
        "TIME_OFF_NOTE_TOO_LONG");
    assertRejected(
        () -> service.createTimeOff(t, allDay(null, day, day)), 400, "PROFESSIONAL_REQUIRED");
  }

  @Test
  void aYearIsTheLongestAllowed() {
    assertThat(service.createTimeOff(tenant.getId(), allDay(ana.getId(), day, day.plusDays(364))))
        .isNotNull();
  }

  @Test
  void overlappingBlocksOfTheSameProfessionalAreRejected_butTouchingOnesAreFine() {
    long t = tenant.getId();
    service.createTimeOff(t, hours(ana.getId(), "09:00", "12:00"));

    assertRejected(
        () -> service.createTimeOff(t, hours(ana.getId(), "11:00", "14:00")),
        409,
        "TIME_OFF_OVERLAP");
    // Another professional, and a block that starts exactly where the other ends, are fine.
    assertThat(service.createTimeOff(t, hours(beto.getId(), "11:00", "14:00"))).isNotNull();
    assertThat(service.createTimeOff(t, hours(ana.getId(), "12:00", "14:00"))).isNotNull();
  }

  @Test
  void overlappingClosuresAreRejected() {
    long t = tenant.getId();
    service.createClosure(t, allDay(null, day, day));
    assertRejected(
        () -> service.createClosure(t, hours(null, "10:00", "11:00")), 409, "TIME_OFF_OVERLAP");
  }

  @Test
  void editingKeepsTheRulesAndIgnoresItself() {
    long t = tenant.getId();
    TimeOffResponse a = service.createTimeOff(t, hours(ana.getId(), "09:00", "12:00"));
    TimeOffResponse b = service.createTimeOff(t, hours(ana.getId(), "13:00", "15:00"));

    // Moving a block over its own old time is fine; over another block is not.
    assertThat(service.updateTimeOff(t, a.id(), hours(ana.getId(), "09:30", "12:30")).startAt())
        .isNotEqualTo(a.startAt());
    assertRejected(
        () -> service.updateTimeOff(t, b.id(), hours(ana.getId(), "12:00", "14:00")),
        409,
        "TIME_OFF_OVERLAP");
  }

  @Test
  void deletingRemovesTheBlock_andAnUnknownOneIsA404() {
    long t = tenant.getId();
    TimeOffResponse a = service.createTimeOff(t, allDay(ana.getId(), day, day));
    service.deleteTimeOff(t, a.id());
    assertThat(
            service.listTimeOff(
                t,
                day.minusDays(1).atStartOfDay(ZONE).toInstant().toString(),
                day.plusDays(2).atStartOfDay(ZONE).toInstant().toString(),
                null))
        .isEmpty();
    assertRejected(() -> service.deleteTimeOff(t, a.id()), 404, "TIME_OFF_NOT_FOUND");
  }

  // ── Turnos in the way ──────────────────────────────────────────────────────────────────────

  @Test
  void conflictsListTheTurnosStillToBeAttended_andNeverTouchThem() {
    Appointment inside = appointment(ana, "10:00", "10:30", AppointmentStatus.CONFIRMED);
    appointment(ana, "11:00", "11:30", AppointmentStatus.CANCELLED);
    appointment(ana, "11:30", "12:00", AppointmentStatus.COMPLETED);
    appointment(ana, "15:00", "15:30", AppointmentStatus.PENDING); // outside the block
    appointment(beto, "10:00", "10:30", AppointmentStatus.PENDING); // another professional

    var conflicts = service.conflicts(tenant.getId(), hours(ana.getId(), "09:00", "13:00"));

    assertThat(conflicts).hasSize(1);
    assertThat(conflicts.get(0).appointmentId()).isEqualTo(inside.getId());
    assertThat(conflicts.get(0).clientName()).isEqualTo("María Gómez");
    assertThat(conflicts.get(0).professionalName()).isEqualTo("Ana");
    assertThat(appointments.findById(inside.getId()).orElseThrow().getStatus())
        .isEqualTo(AppointmentStatus.CONFIRMED); // nothing is cancelled automatically
  }

  @Test
  void aClosureConflictsWithEveryProfessionalsTurnos() {
    appointment(ana, "10:00", "10:30", AppointmentStatus.PENDING);
    appointment(beto, "10:00", "10:30", AppointmentStatus.CONFIRMED);

    assertThat(service.conflicts(tenant.getId(), allDay(null, day, day))).hasSize(2);
  }

  // ── What the calendar shades ───────────────────────────────────────────────────────────────

  private List<CalendarBlockResponse> blocks(boolean admin, Long own) {
    return service.calendarBlocks(
        tenant.getId(),
        day.minusDays(1).atStartOfDay(ZONE).toInstant().toString(),
        day.plusDays(2).atStartOfDay(ZONE).toInstant().toString(),
        admin,
        own);
  }

  @Test
  void theAdministratorSeesEveryBlockWithItsReason() {
    service.createTimeOff(tenant.getId(), hours(ana.getId(), "09:00", "10:00"));
    service.createTimeOff(tenant.getId(), hours(beto.getId(), "09:00", "10:00"));
    service.createClosure(tenant.getId(), allDay(null, day, day));

    List<CalendarBlockResponse> all = blocks(true, null);

    assertThat(all).hasSize(3);
    assertThat(all).allSatisfy(b -> assertThat(b.reason()).isNotNull());
  }

  @Test
  void aProfessionalSeesOnlyHerOwnAbsencesAndTheClosures_withoutReasons() {
    service.createTimeOff(tenant.getId(), hours(ana.getId(), "09:00", "10:00"));
    service.createTimeOff(tenant.getId(), hours(beto.getId(), "09:00", "10:00"));
    service.createClosure(tenant.getId(), allDay(null, day, day));

    List<CalendarBlockResponse> mine = blocks(false, ana.getId());

    assertThat(mine).hasSize(2);
    assertThat(mine)
        .extracting(CalendarBlockResponse::kind)
        .containsExactlyInAnyOrder("TIME_OFF", "CLOSURE");
    assertThat(mine)
        .extracting(CalendarBlockResponse::professionalId)
        .containsOnly(ana.getId(), null);
    assertThat(mine).allSatisfy(b -> assertThat(b.reason()).isNull());
  }

  @Test
  void aUserWithoutAProfessionalSeesOnlyTheClosures() {
    service.createTimeOff(tenant.getId(), hours(ana.getId(), "09:00", "10:00"));
    service.createClosure(tenant.getId(), allDay(null, day, day));
    assertThat(blocks(false, null))
        .extracting(CalendarBlockResponse::kind)
        .containsExactly("CLOSURE");
  }

  // ── Isolation ──────────────────────────────────────────────────────────────────────────────

  @Test
  void aSalonNeverSeesOrTouchesAnotherSalonsBlocks() {
    TimeOffResponse mine = service.createTimeOff(tenant.getId(), allDay(ana.getId(), day, day));
    service.createClosure(tenant.getId(), allDay(null, day, day));
    long o = other.getId();

    assertThat(
            service.listTimeOff(
                o,
                day.minusDays(1).atStartOfDay(ZONE).toInstant().toString(),
                day.plusDays(2).atStartOfDay(ZONE).toInstant().toString(),
                null))
        .isEmpty();
    assertThat(
            service.listClosures(
                o,
                day.minusDays(1).atStartOfDay(ZONE).toInstant().toString(),
                day.plusDays(2).atStartOfDay(ZONE).toInstant().toString()))
        .isEmpty();
    assertRejected(() -> service.deleteTimeOff(o, mine.id()), 404, "TIME_OFF_NOT_FOUND");
    assertRejected(
        () -> service.updateTimeOff(o, mine.id(), allDay(ana.getId(), day, day)),
        404,
        "TIME_OFF_NOT_FOUND");
    // A professional of another salon cannot be given an absence.
    assertRejected(
        () -> service.createTimeOff(o, allDay(ana.getId(), day, day)),
        404,
        "PROFESSIONAL_NOT_FOUND");
  }
}
