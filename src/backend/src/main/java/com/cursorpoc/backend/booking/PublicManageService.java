package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.enums.AppointmentSource;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.service.AppointmentService;
import com.cursorpoc.backend.service.AuditLogService;
import com.cursorpoc.backend.service.AvailabilityService.RangeSlot;
import com.cursorpoc.backend.web.dto.AppointmentStatusUpdateRequest;
import com.cursorpoc.backend.whatsapp.AwaitingApprovalPolicy;
import com.cursorpoc.backend.whatsapp.BookingContact;
import com.cursorpoc.backend.whatsapp.BookingEvent;
import com.cursorpoc.backend.whatsapp.BookingNotifier;
import com.cursorpoc.backend.whatsapp.CancellationPolicy;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-06: what the person who booked can do from her signed link, and only for THAT turno. She is
 * trusted because she holds the link (no new verification), which is why every change kills the
 * link it was made with (a new one comes back after a reschedule).
 *
 * <p>Every problem with the link — malformed, wrong, old version, another salon's turno, a turno
 * that is over or already started — answers the same {@code 404 MANAGE_LINK_NOT_FOUND}. The salon's
 * deadline («horas límite para cancelar o reprogramar sola») rules both actions.
 */
@Service
public class PublicManageService {

  private static final Logger log = LoggerFactory.getLogger(PublicManageService.class);
  static final String NOT_FOUND = "MANAGE_LINK_NOT_FOUND";
  static final String DEADLINE_PASSED = "MANAGE_DEADLINE_PASSED";
  static final String RESCHEDULE_NOT_AVAILABLE = "RESCHEDULE_NOT_AVAILABLE";
  static final String CONFIRM_NOT_AVAILABLE = "CONFIRM_NOT_AVAILABLE";
  static final int REASON_MAX = 200;
  private static final int ALTERNATIVES = 3;

  private final ManageLinks links;
  private final AppointmentRepository appointments;
  private final BookingSettingsRepository settingsRepository;
  private final BusinessProfileRepository businessProfiles;
  private final ProfessionalRepository professionals;
  private final CancellationPolicy policy;
  private final AppointmentService appointmentService;
  private final PublicBookingService publicBooking;
  private final BookingNotifier notifier;
  private final AuditLogService audit;
  private final FemmeTimeProperties timeProperties;
  private final SalonBookingMailer salonMailer;
  private final AwaitingApprovalPolicy approvalPolicy;

  public PublicManageService(
      ManageLinks links,
      AppointmentRepository appointments,
      BookingSettingsRepository settingsRepository,
      BusinessProfileRepository businessProfiles,
      ProfessionalRepository professionals,
      CancellationPolicy policy,
      AppointmentService appointmentService,
      PublicBookingService publicBooking,
      BookingNotifier notifier,
      AuditLogService audit,
      FemmeTimeProperties timeProperties,
      SalonBookingMailer salonMailer,
      AwaitingApprovalPolicy approvalPolicy) {
    this.salonMailer = salonMailer;
    this.approvalPolicy = approvalPolicy;
    this.links = links;
    this.appointments = appointments;
    this.settingsRepository = settingsRepository;
    this.businessProfiles = businessProfiles;
    this.professionals = professionals;
    this.policy = policy;
    this.appointmentService = appointmentService;
    this.publicBooking = publicBooking;
    this.notifier = notifier;
    this.audit = audit;
    this.timeProperties = timeProperties;
  }

