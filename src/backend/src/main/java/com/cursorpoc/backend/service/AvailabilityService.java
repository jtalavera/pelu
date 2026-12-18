package com.cursorpoc.backend.service;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.ProfessionalBreak;
import com.cursorpoc.backend.domain.ProfessionalSchedule;
import com.cursorpoc.backend.domain.ProfessionalTimeOff;
import com.cursorpoc.backend.domain.SalonClosure;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.ProfessionalBreakRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.ProfessionalScheduleRepository;
import com.cursorpoc.backend.repository.ProfessionalTimeOffRepository;
import com.cursorpoc.backend.repository.SalonClosureRepository;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.TreeMap;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * Free start times per professional for a day, from what the agenda really holds: the
 * professional's weekly working hours ({@link ProfessionalSchedule}), her non-cancelled
 * appointments (same overlap rule as booking, {@link AppointmentConflictChecker}), her absences and
 * the closures of the salon (RSV-01) and «now» when the day is today. Reusable outside the chat:
 * the assistant gets absences and closures for free. A professional with NO working hours loaded at
 * all is reported as such and offered no slots.
 */
@Service
public class AvailabilityService {

  /** Candidate start times are every 30 minutes inside a working block. */
  static final int STEP_MINUTES = 30;

  public enum DayPart {
    ANY,
    MORNING,
    AFTERNOON;

    public static DayPart parse(String raw) {
      if (raw == null) {
        return ANY;
      }
      return switch (raw.trim().toUpperCase()) {
        case "MORNING", "MANANA", "MAÑANA" -> MORNING;
        case "AFTERNOON", "TARDE" -> AFTERNOON;
        default -> ANY;
      };
    }
  }

  public record Slot(LocalTime time, Instant startAt) {}

  public record ProfessionalSlots(
      long professionalId, String professionalName, boolean hasSchedule, List<Slot> slots) {}

  private final ProfessionalRepository professionalRepository;
  private final ProfessionalScheduleRepository scheduleRepository;
  private final ProfessionalBreakRepository breakRepository;
  private final AppointmentRepository appointmentRepository;
  private final AppointmentConflictChecker conflictChecker;
  private final FemmeTimeProperties timeProperties;
  private final ProfessionalTimeOffRepository timeOffRepository;
  private final SalonClosureRepository closureRepository;

  public AvailabilityService(
      ProfessionalRepository professionalRepository,
      ProfessionalScheduleRepository scheduleRepository,
      ProfessionalBreakRepository breakRepository,
      AppointmentRepository appointmentRepository,
      FemmeTimeProperties timeProperties,
      ProfessionalTimeOffRepository timeOffRepository,
      SalonClosureRepository closureRepository) {
    this.timeOffRepository = timeOffRepository;
    this.closureRepository = closureRepository;
    this.professionalRepository = professionalRepository;
    this.scheduleRepository = scheduleRepository;
    this.breakRepository = breakRepository;
    this.appointmentRepository = appointmentRepository;
    this.conflictChecker = new AppointmentConflictChecker(appointmentRepository);
    this.timeProperties = timeProperties;
  }

  /**
   * Free slots of {@code date} for a service lasting {@code durationMinutes}, for every active
   * professional (or just {@code professionalId}), at most {@code maxPerProfessional} each.
   */
  @Transactional(readOnly = true)
  public List<ProfessionalSlots> forDay(
      long tenantId,
      LocalDate date,
      int durationMinutes,
      Long professionalId,
      DayPart part,
      Instant now,
      int maxPerProfessional) {
    Loaded data =
        load(tenantId, date, date, professionalId == null ? null : Set.of(professionalId), null);
    List<ProfessionalSlots> out = new ArrayList<>();
    for (Professional p : data.professionals()) {
      List<ProfessionalSchedule> all = data.schedules().getOrDefault(p.getId(), List.of());
      if (all.isEmpty()) {
        out.add(new ProfessionalSlots(p.getId(), p.getDisplayName(), false, List.of()));
        continue;
      }
      List<Slot> slots =
          slotsOf(data, p, date, durationMinutes, STEP_MINUTES, part, now, Integer.MAX_VALUE);
      out.add(
          new ProfessionalSlots(
              p.getId(),
              p.getDisplayName(),
              true,
              slots.size() > maxPerProfessional ? slots.subList(0, maxPerProfessional) : slots));
    }
    return out;
  }

