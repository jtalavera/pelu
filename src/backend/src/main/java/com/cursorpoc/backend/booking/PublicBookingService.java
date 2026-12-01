package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.BookingProfessionalService;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.BusinessProfile;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.enums.ServiceKind;
import com.cursorpoc.backend.repository.BookingProfessionalServiceRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.ProfessionalScheduleRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.service.AvailabilityService;
import com.cursorpoc.backend.service.AvailabilityService.RangeSlot;
import com.cursorpoc.backend.whatsapp.BookingMessagingSettings;
import com.cursorpoc.backend.whatsapp.ManageLinkProvider;
import com.cursorpoc.backend.whatsapp.WhatsAppAccess;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-03/04: what a stranger may see of an open salon (RT-03: whitelisted fields only) and the real
 * free times for a service. Everything is scoped to the tenant the slug resolved to (RT-02). Only
 * the NAME of a service is offered (no price or duration for now) and professionals appear with
 * their display name only.
 */
@Service
public class PublicBookingService {

  /** Largest range one availability call may ask for. */
  public static final int MAX_RANGE_DAYS = 14;

  private final BookingSettingsRepository settingsRepository;
  private final BusinessProfileRepository businessProfiles;
  private final SalonServiceRepository serviceRepository;
  private final ProfessionalRepository professionalRepository;
  private final ProfessionalScheduleRepository scheduleRepository;
  private final BookingProfessionalServiceRepository mappingRepository;
  private final AvailabilityService availability;
  private final FemmeTimeProperties timeProperties;
  private final BookingMessagingSettings messagingSettings;
  private final WhatsAppAccess whatsAppAccess;
  private final ManageLinkProvider manageLinks;

  public PublicBookingService(
      BookingSettingsRepository settingsRepository,
      BusinessProfileRepository businessProfiles,
      SalonServiceRepository serviceRepository,
      ProfessionalRepository professionalRepository,
      ProfessionalScheduleRepository scheduleRepository,
      BookingProfessionalServiceRepository mappingRepository,
      AvailabilityService availability,
      FemmeTimeProperties timeProperties,
      BookingMessagingSettings messagingSettings,
      WhatsAppAccess whatsAppAccess,
      ManageLinkProvider manageLinks) {
    this.settingsRepository = settingsRepository;
    this.businessProfiles = businessProfiles;
    this.serviceRepository = serviceRepository;
    this.professionalRepository = professionalRepository;
    this.scheduleRepository = scheduleRepository;
    this.mappingRepository = mappingRepository;
    this.availability = availability;
    this.timeProperties = timeProperties;
    this.messagingSettings = messagingSettings;
    this.whatsAppAccess = whatsAppAccess;
    this.manageLinks = manageLinks;
  }

  // ── Catalog ────────────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public PublicBookingDtos.Catalog catalog(OpenSalon salon) {
    BookingSettings settings = settings(salon.tenantId());
    BusinessProfile profile = businessProfiles.findByTenantId(salon.tenantId()).orElse(null);
    Map<Long, List<Professional>> offered = eligibleByService(salon.tenantId());

