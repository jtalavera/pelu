package com.cursorpoc.backend.service;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.ProfessionalTimeOff;
import com.cursorpoc.backend.domain.SalonClosure;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.domain.enums.TimeOffReason;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.ProfessionalTimeOffRepository;
import com.cursorpoc.backend.repository.SalonClosureRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.web.dto.CalendarBlockResponse;
import com.cursorpoc.backend.web.dto.TimeOffConflictResponse;
import com.cursorpoc.backend.web.dto.TimeOffRequest;
import com.cursorpoc.backend.web.dto.TimeOffResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-01: absences of professionals and closures of the salon. The same rules for both: the end is
 * after the start, at most a year long, a known reason, and never overlapping another block of the
 * same professional (or of the salon, for closures) — an overlap is rejected, never merged
 * silently. Nothing here touches a turno: the ones that fall inside a block are listed and the
 * administrator decides (RSV-01 criterio 6).
 */
@Service
public class TimeOffService {

  static final Duration MAX_RANGE = Duration.ofDays(366);
  static final int MAX_NOTE_LENGTH = 300;

  /** Turnos still to be attended: the ones a block can get in the way of. */
  private static final List<AppointmentStatus> OPEN_STATUSES =
      List.of(
          AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED, AppointmentStatus.IN_PROGRESS);

  private record Window(Instant start, Instant end) {}

  private final ProfessionalTimeOffRepository timeOffRepository;
  private final SalonClosureRepository closureRepository;
  private final ProfessionalRepository professionalRepository;
  private final AppointmentRepository appointmentRepository;
  private final TenantRepository tenantRepository;
  private final FemmeTimeProperties timeProperties;

  public TimeOffService(
      ProfessionalTimeOffRepository timeOffRepository,
      SalonClosureRepository closureRepository,
      ProfessionalRepository professionalRepository,
      AppointmentRepository appointmentRepository,
      TenantRepository tenantRepository,
      FemmeTimeProperties timeProperties) {
    this.timeOffRepository = timeOffRepository;
    this.closureRepository = closureRepository;
    this.professionalRepository = professionalRepository;
    this.appointmentRepository = appointmentRepository;
    this.tenantRepository = tenantRepository;
    this.timeProperties = timeProperties;
  }

