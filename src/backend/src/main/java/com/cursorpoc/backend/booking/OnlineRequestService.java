package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.domain.WhatsAppMessage;
import com.cursorpoc.backend.domain.enums.AppointmentSource;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.WhatsAppMessageRepository;
import com.cursorpoc.backend.service.AppointmentService;
import com.cursorpoc.backend.web.dto.AppointmentStatusUpdateRequest;
import com.cursorpoc.backend.whatsapp.BookingContact;
import com.cursorpoc.backend.whatsapp.BookingEvent;
import com.cursorpoc.backend.whatsapp.BookingNotifier;
import com.cursorpoc.backend.whatsapp.ManageLinkProvider;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-07: the salon's side of the online requests. The administrator sees the turnos asked for on
 * the public page that wait for an answer, and answers each one: approve (it becomes {@code
 * CONFIRMED}), reject (it is cancelled, a reason is required and stays inside the salon), or
 * propose another time (it stays {@code PENDING}; what the client picks from her link is then
 * confirmed directly). Every answer tells the client through {@link BookingNotifier}, once, and a
 * request that is no longer pending answers {@code 409 REQUEST_NOT_PENDING} (so a double click or a
 * second administrator changes nothing).
 */
@Service
public class OnlineRequestService {

  private static final Logger log = LoggerFactory.getLogger(OnlineRequestService.class);
  static final String NOT_FOUND = "REQUEST_NOT_FOUND";
  static final String NOT_PENDING = "REQUEST_NOT_PENDING";
  static final int REASON_MAX = 200;

  /** What the salon sees of the last notice sent to the client. */
  public record NoticeView(String event, String status, boolean emailFallbackSent) {}

  /** One request (or one turno needing attention). The salon sees the client's phone and note. */
  public record RequestItem(
      long id,
      String status,
      String clientName,
      String clientPhone,
      String serviceName,
      String professionalName,
      String startAt,
      String requestedAt,
      String expiresAt,
      String note,
      boolean proposalSent,
      NoticeView lastNotice) {}

  public record Requests(List<RequestItem> requests, List<RequestItem> attention) {}

  private final AppointmentRepository appointments;
  private final BookingSettingsRepository settingsRepository;
  private final AppointmentService appointmentService;
  private final BookingNotifier notifier;
  private final ManageLinkProvider links;
  private final WhatsAppMessageRepository messages;

  public OnlineRequestService(
      AppointmentRepository appointments,
      BookingSettingsRepository settingsRepository,
      AppointmentService appointmentService,
      BookingNotifier notifier,
      ManageLinkProvider links,
      WhatsAppMessageRepository messages) {
    this.appointments = appointments;
    this.settingsRepository = settingsRepository;
    this.appointmentService = appointmentService;
    this.notifier = notifier;
    this.links = links;
    this.messages = messages;
  }