    Map<String, List<PublicBookingDtos.ServiceItem>> byCategory = new LinkedHashMap<>();
    for (SalonService sv : bookableServices(salon.tenantId())) {
      List<Professional> pros = offered.getOrDefault(sv.getId(), List.of());
      if (pros.isEmpty()) {
        continue;
      }
      String category = sv.getCategory() == null ? "" : sv.getCategory().getName();
      byCategory
          .computeIfAbsent(category, k -> new ArrayList<>())
          .add(
              new PublicBookingDtos.ServiceItem(
                  sv.getId(),
                  sv.getName(),
                  pros.stream()
                      .map(
                          p ->
                              new PublicBookingDtos.ProfessionalItem(p.getId(), p.getDisplayName()))
                      .toList()));
    }
    List<PublicBookingDtos.CategoryItem> categories =
        byCategory.entrySet().stream()
            .sorted(Map.Entry.comparingByKey(String.CASE_INSENSITIVE_ORDER))
            .map(e -> new PublicBookingDtos.CategoryItem(e.getKey(), e.getValue()))
            .toList();
    return new PublicBookingDtos.Catalog(
        true,
        salon.businessName(),
        blankToNull(settings.getWelcomeMessage()),
        settings.isShowAddress() && profile != null ? blankToNull(profile.getAddress()) : null,
        settings.isShowPhone() && profile != null ? blankToNull(profile.getPhone()) : null,
        settings.isAllowAnyProfessional(),
        settings.getHorizonDays(),
        LocalDate.now(timeProperties.zoneId()).toString(),
        whatsappNotices(salon.tenantId()),
        blankToNull(settings.getCancelPolicyText()),
        categories);
  }

  // ── Availability ───────────────────────────────────────────────────────────────────────────

  /** Days of {@code [from, to]} (max 14) with their free times, plus the earliest free time. */
  @Transactional(readOnly = true)
  public PublicBookingDtos.Days days(
      OpenSalon salon, long serviceId, Long professionalId, LocalDate from, LocalDate to) {
    return days(salon, serviceId, professionalId, from, to, null);
  }

  /** Same, ignoring one turno that is being moved (RSV-06). */
  @Transactional(readOnly = true)
  public PublicBookingDtos.Days days(
      OpenSalon salon,
      long serviceId,
      Long professionalId,
      LocalDate from,
      LocalDate to,
      Long excludeAppointmentId) {
    if (from == null
        || to == null
        || to.isBefore(from)
        || ChronoUnit.DAYS.between(from, to) + 1 > MAX_RANGE_DAYS) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "BOOKING_INVALID_RANGE");
    }
    Query q = query(salon, serviceId, professionalId, excludeAppointmentId);
    // One load for the whole bookable window: the requested days AND the earliest free time.
    List<RangeSlot> all = slots(q, q.today, q.lastDate);
    Map<LocalDate, Integer> counts = new HashMap<>();
    for (RangeSlot s : all) {
      counts.merge(s.date(), 1, Integer::sum);
    }
    List<PublicBookingDtos.DayItem> days = new ArrayList<>();
    for (LocalDate d = from; !d.isAfter(to); d = d.plusDays(1)) {
      if (d.isBefore(q.today) || d.isAfter(q.lastDate)) {
        continue;
      }
      days.add(new PublicBookingDtos.DayItem(d.toString(), counts.getOrDefault(d, 0)));
    }
    PublicBookingDtos.SlotItem earliest =
        all.isEmpty()
            ? null
            : toItem(all.stream().min(Comparator.comparing(RangeSlot::startAt)).get());
    return new PublicBookingDtos.Days(true, days, earliest);
  }

  /** The free times of one day. {@code «Cualquiera»} slots carry the professional assigned (D6). */
  @Transactional(readOnly = true)
  public PublicBookingDtos.DaySlots day(
      OpenSalon salon, long serviceId, Long professionalId, LocalDate date) {
    return day(salon, serviceId, professionalId, date, null);
  }

  /** Same, ignoring one turno that is being moved (RSV-06). */
  @Transactional(readOnly = true)
  public PublicBookingDtos.DaySlots day(
      OpenSalon salon,
      long serviceId,
      Long professionalId,
      LocalDate date,
      Long excludeAppointmentId) {
    if (date == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "BOOKING_INVALID_RANGE");
    }
    Query q = query(salon, serviceId, professionalId, excludeAppointmentId);
    List<PublicBookingDtos.SlotItem> slots = new ArrayList<>();
    if (!date.isBefore(q.today) && !date.isAfter(q.lastDate)) {
      for (RangeSlot s : slots(q, date, date)) {
        slots.add(toItem(s));
      }
    }
    PublicBookingDtos.SlotItem next = null;
    if (slots.isEmpty()) {
      LocalDate after = date.isBefore(q.today) ? q.today.minusDays(1) : date;
      next =
          slots(q, q.today, q.lastDate).stream()
              .filter(s -> s.date().isAfter(after))
              .min(Comparator.comparing(RangeSlot::startAt))
              .map(PublicBookingService::toItem)
              .orElse(null);
    }
    return new PublicBookingDtos.DaySlots(true, date.toString(), slots, next);
  }

  // ── Confirmation support (RSV-05) ──────────────────────────────────────────────────────────

  /**
   * The free slot that starts exactly at {@code startAt} for this service and professional
   * («Cualquiera» when {@code professionalId} is null: the assigned one comes back). Everything the
   * server must re-check before taking a time — minimum notice, horizon, blocks, closures, existing
   * turnos, the professional doing the service, both still bookable — is decided here. Invalid
   * service or professional: 404, as in the availability calls.
   */
  @Transactional(readOnly = true)
  public Optional<RangeSlot> slotAt(
      OpenSalon salon, long serviceId, Long professionalId, Instant startAt) {
    return slotAt(salon, serviceId, professionalId, startAt, null);
  }

  /** Same, ignoring one turno that is being moved (RSV-06). */
  @Transactional(readOnly = true)
  public Optional<RangeSlot> slotAt(
      OpenSalon salon,
      long serviceId,
      Long professionalId,
      Instant startAt,
      Long excludeAppointmentId) {
    Query q = query(salon, serviceId, professionalId, excludeAppointmentId);
    LocalDate date = startAt.atZone(timeProperties.zoneId()).toLocalDate();
    if (date.isBefore(q.today) || date.isAfter(q.lastDate)) {
      return Optional.empty();
    }
    return slots(q, date, date).stream().filter(s -> s.startAt().equals(startAt)).findFirst();
  }

  /** The {@code n} free times closest to {@code around}, earliest first (for a lost slot). */
  @Transactional(readOnly = true)
  public List<RangeSlot> nearest(
      OpenSalon salon, long serviceId, Long professionalId, Instant around, int n) {
    return nearest(salon, serviceId, professionalId, around, n, null);
  }

  /** Same, ignoring one turno that is being moved (RSV-06). */
  @Transactional(readOnly = true)
  public List<RangeSlot> nearest(
      OpenSalon salon,
      long serviceId,
      Long professionalId,
      Instant around,
      int n,
      Long excludeAppointmentId) {
    Query q = query(salon, serviceId, professionalId, excludeAppointmentId);
    return slots(q, q.today, q.lastDate).stream()
        .sorted(
            Comparator.comparingLong(
                s -> Math.abs(Duration.between(around, s.startAt()).toSeconds())))
        .limit(n)
        .sorted(Comparator.comparing(RangeSlot::startAt))
        .toList();
  }

  /** Whether the salon still offers this service with this professional on its public page. */
  @Transactional(readOnly = true)
  public boolean offers(OpenSalon salon, long serviceId, long professionalId) {
    return eligibleByService(salon.tenantId()).getOrDefault(serviceId, List.of()).stream()
            .anyMatch(p -> p.getId().equals(professionalId))
        && bookableServices(salon.tenantId()).stream().anyMatch(sv -> sv.getId().equals(serviceId));
  }

  /** The service as the confirmation needs it, or 404 when it is not offered online. */
  @Transactional(readOnly = true)
  public SalonService bookableService(OpenSalon salon, long serviceId) {
    return bookableServices(salon.tenantId()).stream()
        .filter(sv -> sv.getId().equals(serviceId))
        .findFirst()
        .orElseThrow(
            () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "BOOKING_SERVICE_NOT_FOUND"));
  }

  // ── Internals ──────────────────────────────────────────────────────────────────────────────

  private record Query(
      long tenantId,
      SalonService service,
      Set<Long> professionalIds,
      boolean anyProfessional,
      int durationMinutes,
      int stepMinutes,
      LocalDate today,
      LocalDate lastDate,
      Instant notBefore,
      Long excludeAppointmentId) {}

  private Query query(OpenSalon salon, long serviceId, Long professionalId) {
    return query(salon, serviceId, professionalId, null);
  }

  private Query query(
      OpenSalon salon, long serviceId, Long professionalId, Long excludeAppointmentId) {
    BookingSettings settings = settings(salon.tenantId());
    SalonService service =
        bookableServices(salon.tenantId()).stream()
            .filter(sv -> sv.getId().equals(serviceId))
            .findFirst()
            .orElseThrow(
                () ->
                    new ResponseStatusException(HttpStatus.NOT_FOUND, "BOOKING_SERVICE_NOT_FOUND"));
    Set<Long> eligible = new HashSet<>();
    for (Professional p : eligibleByService(salon.tenantId()).getOrDefault(serviceId, List.of())) {
      eligible.add(p.getId());
    }
    if (eligible.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "BOOKING_SERVICE_NOT_FOUND");
    }
    boolean any = professionalId == null;
    Set<Long> ids = eligible;
    if (any) {
      if (!settings.isAllowAnyProfessional()) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "BOOKING_PROFESSIONAL_REQUIRED");
      }
    } else {
      if (!eligible.contains(professionalId)) {
        throw new ResponseStatusException(HttpStatus.NOT_FOUND, "BOOKING_PROFESSIONAL_NOT_FOUND");
      }
      ids = Set.of(professionalId);
    }
    ZoneId zone = timeProperties.zoneId();
    Instant now = Instant.now();
    LocalDate today = now.atZone(zone).toLocalDate();
    return new Query(
        salon.tenantId(),
        service,
        ids,
        any,
        service.getDurationMinutes(),
        settings.getStepMinutes(),
        today,
        today.plusDays(settings.getHorizonDays()),
        now.plus(Duration.ofHours(settings.getMinNoticeHours())),
        excludeAppointmentId);
  }

  private List<RangeSlot> slots(Query q, LocalDate from, LocalDate to) {
    return availability.forRange(
        q.tenantId,
        from,
        to,
        q.durationMinutes,
        q.stepMinutes,
        q.professionalIds,
        q.anyProfessional,
        q.notBefore,
        q.excludeAppointmentId);
  }

  private static PublicBookingDtos.SlotItem toItem(RangeSlot s) {
    return new PublicBookingDtos.SlotItem(
        s.date().toString(),
        s.time().toString(),
        s.startAt().toString(),
        s.professionalId(),
        s.professionalName());
  }

  private BookingSettings settings(long tenantId) {
    return settingsRepository
        .findByTenantId(tenantId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "BOOKING_NOT_FOUND"));
  }

  private List<SalonService> bookableServices(long tenantId) {
    return serviceRepository.findByTenant_IdAndActiveTrueOrderByNameAsc(tenantId).stream()
        .filter(sv -> sv.getKind() == ServiceKind.SERVICE && sv.isBookableOnline())
        .toList();
  }

  /** Per service: the active, bookable professionals with working hours who do it. */
  private Map<Long, List<Professional>> eligibleByService(long tenantId) {
    List<Professional> active =
        professionalRepository.findByTenant_IdOrderByFullNameAsc(tenantId).stream()
            .filter(Professional::isActive)
            .filter(Professional::isBookableOnline)
            .toList();
    if (active.isEmpty()) {
      return Map.of();
    }
    Set<Long> withSchedule = new HashSet<>();
    scheduleRepository
        .findByProfessionalIdInOrderByDayOfWeekAscIdAsc(
            active.stream().map(Professional::getId).toList())
        .forEach(sc -> withSchedule.add(sc.getProfessional().getId()));
    Map<Long, Professional> byId = new HashMap<>();
    for (Professional p : active) {
      if (withSchedule.contains(p.getId())) {
        byId.put(p.getId(), p);
      }
    }
    Map<Long, List<Professional>> out = new HashMap<>();
    for (BookingProfessionalService m : mappingRepository.findAllByTenantId(tenantId)) {
      Professional p = byId.get(m.getProfessional().getId());
      if (p != null) {
        out.computeIfAbsent(m.getService().getId(), k -> new ArrayList<>()).add(p);
      }
    }
    return out;
  }

  private boolean whatsappNotices(long tenantId) {
    return messagingSettings.bookingNoticesEnabled(tenantId)
        && whatsAppAccess.isChannelAvailable(tenantId)
        && manageLinks.isAvailable();
  }

  private static String blankToNull(String v) {
    return v == null || v.isBlank() ? null : v.trim();
  }
}
