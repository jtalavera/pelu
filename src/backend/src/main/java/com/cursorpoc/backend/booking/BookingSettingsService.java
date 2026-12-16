package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.domain.BookingProfessionalService;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.BusinessProfile;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.ProfessionalSchedule;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.enums.ServiceKind;
import com.cursorpoc.backend.repository.BookingProfessionalServiceRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.ProfessionalScheduleRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.service.FeatureFlagService;
import com.cursorpoc.backend.web.dto.BookingAddressResponse;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest;
import com.cursorpoc.backend.web.dto.BookingCatalogResponse;
import com.cursorpoc.backend.web.dto.BookingSettingsRequest;
import com.cursorpoc.backend.web.dto.BookingSettingsResponse;
import com.cursorpoc.backend.whatsapp.BookingMessagingSettings;
import com.cursorpoc.backend.whatsapp.WhatsAppAccess;
import com.cursorpoc.backend.whatsapp.WhatsAppSettings;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-02: the administrator's configuration of the online booking. Every rule here is checked by
 * the server (RT-02): the tenant is always the caller's. Turning bookings on needs the server
 * secret for links ({@code BOOKING_NOT_CONFIGURED}) and a salon that can really take a booking
 * ({@code BOOKING_NOT_READY}): an address, a bookable service and a bookable professional who does
 * it and has working hours.
 */
@Service
public class BookingSettingsService {

  static final Pattern EMAIL = Pattern.compile("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$");
  static final Set<Integer> STEPS = Set.of(15, 30, 60);

  private final BookingSettingsRepository settingsRepository;
  private final SalonServiceRepository serviceRepository;
  private final ProfessionalRepository professionalRepository;
  private final ProfessionalScheduleRepository scheduleRepository;
  private final BookingProfessionalServiceRepository mappingRepository;
  private final BusinessProfileRepository businessProfiles;
  private final ClientRepository clients;
  private final TenantRepository tenants;
  private final BookingConfig config;
  private final FeatureFlagService flags;
  private final WhatsAppSettings whatsAppSettings;
  private final BookingMessagingSettings messaging;

  public BookingSettingsService(
      BookingSettingsRepository settingsRepository,
      SalonServiceRepository serviceRepository,
      ProfessionalRepository professionalRepository,
      ProfessionalScheduleRepository scheduleRepository,
      BookingProfessionalServiceRepository mappingRepository,
      BusinessProfileRepository businessProfiles,
      ClientRepository clients,
      TenantRepository tenants,
      BookingConfig config,
      FeatureFlagService flags,
      WhatsAppSettings whatsAppSettings,
      BookingMessagingSettings messaging) {
    this.settingsRepository = settingsRepository;
    this.serviceRepository = serviceRepository;
    this.professionalRepository = professionalRepository;
    this.scheduleRepository = scheduleRepository;
    this.mappingRepository = mappingRepository;
    this.businessProfiles = businessProfiles;
    this.clients = clients;
    this.tenants = tenants;
    this.config = config;
    this.flags = flags;
    this.whatsAppSettings = whatsAppSettings;
    this.messaging = messaging;
  }