  /** One free start time of a day and who would attend it. */
  public record RangeSlot(
      LocalDate date,
      LocalTime time,
      Instant startAt,
      long professionalId,
      String professionalName) {}

  /**
   * RSV-04: every free start time from {@code from} to {@code to} (both included) for a service
   * lasting {@code durationMinutes}, on a grid of {@code stepMinutes}, none before {@code
   * notBefore} (now plus the minimum notice). Appointments, absences and closures of the whole
   * range are read ONCE, not once per day. {@code allowedProfessionalIds} restricts the candidates
   * (the professionals enabled for the service); {@code null} means every active one.
   *
   * <p>When {@code anyProfessional} is true each start time appears once, assigned to the free
   * professional with the fewest appointments that day (ties: the lowest id, decision D6).
   * Otherwise it appears once per free professional.
   */
  @Transactional(readOnly = true)
  public List<RangeSlot> forRange(
      long tenantId,
      LocalDate from,
      LocalDate to,
      int durationMinutes,
      int stepMinutes,
      Set<Long> allowedProfessionalIds,
      boolean anyProfessional,
      Instant notBefore) {
    return forRange(
        tenantId,
        from,
        to,
        durationMinutes,
        stepMinutes,
        allowedProfessionalIds,
        anyProfessional,
        notBefore,
        null);
  }

  /**
   * Same, ignoring one turno ({@code excludeAppointmentId}): moving a turno must not be blocked by
   * its own current time (RSV-06).
   */
  @Transactional(readOnly = true)
  public List<RangeSlot> forRange(
      long tenantId,
      LocalDate from,
      LocalDate to,
      int durationMinutes,
      int stepMinutes,
      Set<Long> allowedProfessionalIds,
      boolean anyProfessional,
      Instant notBefore,
      Long excludeAppointmentId) {
    if (allowedProfessionalIds != null && allowedProfessionalIds.isEmpty()) {
      return List.of();
    }
    Loaded data = load(tenantId, from, to, allowedProfessionalIds, excludeAppointmentId);
    List<RangeSlot> out = new ArrayList<>();
    for (LocalDate day = from; !day.isAfter(to); day = day.plusDays(1)) {
      Map<Instant, List<RangeSlot>> byStart = new TreeMap<>();
      for (Professional p : data.professionals()) {
        for (Slot s :
            slotsOf(
                data,
                p,
                day,
                durationMinutes,
                stepMinutes,
                DayPart.ANY,
                notBefore,
                Integer.MAX_VALUE)) {
          byStart
              .computeIfAbsent(s.startAt(), k -> new ArrayList<>())
              .add(new RangeSlot(day, s.time(), s.startAt(), p.getId(), p.getDisplayName()));
        }
      }
      for (List<RangeSlot> same : byStart.values()) {
        if (!anyProfessional) {
          same.sort(Comparator.comparingLong(RangeSlot::professionalId));
          out.addAll(same);
          continue;
        }
        RangeSlot best = null;
        int bestLoad = Integer.MAX_VALUE;
        for (RangeSlot c : same) {
          int load = data.appointmentsOn(c.professionalId(), day, timeProperties.zoneId());
          if (load < bestLoad || (load == bestLoad && c.professionalId() < best.professionalId())) {
            best = c;
            bestLoad = load;
          }
        }
        out.add(best);
      }
    }
    return out;
  }

  private record Loaded(
      List<Professional> professionals,
      Map<Long, List<ProfessionalSchedule>> schedules,
      Map<Long, ProfessionalBreak> breaks,
      Map<Long, List<Appointment>> busy,
      Map<Long, List<ProfessionalTimeOff>> away,
      List<SalonClosure> closures) {

    int appointmentsOn(long professionalId, LocalDate day, ZoneId zone) {
      return (int)
          busy.getOrDefault(professionalId, List.of()).stream()
              .filter(a -> a.getStartAt().atZone(zone).toLocalDate().equals(day))
              .count();
    }
  }