  // ── See ───────────────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public PublicBookingDtos.ManageView view(OpenSalon salon, String token) {
    Appointment a = manageable(salon, token);
    BookingSettings s = settings(salon.tenantId());
    Instant now = Instant.now();
    boolean inTime = policy.allowsClientCancellation(a, now);
    boolean canMove = inTime && publicBooking.offers(salon, serviceId(a), professionalId(a));
    String address =
        s.isShowAddress()
            ? businessProfiles
                .findByTenantId(salon.tenantId())
                .map(b -> b.getAddress())
                .orElse(null)
            : null;
    String phone =
        s.isShowPhone()
            ? businessProfiles.findByTenantId(salon.tenantId()).map(b -> b.getPhone()).orElse(null)
            : null;
    var zone = timeProperties.zoneId();
    var local = a.getStartAt().atZone(zone);
    return new PublicBookingDtos.ManageView(
        true,
        a.getStatus().name(),
        salon.businessName(),
        a.getSalonService().getName(),
        a.getProfessional().getDisplayName(),
        local.toLocalDate().toString(),
        local.toLocalTime().toString(),
        a.getStartAt().toString(),
        a.getEndAt().toString(),
        blankToNull(address),
        blankToNull(phone),
        blankToNull(s.getCancelPolicyText()),
        inTime,
        canMove,
        a.getStartAt().minus(Duration.ofHours(s.getCancelDeadlineHours())).toString(),
        LocalDate.now(zone).toString(),
        s.getHorizonDays(),
        canConfirm(a),
        a.getClientConfirmedAt() != null);
  }

  // ── Confirm ───────────────────────────────────────────────────────────────────────────────

  /**
   * The client says she is coming (the «Confirmar mi turno» of the reminder email or of the link of
   * the WhatsApp notice). Same effect as the «Confirmo» button of the WhatsApp reminder: the moment
   * is recorded, a PENDING turno of the salon becomes CONFIRMED and the action is audited. An
   * online booking still waiting for the salon's approval cannot be confirmed by her (409). It does
   * NOT use up the link: she can still move or cancel afterwards, and asking twice changes nothing.
   * Answers with the turno as she sees it now.
   */
  @Transactional
  public PublicBookingDtos.ManageView confirm(OpenSalon salon, String token) {
    Appointment a = manageable(salon, token);
    long tenantId = salon.tenantId();
    if (approvalPolicy.isAwaitingApproval(a)) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, CONFIRM_NOT_AVAILABLE);
    }
    if (a.getClientConfirmedAt() == null) {
      a.setClientConfirmedAt(Instant.now());
      if (a.getStatus() == AppointmentStatus.PENDING) {
        appointmentService.updateStatus(
            tenantId, a.getId(), new AppointmentStatusUpdateRequest("CONFIRMED", null));
      }
      audit.recordExternalAction(
          tenantId,
          "client-link",
          "appointments",
          "client-confirm",
          String.valueOf(a.getId()),
          AuditLogService.SOURCE_MANAGE_LINK);
      log.info("MANAGE client confirmed tenantId={} appointmentId={}", tenantId, a.getId());
    }
    return view(salon, token);
  }

  /**
   * Whether the «Confirmar mi turno» button is offered: a PENDING turno that is not awaiting
   * approval.
   */
  private boolean canConfirm(Appointment a) {
    return a.getStatus() == AppointmentStatus.PENDING && !approvalPolicy.isAwaitingApproval(a);
  }

  // ── Cancel ────────────────────────────────────────────────────────────────────────────────

  @Transactional
  public PublicBookingDtos.Booked cancel(OpenSalon salon, String token, String reason) {
    Appointment a = manageable(salon, token);
    String why = reason == null || reason.isBlank() ? null : reason.trim();
    if (why != null && why.length() > REASON_MAX) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "REASON_TOO_LONG");
    }
    if (!policy.allowsClientCancellation(a, Instant.now())) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, DEADLINE_PASSED);
    }
    long tenantId = salon.tenantId();
    // The same road as the salon's own agenda: queued reminders are cancelled, an open ficha is
    // released, and the token version goes up so this link (and every other) stops working.
    appointmentService.updateStatus(
        tenantId,
        a.getId(),
        new AppointmentStatusUpdateRequest(
            "CANCELLED", why == null ? "CLIENT_LINK" : "CLIENT_LINK: " + why));
    slug(tenantId)
        .ifPresent(
            slug ->
                notifier.notify(tenantId, a.getId(), BookingEvent.CANCELLED, contactOf(a), slug));
    audit.recordExternalAction(
        tenantId,
        "client-link",
        "appointments",
        "client-cancel",
        String.valueOf(a.getId()),
        AuditLogService.SOURCE_MANAGE_LINK);
    salonMailer.clientCancelled(a);
    log.info("MANAGE client cancelled tenantId={} appointmentId={}", tenantId, a.getId());
    return result(salon, a, null);
  }

  // ── Move ──────────────────────────────────────────────────────────────────────────────────

  /** The days of a range with free times, for the SAME service and professional (RSV-04). */
  @Transactional(readOnly = true)
  public PublicBookingDtos.Days days(OpenSalon salon, String token, LocalDate from, LocalDate to) {
    Appointment a = movable(salon, token);
    return publicBooking.days(salon, serviceId(a), professionalId(a), from, to, a.getId());
  }

  @Transactional(readOnly = true)
  public PublicBookingDtos.DaySlots day(OpenSalon salon, String token, LocalDate date) {
    Appointment a = movable(salon, token);
    return publicBooking.day(salon, serviceId(a), professionalId(a), date, a.getId());
  }

  /**
   * Moves the turno to {@code startAt}. Decided again under the professional's lock (D5), keeping
   * its ficha, restarting the reminder, dropping what was queued for the old time and, when the
   * salon asks to approve online bookings, back to {@code PENDING}. Answers with the NEW link.
   */
  @Transactional
  public PublicBookingDtos.Booked reschedule(OpenSalon salon, String token, Instant startAt) {
    Appointment a = movable(salon, token);
    long tenantId = salon.tenantId();
    long serviceId = serviceId(a);
    long professionalId = professionalId(a);
    if (startAt.equals(a.getStartAt())) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "SAME_START");
    }
    publicBooking
        .slotAt(salon, serviceId, professionalId, startAt, a.getId())
        .orElseThrow(() -> lost(salon, serviceId, professionalId, startAt, a.getId()));
    // One booking of her time at a time, then look again with her turnos as they really are.
    Professional professional =
        professionals
            .lockByIdAndTenant(professionalId, tenantId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, NOT_FOUND));
    publicBooking
        .slotAt(salon, serviceId, professional.getId(), startAt, a.getId())
        .orElseThrow(() -> lost(salon, serviceId, professionalId, startAt, a.getId()));

    Duration length = Duration.between(a.getStartAt(), a.getEndAt());
    a.setStartAt(startAt);
    a.setEndAt(startAt.plus(length));
    a.setReminderSentAt(null);
    a.setClientConfirmedAt(null);
    BookingSettings s = settings(tenantId);
    if (a.getProposalSentAt() != null) {
      // RSV-07: she picked from the time the salon proposed — that is the agreement, no 2nd
      // approval.
      a.setStatus(AppointmentStatus.CONFIRMED);
      a.setProposalSentAt(null);
      a.setRequestedAt(null);
    } else if (a.getSource() == AppointmentSource.ONLINE && s.isRequireApproval()) {
      a.setStatus(AppointmentStatus.PENDING);
      a.setRequestedAt(Instant.now());
    }
    a.setManageTokenVersion(a.getManageTokenVersion() + 1);
    appointments.saveAndFlush(a);

    BookingEvent event =
        a.getStatus() == AppointmentStatus.PENDING ? BookingEvent.PENDING : BookingEvent.CONFIRMED;
    // The notice also drops whatever was queued for the old time and carries the NEW link.
    links
        .linkSuffix(tenantId, a.getId())
        .ifPresent(suffix -> notifier.notify(tenantId, a.getId(), event, contactOf(a), suffix));
    audit.recordExternalAction(
        tenantId,
        "client-link",
        "appointments",
        "client-reschedule",
        String.valueOf(a.getId()),
        AuditLogService.SOURCE_MANAGE_LINK);
    log.info("MANAGE client rescheduled tenantId={} appointmentId={}", tenantId, a.getId());
    return result(salon, a, links.url(a).orElse(null));
  }

  // ── Internals ─────────────────────────────────────────────────────────────────────────────

  /** The turno of a valid link that can still be managed, or the one neutral 404. */
  private Appointment manageable(OpenSalon salon, String token) {
    Optional<Appointment> found = links.verify(salon.tenantId(), token);
    Instant now = Instant.now();
    return found
        .filter(
            a ->
                (a.getStatus() == AppointmentStatus.PENDING
                        || a.getStatus() == AppointmentStatus.CONFIRMED)
                    && a.getStartAt().isAfter(now))
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, NOT_FOUND));
  }

  /** A manageable turno that may still be moved: inside the deadline and still on offer. */
  private Appointment movable(OpenSalon salon, String token) {
    Appointment a = manageable(salon, token);
    if (!policy.allowsClientCancellation(a, Instant.now())) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, DEADLINE_PASSED);
    }
    if (!publicBooking.offers(salon, serviceId(a), professionalId(a))) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, RESCHEDULE_NOT_AVAILABLE);
    }
    return a;
  }

  private SlotNoLongerAvailableException lost(
      OpenSalon salon, long serviceId, long professionalId, Instant around, Long exclude) {
    List<PublicBookingDtos.SlotItem> closest =
        publicBooking
            .nearest(salon, serviceId, professionalId, around, ALTERNATIVES, exclude)
            .stream()
            .map(PublicManageService::item)
            .toList();
    return new SlotNoLongerAvailableException(closest);
  }

  private static PublicBookingDtos.SlotItem item(RangeSlot s) {
    return new PublicBookingDtos.SlotItem(
        s.date().toString(),
        s.time().toString(),
        s.startAt().toString(),
        s.professionalId(),
        s.professionalName());
  }

  private PublicBookingDtos.Booked result(OpenSalon salon, Appointment a, String manageUrl) {
    var local = a.getStartAt().atZone(timeProperties.zoneId());
    return new PublicBookingDtos.Booked(
        true,
        a.getStatus().name(),
        salon.businessName(),
        a.getSalonService().getName(),
        a.getProfessional().getDisplayName(),
        local.toLocalDate().toString(),
        local.toLocalTime().toString(),
        a.getStartAt().toString(),
        a.getEndAt().toString(),
        null,
        manageUrl);
  }

  /** Who the notice goes to: the booking's own contact when it was made online. */
  private static BookingContact contactOf(Appointment a) {
    String name = a.getClient() == null ? null : a.getClient().getFullName();
    if (a.getSource() == AppointmentSource.ONLINE) {
      return BookingContact.online(
          name, a.getContactPhone(), a.getContactEmail(), a.isContactWhatsappOptIn());
    }
    return a.getClient() == null
        ? new BookingContact(name, null, null, BookingContact.Basis.NONE)
        : BookingContact.ofClient(a.getClient());
  }

  private static long serviceId(Appointment a) {
    return a.getSalonService().getId();
  }

  private static long professionalId(Appointment a) {
    return a.getProfessional().getId();
  }

  private Optional<String> slug(long tenantId) {
    return settingsRepository
        .findByTenantId(tenantId)
        .map(BookingSettings::getSlug)
        .filter(s -> s != null && !s.isBlank());
  }

  private BookingSettings settings(long tenantId) {
    return settingsRepository
        .findByTenantId(tenantId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, NOT_FOUND));
  }

  private static String blankToNull(String v) {
    return v == null || v.isBlank() ? null : v.trim();
  }
}