  // ── Read ──────────────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public Requests list(long tenantId) {
    Instant now = Instant.now();
    int hours = expiryHours(tenantId);
    List<RequestItem> pending =
        online(tenantId, AppointmentStatus.PENDING, now).stream().map(a -> item(a, hours)).toList();
    // A turno whose last notice could not be delivered is one the salon has to call — unless the
    // same notice already reached her by email (the fallback of a WhatsApp that did not arrive).
    List<RequestItem> attention = new ArrayList<>();
    for (AppointmentStatus st : List.of(AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED)) {
      for (Appointment a : online(tenantId, st, now)) {
        RequestItem it = item(a, hours);
        if (it.lastNotice() != null
            && "FAILED".equals(it.lastNotice().status())
            && !it.lastNotice().emailFallbackSent()) {
          attention.add(it);
        }
      }
    }
    return new Requests(pending, attention);
  }

  @Transactional(readOnly = true)
  public long pendingCount(long tenantId) {
    return online(tenantId, AppointmentStatus.PENDING, Instant.now()).size();
  }

  // ── Answer ────────────────────────────────────────────────────────────────────────────────

  @Transactional
  public RequestItem approve(long tenantId, long id) {
    Appointment a = pending(tenantId, id);
    appointmentService.updateStatus(
        tenantId, id, new AppointmentStatusUpdateRequest("CONFIRMED", null));
    clear(a);
    notifyWith(tenantId, a, BookingEvent.CONFIRMED, links.linkSuffix(tenantId, id));
    log.info("BOOKING request approved tenantId={} appointmentId={}", tenantId, id);
    return item(a, expiryHours(tenantId));
  }

  @Transactional
  public RequestItem reject(long tenantId, long id, String reason) {
    String why = reason == null ? "" : reason.trim();
    if (why.isEmpty()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "REASON_REQUIRED");
    }
    if (why.length() > REASON_MAX) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "REASON_TOO_LONG");
    }
    Appointment a = pending(tenantId, id);
    return close(tenantId, a, "REQUEST_REJECTED: " + why);
  }

  /** The salon proposes another time: the turno stays pending, the client picks from her link. */
  @Transactional
  public RequestItem propose(long tenantId, long id) {
    Appointment a = pending(tenantId, id);
    a.setProposalSentAt(Instant.now());
    appointments.saveAndFlush(a);
    notifyWith(tenantId, a, BookingEvent.PROPOSAL, links.linkSuffix(tenantId, id));
    log.info("BOOKING request proposal sent tenantId={} appointmentId={}", tenantId, id);
    return item(a, expiryHours(tenantId));
  }

  /** Closes one expired request on its own transaction; false if it was answered meanwhile. */
  @Transactional
  public boolean expireOne(long tenantId, long id) {
    Appointment a = appointments.findByIdAndTenant_Id(id, tenantId).orElse(null);
    if (a == null
        || a.getSource() != AppointmentSource.ONLINE
        || a.getStatus() != AppointmentStatus.PENDING) {
      return false;
    }
    close(tenantId, a, "REQUEST_EXPIRED");
    return true;
  }

  // ── Internals ─────────────────────────────────────────────────────────────────────────────

  private RequestItem close(long tenantId, Appointment a, String cancelReason) {
    appointmentService.updateStatus(
        tenantId, a.getId(), new AppointmentStatusUpdateRequest("CANCELLED", cancelReason));
    clear(a);
    // A rejected request goes back to the booking page, not to a link of a dead turno.
    notifyWith(
        tenantId,
        a,
        BookingEvent.REJECTED,
        settingsRepository
            .findByTenantId(tenantId)
            .map(BookingSettings::getSlug)
            .filter(s -> s != null && !s.isBlank()));
    log.info(
        "BOOKING request closed tenantId={} appointmentId={} reason={}",
        tenantId,
        a.getId(),
        cancelReason.startsWith("REQUEST_EXPIRED") ? "EXPIRED" : "REJECTED");
    return item(a, expiryHours(tenantId));
  }

  private void clear(Appointment a) {
    a.setProposalSentAt(null);
    a.setRequestedAt(null);
    appointments.save(a);
  }

  private void notifyWith(
      long tenantId, Appointment a, BookingEvent event, Optional<String> suffix) {
    if (suffix.isEmpty()) {
      log.info(
          "BOOKING request notice skipped (no link) tenantId={} appointmentId={}",
          tenantId,
          a.getId());
      return;
    }
    try {
      notifier.notify(tenantId, a.getId(), event, BookingContact.of(a), suffix.get());
    } catch (RuntimeException e) {
      log.error(
          "BOOKING request notice failed tenantId={} appointmentId={} error={}",
          tenantId,
          a.getId(),
          e.toString());
    }
  }

  /** The request, only if it is the caller's own, online and still waiting. */
  private Appointment pending(long tenantId, long id) {
    Appointment a =
        appointments
            .findByIdAndTenant_Id(id, tenantId)
            .filter(x -> x.getSource() == AppointmentSource.ONLINE)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, NOT_FOUND));
    if (a.getStatus() != AppointmentStatus.PENDING) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, NOT_PENDING);
    }
    return a;
  }

  private List<Appointment> online(long tenantId, AppointmentStatus status, Instant now) {
    return appointments.findOnlineByStatus(tenantId, AppointmentSource.ONLINE, status, now);
  }

  private int expiryHours(long tenantId) {
    return settingsRepository
        .findByTenantId(tenantId)
        .map(BookingSettings::getApprovalExpiryHours)
        .orElse(24);
  }

  private RequestItem item(Appointment a, int expiryHours) {
    Instant since = a.getProposalSentAt() != null ? a.getProposalSentAt() : a.getRequestedAt();
    String expires =
        a.getStatus() == AppointmentStatus.PENDING && since != null
            ? since.plus(Duration.ofHours(expiryHours)).toString()
            : null;
    return new RequestItem(
        a.getId(),
        a.getStatus().name(),
        a.getClient() == null ? null : a.getClient().getFullName(),
        a.getContactPhone(),
        a.getSalonService().getName(),
        a.getProfessional().getDisplayName(),
        a.getStartAt().toString(),
        a.getRequestedAt() == null ? null : a.getRequestedAt().toString(),
        expires,
        a.getBookingNote(),
        a.getProposalSentAt() != null,
        lastNotice(a));
  }

  private NoticeView lastNotice(Appointment a) {
    List<WhatsAppMessage> sent =
        messages.findByTenantIdAndAppointmentIdAndPurposeInOrderByIdDesc(
            a.getTenant().getId(), a.getId(), List.of(BookingNotifier.PURPOSE));
    if (sent.isEmpty()) {
      return null;
    }
    WhatsAppMessage m = sent.get(0);
    return new NoticeView(m.getTemplate(), m.getStatus(), m.getFallbackEmailSentAt() != null);
  }
}