  /** Reads, once, everything the slot rules need for {@code [from, to]}. */
  private Loaded load(
      long tenantId, LocalDate from, LocalDate to, Set<Long> onlyIds, Long excludeAppointmentId) {
    ZoneId zone = timeProperties.zoneId();
    List<Professional> professionals =
        professionalRepository.findByTenant_IdOrderByFullNameAsc(tenantId).stream()
            .filter(Professional::isActive)
            .filter(p -> onlyIds == null || onlyIds.contains(p.getId()))
            .toList();
    Map<Long, List<ProfessionalSchedule>> schedules = new HashMap<>();
    Map<Long, ProfessionalBreak> breaks = new HashMap<>();
    Map<Long, List<Appointment>> busy = new HashMap<>();
    Map<Long, List<ProfessionalTimeOff>> away = new HashMap<>();
    List<SalonClosure> closures = List.of();
    if (!professionals.isEmpty()) {
      List<Long> ids = professionals.stream().map(Professional::getId).toList();
      for (ProfessionalSchedule s :
          scheduleRepository.findByProfessionalIdInOrderByDayOfWeekAscIdAsc(ids)) {
        schedules.computeIfAbsent(s.getProfessional().getId(), k -> new ArrayList<>()).add(s);
      }
      // HU-79: the daily break of each professional (one per professional).
      for (ProfessionalBreak b : breakRepository.findByProfessionalIdIn(ids)) {
        breaks.put(b.getProfessional().getId(), b);
      }
      Instant rangeStart = from.atStartOfDay(zone).toInstant();
      Instant rangeEnd = to.plusDays(1).atStartOfDay(zone).toInstant();
      Set<Long> wanted = new HashSet<>(ids);
      for (Appointment a :
          appointmentRepository.findInRangeFiltered(tenantId, rangeStart, rangeEnd, null, null)) {
        if (AppointmentConflictChecker.blocks(a.getStatus())
            && wanted.contains(a.getProfessional().getId())
            && (excludeAppointmentId == null || !excludeAppointmentId.equals(a.getId()))) {
          busy.computeIfAbsent(a.getProfessional().getId(), k -> new ArrayList<>()).add(a);
        }
      }
      // RSV-01: absences of each professional and closures of the salon that touch the range.
      for (ProfessionalTimeOff t :
          timeOffRepository.findOverlapping(tenantId, rangeStart, rangeEnd, null)) {
        if (wanted.contains(t.getProfessional().getId())) {
          away.computeIfAbsent(t.getProfessional().getId(), k -> new ArrayList<>()).add(t);
        }
      }
      closures = closureRepository.findOverlapping(tenantId, rangeStart, rangeEnd);
    }
    return new Loaded(professionals, schedules, breaks, busy, away, closures);
  }

  /** Free start times of one professional on one day, from already loaded data. */
  private List<Slot> slotsOf(
      Loaded data,
      Professional p,
      LocalDate date,
      int durationMinutes,
      int stepMinutes,
      DayPart part,
      Instant notBefore,
      int max) {
    ZoneId zone = timeProperties.zoneId();
    List<Slot> slots = new ArrayList<>();
    ProfessionalBreak dailyBreak = data.breaks().get(p.getId());
    for (ProfessionalSchedule block : data.schedules().getOrDefault(p.getId(), List.of())) {
      if (block.getDayOfWeek() != date.getDayOfWeek().getValue()) {
        continue;
      }
      int endMinute = block.getEndTime().toSecondOfDay() / 60;
      for (int m = block.getStartTime().toSecondOfDay() / 60;
          m + durationMinutes <= endMinute;
          m += stepMinutes) {
        LocalTime time = LocalTime.ofSecondOfDay(m * 60L);
        Instant start = date.atTime(time).atZone(zone).toInstant();
        Instant end = start.plus(Duration.ofMinutes(durationMinutes));
        if (start.isBefore(notBefore) || !matches(part, time)) {
          continue;
        }
        // HU-79: no slot may overlap her daily break (one ending exactly when it starts is fine).
        if (overlapsBreak(dailyBreak, date, time, durationMinutes)) {
          continue;
        }
        boolean closed =
            data.closures().stream()
                .anyMatch(
                    c ->
                        AppointmentConflictChecker.intervalsOverlap(
                            start, end, c.getStartAt(), c.getEndAt()));
        boolean off =
            data.away().getOrDefault(p.getId(), List.of()).stream()
                .anyMatch(
                    t ->
                        AppointmentConflictChecker.intervalsOverlap(
                            start, end, t.getStartAt(), t.getEndAt()));
        boolean taken =
            data.busy().getOrDefault(p.getId(), List.of()).stream()
                .anyMatch(
                    a ->
                        AppointmentConflictChecker.intervalsOverlap(
                            start, end, a.getStartAt(), a.getEndAt()));
        if (!closed && !off && !taken) {
          slots.add(new Slot(time, start));
        }
      }
    }
    slots.sort((a, b) -> a.startAt().compareTo(b.startAt()));
    return slots.size() > max ? slots.subList(0, max) : slots;
  }