  // ── Settings ───────────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public BookingSettingsResponse get(long tenantId) {
    BookingSettings s =
        settingsRepository.findByTenantId(tenantId).orElseGet(() -> new BookingSettings(null));
    return toResponse(tenantId, s);
  }

  @Transactional
  public BookingSettingsResponse update(long tenantId, BookingSettingsRequest r) {
    BookingSettings s =
        settingsRepository
            .findByTenantId(tenantId)
            .orElseGet(() -> new BookingSettings(tenants.getReferenceById(tenantId)));

    if (r.slug() != null) {
      // The address is the salon's public identity: only the platform administrator sets it
      // (PUT /api/platform/tenants/{id}/booking-address), never the salon's own administrator.
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "BOOKING_SLUG_PLATFORM_ONLY");
    }

    if (r.welcomeMessage() != null) {
      s.setWelcomeMessage(text(r.welcomeMessage(), 300, "BOOKING_WELCOME_TOO_LONG"));
    }
    if (r.showAddress() != null) s.setShowAddress(r.showAddress());
    if (r.showPhone() != null) s.setShowPhone(r.showPhone());
    if (r.minNoticeHours() != null) {
      s.setMinNoticeHours(range(r.minNoticeHours(), 0, 168, "BOOKING_MIN_NOTICE_INVALID"));
    }
    if (r.horizonDays() != null) {
      s.setHorizonDays(range(r.horizonDays(), 1, 365, "BOOKING_HORIZON_INVALID"));
    }
    if (r.stepMinutes() != null) {
      if (!STEPS.contains(r.stepMinutes())) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "BOOKING_STEP_INVALID");
      }
      s.setStepMinutes(r.stepMinutes());
    }
    if (r.maxFutureAppointments() != null) {
      s.setMaxFutureAppointments(
          range(r.maxFutureAppointments(), 1, 20, "BOOKING_MAX_FUTURE_INVALID"));
    }
    if (r.allowAnyProfessional() != null) s.setAllowAnyProfessional(r.allowAnyProfessional());
    if (r.requireApproval() != null) s.setRequireApproval(r.requireApproval());
    if (r.approvalExpiryHours() != null) {
      s.setApprovalExpiryHours(range(r.approvalExpiryHours(), 1, 72, "BOOKING_EXPIRY_INVALID"));
    }
    if (r.cancelDeadlineHours() != null) {
      s.setCancelDeadlineHours(
          range(r.cancelDeadlineHours(), 0, 168, "BOOKING_CANCEL_DEADLINE_INVALID"));
    }
    if (r.cancelPolicyText() != null) {
      s.setCancelPolicyText(text(r.cancelPolicyText(), 500, "BOOKING_POLICY_TOO_LONG"));
    }
    if (r.notifyEmail() != null) {
      String email = r.notifyEmail().trim();
      if (!email.isEmpty() && (email.length() > 320 || !EMAIL.matcher(email).matches())) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "BOOKING_NOTIFY_EMAIL_INVALID");
      }
      s.setNotifyEmail(email.isEmpty() ? null : email);
    }

    applyWhatsApp(tenantId, s, r);

    if (r.acceptingBookings() != null) {
      if (r.acceptingBookings()) {
        config.requireConfigured();
        if (!readiness(tenantId, s).ready()) {
          throw new ResponseStatusException(HttpStatus.CONFLICT, "BOOKING_NOT_READY");
        }
        s.setAcceptingBookings(true);
      } else {
        s.setAcceptingBookings(false);
      }
    }
    try {
      settingsRepository.saveAndFlush(s);
    } catch (DataIntegrityViolationException e) {
      // Two salons chose the same address at once: the unique index decides.
      throw new ResponseStatusException(HttpStatus.CONFLICT, "BOOKING_SLUG_TAKEN");
    }
    return toResponse(tenantId, s);
  }

  /** The salon's public address, for the platform administrator's tenant screen. */
  @Transactional(readOnly = true)
  public BookingAddressResponse getAddress(long tenantId) {
    requireTenant(tenantId);
    return settingsRepository
        .findByTenantId(tenantId)
        .map(BookingSettings::getSlug)
        .map(this::addressOf)
        .orElseGet(() -> new BookingAddressResponse(null, null));
  }

  /**
   * Platform administrator sets (or changes) a salon's public address. The salon's own
   * administrator can never do it. Refusals say which rule was broken: {@code
   * BOOKING_SLUG_LENGTH_INVALID}, {@code BOOKING_SLUG_FORMAT_INVALID}, {@code
   * BOOKING_SLUG_RESERVED}, or {@code BOOKING_SLUG_TAKEN} when another salon already has it.
   */
  @Transactional
  public BookingAddressResponse setAddress(long tenantId, String raw) {
    requireTenant(tenantId);
    BookingSlug.problem(raw)
        .ifPresent(
            problem -> {
              throw new ResponseStatusException(HttpStatus.BAD_REQUEST, slugErrorCode(problem));
            });
    String slug = BookingSlug.normalize(raw).orElseThrow();
    boolean takenByAnother =
        settingsRepository
            .findBySlug(slug)
            .map(o -> !o.getTenant().getId().equals(tenantId))
            .orElse(false);
    if (takenByAnother) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "BOOKING_SLUG_TAKEN");
    }
    BookingSettings s =
        settingsRepository
            .findByTenantId(tenantId)
            .orElseGet(() -> new BookingSettings(tenants.getReferenceById(tenantId)));
    s.setSlug(slug);
    try {
      settingsRepository.saveAndFlush(s);
    } catch (DataIntegrityViolationException e) {
      // Two requests chose the same address at once: the unique index decides.
      throw new ResponseStatusException(HttpStatus.CONFLICT, "BOOKING_SLUG_TAKEN");
    }
    return addressOf(slug);
  }

  private BookingAddressResponse addressOf(String slug) {
    return slug == null
        ? new BookingAddressResponse(null, null)
        : new BookingAddressResponse(slug, config.publicUrl(slug));
  }

  private void requireTenant(long tenantId) {
    if (!tenants.existsById(tenantId)) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "TENANT_NOT_FOUND");
    }
  }

  private static String slugErrorCode(BookingSlug.Problem problem) {
    return switch (problem) {
      case LENGTH -> "BOOKING_SLUG_LENGTH_INVALID";
      case FORMAT -> "BOOKING_SLUG_FORMAT_INVALID";
      case RESERVED -> "BOOKING_SLUG_RESERVED";
    };
  }

  private void applyWhatsApp(long tenantId, BookingSettings s, BookingSettingsRequest r) {
    boolean touches =
        r.waBookingConfirmations() != null
            || r.waReminders() != null
            || r.waReplyButtons() != null
            || r.waShowSalonPhone() != null;
    if (!touches) {
      return;
    }
    if (!flags.isEnabled(WhatsAppAccess.FLAG, tenantId)) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, WhatsAppAccess.FLAG + "_DISABLED");
    }
    boolean turnsOn =
        Boolean.TRUE.equals(r.waBookingConfirmations())
            || Boolean.TRUE.equals(r.waReminders())
            || Boolean.TRUE.equals(r.waReplyButtons())
            || Boolean.TRUE.equals(r.waShowSalonPhone());
    if (turnsOn && !whatsAppSettings.isOperational()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "WHATSAPP_NOT_CONFIGURED");
    }
    if (Boolean.TRUE.equals(r.waShowSalonPhone()) && salonPhone(tenantId) == null) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "BOOKING_SALON_PHONE_MISSING");
    }
    if (r.waBookingConfirmations() != null) s.setWaBookingConfirmations(r.waBookingConfirmations());
    if (r.waReminders() != null) s.setWaReminders(r.waReminders());
    if (r.waReplyButtons() != null) s.setWaReplyButtons(r.waReplyButtons());
    if (r.waShowSalonPhone() != null) s.setWaShowSalonPhone(r.waShowSalonPhone());
  }

  // ── What is bookable ───────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public BookingCatalogResponse catalog(long tenantId) {
    List<SalonService> services = bookableCandidates(tenantId);
    Map<Long, List<Long>> byProfessional = new HashMap<>();
    for (BookingProfessionalService m : mappingRepository.findAllByTenantId(tenantId)) {
      byProfessional
          .computeIfAbsent(m.getProfessional().getId(), k -> new ArrayList<>())
          .add(m.getService().getId());
    }
    List<Professional> professionals = activeProfessionals(tenantId);
    Set<Long> withSchedule = professionalsWithSchedule(professionals);
    return new BookingCatalogResponse(
        services.stream()
            .map(
                sv ->
                    new BookingCatalogResponse.BookableService(
                        sv.getId(),
                        sv.getName(),
                        sv.getCategory() == null ? null : sv.getCategory().getName(),
                        sv.getDurationMinutes(),
                        sv.isBookableOnline()))
            .toList(),
        professionals.stream()
            .map(
                p ->
                    new BookingCatalogResponse.BookableProfessional(
                        p.getId(),
                        p.getDisplayName(),
                        p.isBookableOnline(),
                        byProfessional.getOrDefault(p.getId(), List.of()),
                        withSchedule.contains(p.getId())))
            .toList());
  }

  @Transactional
  public BookingCatalogResponse updateCatalog(long tenantId, BookingCatalogRequest r) {
    List<SalonService> candidates = bookableCandidates(tenantId);
    Map<Long, SalonService> byId = new HashMap<>();
    candidates.forEach(sv -> byId.put(sv.getId(), sv));
    Set<Long> bookable = new LinkedHashSet<>(r.serviceIds() == null ? List.of() : r.serviceIds());
    if (!byId.keySet().containsAll(bookable)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "BOOKING_SERVICE_INVALID");
    }
    for (SalonService sv : candidates) {
      sv.setBookableOnline(bookable.contains(sv.getId()));
    }

    Map<Long, Professional> pros = new HashMap<>();
    activeProfessionals(tenantId).forEach(p -> pros.put(p.getId(), p));
    Map<Long, BookingCatalogRequest.ProfessionalEntry> entries = new HashMap<>();
    if (r.professionals() != null) {
      for (BookingCatalogRequest.ProfessionalEntry e : r.professionals()) {
        if (!pros.containsKey(e.id())) {
          throw new ResponseStatusException(HttpStatus.NOT_FOUND, "PROFESSIONAL_NOT_FOUND");
        }
        entries.put(e.id(), e);
      }
    }
    mappingRepository.deleteAllByTenantId(tenantId);
    mappingRepository.flush();
    for (Professional p : pros.values()) {
      BookingCatalogRequest.ProfessionalEntry e = entries.get(p.getId());
      boolean on = e != null && e.bookable();
      p.setBookableOnline(on);
      if (!on) {
        continue;
      }
      Set<Long> ids = new LinkedHashSet<>(e.serviceIds() == null ? List.of() : e.serviceIds());
      if (!bookable.containsAll(ids)) {
        throw new ResponseStatusException(
            HttpStatus.BAD_REQUEST, "BOOKING_PROFESSIONAL_SERVICE_INVALID");
      }
      if (ids.isEmpty()) {
        throw new ResponseStatusException(
            HttpStatus.BAD_REQUEST, "BOOKING_PROFESSIONAL_NO_SERVICES");
      }
      for (Long serviceId : ids) {
        mappingRepository.save(
            new BookingProfessionalService(
                tenants.getReferenceById(tenantId), p, byId.get(serviceId)));
      }
    }
    mappingRepository.flush();
    // Bookings already on must stay possible: a change that would leave nothing to book is refused.
    settingsRepository
        .findByTenantId(tenantId)
        .filter(BookingSettings::isAcceptingBookings)
        .ifPresent(
            s -> {
              if (!readiness(tenantId, s).ready()) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "BOOKING_NOT_READY");
              }
            });
    return catalog(tenantId);
  }

  // ── Readiness ──────────────────────────────────────────────────────────────────────────────

  /** What is still missing before bookings can be accepted (RSV-02 criterio 13). */
  BookingSettingsResponse.Readiness readiness(long tenantId, BookingSettings s) {
    List<String> missing = new ArrayList<>();
    if (s.getSlug() == null || s.getSlug().isBlank()) {
      missing.add("SLUG");
    }
    boolean anyService =
        bookableCandidates(tenantId).stream().anyMatch(SalonService::isBookableOnline);
    if (!anyService) {
      missing.add("SERVICE");
    }
    Set<Long> doingSomething = new HashSet<>();
    for (BookingProfessionalService m : mappingRepository.findAllByTenantId(tenantId)) {
      if (m.getProfessional().isBookableOnline()
          && m.getProfessional().isActive()
          && m.getService().isBookableOnline()
          && m.getService().isActive()) {
        doingSomething.add(m.getProfessional().getId());
      }
    }
    if (doingSomething.isEmpty()) {
      missing.add("PROFESSIONAL");
    } else {
      List<Professional> candidates =
          activeProfessionals(tenantId).stream()
              .filter(p -> doingSomething.contains(p.getId()))
              .toList();
      if (professionalsWithSchedule(candidates).isEmpty()) {
        missing.add("SCHEDULE");
      }
    }
    return new BookingSettingsResponse.Readiness(missing.isEmpty(), List.copyOf(missing));
  }

  // ── Helpers ────────────────────────────────────────────────────────────────────────────────

  private BookingSettingsResponse toResponse(long tenantId, BookingSettings s) {
    BusinessProfile profile = businessProfiles.findByTenantId(tenantId).orElse(null);
    String defaultEmail = profile == null ? null : blankToNull(profile.getContactEmail());
    boolean waAvailable = flags.isEnabled(WhatsAppAccess.FLAG, tenantId);
    return new BookingSettingsResponse(
        s.getSlug(),
        s.getSlug() == null ? null : config.publicUrl(s.getSlug()),
        s.isAcceptingBookings(),
        config.isConfigured(),
        readiness(tenantId, s),
        s.getWelcomeMessage(),
        s.isShowAddress(),
        s.isShowPhone(),
        s.getMinNoticeHours(),
        s.getHorizonDays(),
        s.getStepMinutes(),
        s.getMaxFutureAppointments(),
        s.isAllowAnyProfessional(),
        s.isRequireApproval(),
        s.getApprovalExpiryHours(),
        s.getCancelDeadlineHours(),
        s.getCancelPolicyText(),
        s.getNotifyEmail(),
        defaultEmail,
        new BookingSettingsResponse.Whatsapp(
            waAvailable,
            whatsAppSettings.isOperational(),
            messaging.bookingNoticesEnabled(tenantId),
            messaging.remindersEnabled(tenantId),
            messaging.buttonRepliesEnabled(tenantId),
            messaging.showSalonPhone(tenantId),
            salonPhone(tenantId) != null,
            waAvailable ? clients.countByTenant_IdAndWhatsappOptInTrue(tenantId) : 0,
            waAvailable ? clients.countByTenant_IdAndActiveTrueAndGenericFalse(tenantId) : 0));
  }

  private String salonPhone(long tenantId) {
    return businessProfiles
        .findByTenantId(tenantId)
        .map(BusinessProfile::getPhone)
        .map(BookingSettingsService::blankToNull)
        .orElse(null);
  }

  private List<SalonService> bookableCandidates(long tenantId) {
    return serviceRepository.findByTenant_IdAndActiveTrueOrderByNameAsc(tenantId).stream()
        .filter(sv -> sv.getKind() == ServiceKind.SERVICE)
        .toList();
  }

  private List<Professional> activeProfessionals(long tenantId) {
    return professionalRepository.findByTenant_IdOrderByFullNameAsc(tenantId).stream()
        .filter(Professional::isActive)
        .toList();
  }

  private Set<Long> professionalsWithSchedule(List<Professional> professionals) {
    if (professionals.isEmpty()) {
      return Set.of();
    }
    Set<Long> out = new HashSet<>();
    for (ProfessionalSchedule sc :
        scheduleRepository.findByProfessionalIdInOrderByDayOfWeekAscIdAsc(
            professionals.stream().map(Professional::getId).toList())) {
      out.add(sc.getProfessional().getId());
    }
    return out;
  }

  private static int range(int v, int min, int max, String code) {
    if (v < min || v > max) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }
    return v;
  }

  private static String text(String raw, int max, String code) {
    String t = raw.trim();
    if (t.length() > max) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, code);
    }
    return t.isEmpty() ? null : t;
  }

  private static String blankToNull(String v) {
    return v == null || v.isBlank() ? null : v.trim();
  }
}