  // ── Absences of a professional ─────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public List<TimeOffResponse> listTimeOff(
      long tenantId, String from, String to, Long professionalId) {
    Instant[] range = range(from, to);
    return timeOffRepository.findOverlapping(tenantId, range[0], range[1], professionalId).stream()
        .map(TimeOffService::toResponse)
        .toList();
  }

  @Transactional
  public TimeOffResponse createTimeOff(long tenantId, TimeOffRequest request) {
    Professional professional = loadProfessional(tenantId, request.professionalId());
    Window w = window(request);
    TimeOffReason reason = reason(request.reason());
    String note = note(request.note());
    if (timeOffRepository.countOverlapping(tenantId, professional.getId(), w.start, w.end, null)
        > 0) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "TIME_OFF_OVERLAP");
    }
    ProfessionalTimeOff t = new ProfessionalTimeOff();
    t.setTenant(tenantRepository.getReferenceById(tenantId));
    t.setProfessional(professional);
    apply(t, w, request.allDay(), reason, note);
    return toResponse(timeOffRepository.save(t));
  }

  @Transactional
  public TimeOffResponse updateTimeOff(long tenantId, long id, TimeOffRequest request) {
    ProfessionalTimeOff t =
        timeOffRepository
            .findByIdAndTenantId(id, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "TIME_OFF_NOT_FOUND"));
    Professional professional = loadProfessional(tenantId, request.professionalId());
    Window w = window(request);
    TimeOffReason reason = reason(request.reason());
    String note = note(request.note());
    if (timeOffRepository.countOverlapping(tenantId, professional.getId(), w.start, w.end, id)
        > 0) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "TIME_OFF_OVERLAP");
    }
    t.setProfessional(professional);
    apply(t, w, request.allDay(), reason, note);
    return toResponse(t);
  }

  @Transactional
  public void deleteTimeOff(long tenantId, long id) {
    ProfessionalTimeOff t =
        timeOffRepository
            .findByIdAndTenantId(id, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "TIME_OFF_NOT_FOUND"));
    timeOffRepository.delete(t);
  }

  // ── Closures of the salon ──────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public List<TimeOffResponse> listClosures(long tenantId, String from, String to) {
    Instant[] range = range(from, to);
    return closureRepository.findOverlapping(tenantId, range[0], range[1]).stream()
        .map(TimeOffService::toResponse)
        .toList();
  }

  @Transactional
  public TimeOffResponse createClosure(long tenantId, TimeOffRequest request) {
    Window w = window(request);
    TimeOffReason reason = reason(request.reason());
    String note = note(request.note());
    if (closureRepository.countOverlapping(tenantId, w.start, w.end, null) > 0) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "TIME_OFF_OVERLAP");
    }
    SalonClosure c = new SalonClosure();
    c.setTenant(tenantRepository.getReferenceById(tenantId));
    apply(c, w, request.allDay(), reason, note);
    return toResponse(closureRepository.save(c));
  }

  @Transactional
  public TimeOffResponse updateClosure(long tenantId, long id, TimeOffRequest request) {
    SalonClosure c =
        closureRepository
            .findByIdAndTenantId(id, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "TIME_OFF_NOT_FOUND"));
    Window w = window(request);
    TimeOffReason reason = reason(request.reason());
    String note = note(request.note());
    if (closureRepository.countOverlapping(tenantId, w.start, w.end, id) > 0) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "TIME_OFF_OVERLAP");
    }
    apply(c, w, request.allDay(), reason, note);
    return toResponse(c);
  }

  @Transactional
  public void deleteClosure(long tenantId, long id) {
    SalonClosure c =
        closureRepository
            .findByIdAndTenantId(id, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "TIME_OFF_NOT_FOUND"));
    closureRepository.delete(c);
  }

  // ── Turnos in the way, and what the calendar shades ────────────────────────────────────────

  /**
   * The turnos still to be attended that the given period would fall on (one professional, or the
   * whole salon when {@code professionalId} is null). The period is read like a request's: either
   * local days or instants.
   */
  @Transactional(readOnly = true)
  public List<TimeOffConflictResponse> conflicts(long tenantId, TimeOffRequest request) {
    if (request.professionalId() != null) {
      loadProfessional(tenantId, request.professionalId());
    }
    Window w = window(request);
    List<TimeOffConflictResponse> out = new ArrayList<>();
    for (Appointment a :
        appointmentRepository.findOpenOverlapping(
            tenantId, w.start, w.end, request.professionalId(), OPEN_STATUSES)) {
      out.add(
          new TimeOffConflictResponse(
              a.getId(),
              a.getStartAt().toString(),
              a.getEndAt().toString(),
              a.getStatus().name(),
              a.getClient() == null ? null : a.getClient().getFullName(),
              a.getSalonService().getName(),
              a.getProfessional().getId(),
              a.getProfessional().getDisplayName()));
    }
    return out;
  }

  /**
   * The blocks of {@code [from, to)} for the calendar. The administrator gets every block with its
   * reason; a professional gets her own absences and the closures, with no reason and no note —
   * just that the time is not available.
   */
  @Transactional(readOnly = true)
  public List<CalendarBlockResponse> calendarBlocks(
      long tenantId, String from, String to, boolean admin, Long ownProfessionalId) {
    Instant[] range = range(from, to);
    List<CalendarBlockResponse> out = new ArrayList<>();
    for (ProfessionalTimeOff t :
        timeOffRepository.findOverlapping(
            tenantId, range[0], range[1], admin ? null : ownProfessionalId)) {
      if (!admin && ownProfessionalId == null) {
        break;
      }
      out.add(
          new CalendarBlockResponse(
              "TIME_OFF",
              t.getId(),
              t.getProfessional().getId(),
              t.getStartAt().toString(),
              t.getEndAt().toString(),
              t.isAllDay(),
              admin ? t.getReason().name() : null));
    }
    for (SalonClosure c : closureRepository.findOverlapping(tenantId, range[0], range[1])) {
      out.add(
          new CalendarBlockResponse(
              "CLOSURE",
              c.getId(),
              null,
              c.getStartAt().toString(),
              c.getEndAt().toString(),
              c.isAllDay(),
              admin ? c.getReason().name() : null));
    }
    return out;
  }

  // ── Helpers ────────────────────────────────────────────────────────────────────────────────

  private Professional loadProfessional(long tenantId, Long professionalId) {
    if (professionalId == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "PROFESSIONAL_REQUIRED");
    }
    return professionalRepository
        .findByIdAndTenant_Id(professionalId, tenantId)
        .orElseThrow(
            () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "PROFESSIONAL_NOT_FOUND"));
  }

  private Window window(TimeOffRequest r) {
    Instant start;
    Instant end;
    ZoneId zone = timeProperties.zoneId();
    if (r.allDay()) {
      LocalDate first = parseDate(r.startDate());
      LocalDate last = parseDate(r.endDate() == null ? r.startDate() : r.endDate());
      start = first.atStartOfDay(zone).toInstant();
      end = last.plusDays(1).atStartOfDay(zone).toInstant();
    } else {
      start = parseInstant(r.startAt());
      end = parseInstant(r.endAt());
    }
    if (!end.isAfter(start)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TIME_OFF_END_BEFORE_START");
    }
    if (Duration.between(start, end).compareTo(MAX_RANGE) > 0) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TIME_OFF_RANGE_TOO_LONG");
    }
    return new Window(start, end);
  }

  private static TimeOffReason reason(String raw) {
    try {
      return TimeOffReason.valueOf(raw == null ? "" : raw.trim().toUpperCase());
    } catch (IllegalArgumentException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TIME_OFF_REASON_INVALID");
    }
  }

  private static String note(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String n = raw.trim();
    if (n.length() > MAX_NOTE_LENGTH) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TIME_OFF_NOTE_TOO_LONG");
    }
    return n;
  }

  private static LocalDate parseDate(String raw) {
    try {
      return LocalDate.parse(raw);
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_DATE_FORMAT");
    }
  }

  private static Instant parseInstant(String raw) {
    try {
      return Instant.parse(raw);
    } catch (Exception e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_DATE_FORMAT");
    }
  }

  /** The period listed by default: from now on, a year ahead. */
  private static Instant[] range(String from, String to) {
    Instant start = from == null || from.isBlank() ? Instant.now() : parseInstant(from);
    Instant end = to == null || to.isBlank() ? start.plus(Duration.ofDays(400)) : parseInstant(to);
    return new Instant[] {start, end};
  }

  private static void apply(
      ProfessionalTimeOff t, Window w, boolean allDay, TimeOffReason reason, String note) {
    t.setStartAt(w.start);
    t.setEndAt(w.end);
    t.setAllDay(allDay);
    t.setReason(reason);
    t.setNote(note);
  }

  private static void apply(
      SalonClosure c, Window w, boolean allDay, TimeOffReason reason, String note) {
    c.setStartAt(w.start);
    c.setEndAt(w.end);
    c.setAllDay(allDay);
    c.setReason(reason);
    c.setNote(note);
  }

  private static TimeOffResponse toResponse(ProfessionalTimeOff t) {
    return new TimeOffResponse(
        t.getId(),
        t.getProfessional().getId(),
        t.getProfessional().getDisplayName(),
        t.isAllDay(),
        t.getStartAt().toString(),
        t.getEndAt().toString(),
        t.getReason().name(),
        t.getNote());
  }

  private static TimeOffResponse toResponse(SalonClosure c) {
    return new TimeOffResponse(
        c.getId(),
        null,
        null,
        c.isAllDay(),
        c.getStartAt().toString(),
        c.getEndAt().toString(),
        c.getReason().name(),
        c.getNote());
  }
}