  /** Whether [time, time + duration) overlaps her daily break of {@code date}, if it applies. */
  private static boolean overlapsBreak(
      ProfessionalBreak dailyBreak, LocalDate date, LocalTime time, int durationMinutes) {
    if (dailyBreak == null || !dailyBreak.appliesOn(date.getDayOfWeek().getValue())) {
      return false;
    }
    int start = time.toSecondOfDay() / 60;
    int end = start + durationMinutes;
    return start < dailyBreak.getEndTime().toSecondOfDay() / 60
        && end > dailyBreak.getStartTime().toSecondOfDay() / 60;
  }

  /** The first day after {@code after} (within {@code daysAhead}) that has any free slot. */
  @Transactional(readOnly = true)
  public Optional<LocalDate> nextDayWithSlots(
      long tenantId,
      LocalDate after,
      int durationMinutes,
      Long professionalId,
      DayPart part,
      Instant now,
      int daysAhead) {
    for (int i = 1; i <= daysAhead; i++) {
      LocalDate day = after.plusDays(i);
      if (forDay(tenantId, day, durationMinutes, professionalId, part, now, 1).stream()
          .anyMatch(p -> !p.slots().isEmpty())) {
        return Optional.of(day);
      }
    }
    return Optional.empty();
  }

  /** The slot is free for that professional (same rule as booking). */
  public boolean isFree(
      long tenantId, long professionalId, Instant start, int durationMinutes, Long excludeId) {
    return !conflictChecker.overlaps(
        tenantId,
        professionalId,
        start,
        start.plus(Duration.ofMinutes(durationMinutes)),
        excludeId);
  }

  /**
   * Whether {@code [start, end)} lies inside one of her working blocks of that day. A professional
   * with no hours loaded at all counts as «inside»: nothing to compare with (the manual agenda does
   * not restrict her either).
   */
  @Transactional(readOnly = true)
  public boolean isWithinWorkingHours(long professionalId, Instant start, Instant end) {
    ZoneId zone = timeProperties.zoneId();
    var s = start.atZone(zone);
    var e = end.atZone(zone);
    List<ProfessionalSchedule> all =
        scheduleRepository.findByProfessionalIdOrderByDayOfWeekAscIdAsc(professionalId);
    if (all.isEmpty()) {
      return true;
    }
    // HU-79: a stretch that touches her daily break is not «inside her hours» either.
    boolean sameDay = s.toLocalDate().equals(e.toLocalDate());
    if (sameDay
        && breakRepository
            .findByProfessionalId(professionalId)
            .filter(b -> b.appliesOn(s.getDayOfWeek().getValue()))
            .filter(
                b ->
                    s.toLocalTime().isBefore(b.getEndTime())
                        && e.toLocalTime().isAfter(b.getStartTime()))
            .isPresent()) {
      return false;
    }
    return all.stream()
        .filter(b -> b.getDayOfWeek() == s.getDayOfWeek().getValue())
        .anyMatch(
            b ->
                s.toLocalDate().equals(e.toLocalDate())
                    && !s.toLocalTime().isBefore(b.getStartTime())
                    && !e.toLocalTime().isAfter(b.getEndTime()));
  }

  private static boolean matches(DayPart part, LocalTime time) {
    return switch (part) {
      case ANY -> true;
      case MORNING -> time.isBefore(LocalTime.NOON);
      case AFTERNOON -> !time.isBefore(LocalTime.NOON);
    };
  }
}
