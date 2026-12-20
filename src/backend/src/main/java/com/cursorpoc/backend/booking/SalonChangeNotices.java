package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.web.dto.AppointmentResponse;
import com.cursorpoc.backend.whatsapp.BookingContact;
import com.cursorpoc.backend.whatsapp.BookingEvent;
import com.cursorpoc.backend.whatsapp.BookingNotifier;
import com.cursorpoc.backend.whatsapp.ManageLinkProvider;
import java.time.Instant;
import java.util.Objects;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * HU-WAP-04 (criterio 10): tells the client when the SALON changes or cancels her turno from the
 * agenda. Whoever answers the salon's edit ({@code AppointmentController}) calls it AFTER the
 * service has committed the change:
 *
 * <ul>
 *   <li>HU-110: a turno the salon BOOKS (the agenda, or the assistant's card) sends the client the
 *       same confirmation, with the link to see, move or cancel it. A client with neither a phone
 *       nor an email, a turno already in the past and a closed turno send nothing.
 *   <li>A new time, another professional or another service sends a fresh confirmation with the new
 *       data and a new management link (the old one stopped working with the change). It reuses the
 *       approved {@code pelu_turno_confirmado} template; an online turno still waiting for the
 *       salon's approval gets the "received" one instead, never a false confirmation.
 *   <li>A cancellation sends the cancelled notice, with the link to book again.
 *   <li>It applies to EVERY turno, booked online or made in the agenda: the client's own phone and
 *       consent, or the online turno's own contact, as for the other notices.
 *   <li>A salon without a booking address has no link for the template's button, so the notice goes
 *       by email, without a link.
 *   <li>Nothing else (notes, a status such as «En curso») tells the client anything.
 *   <li>It is not transactional and never throws: a failed notice is logged and never undoes or
 *       fails the salon's edit (RT-14).
 * </ul>
 */
@Service
public class SalonChangeNotices {

  private static final Logger log = LoggerFactory.getLogger(SalonChangeNotices.class);

  private static final String PENDING = "PENDING";
  private static final String CONFIRMED = "CONFIRMED";
  private static final String CANCELLED = "CANCELLED";
  private static final String ONLINE = "ONLINE";

  private final BookingNotifier notifier;
  private final ManageLinkProvider links;
  private final BookingSettingsRepository settingsRepository;
  private final AppointmentRepository appointments;
  private final TransactionTemplate readTx;

  public SalonChangeNotices(
      BookingNotifier notifier,
      ManageLinkProvider links,
      BookingSettingsRepository settingsRepository,
      AppointmentRepository appointments,
      PlatformTransactionManager txManager) {
    this.notifier = notifier;
    this.links = links;
    this.settingsRepository = settingsRepository;
    this.appointments = appointments;
    this.readTx = new TransactionTemplate(txManager);
    this.readTx.setReadOnly(true);
  }

  /**
   * HU-110: after the salon booked the turno (agenda or assistant), the client gets the
   * confirmation. The reminder that follows ~24 h before still goes out: it is the one that lets
   * her confirm a PENDING turno with one click (HU-104).
   */
  public void afterCreate(long tenantId, AppointmentResponse created) {
    try {
      if (!isOpen(created.status()) || !Instant.parse(created.startAt()).isAfter(Instant.now())) {
        return;
      }
      send(
          tenantId,
          created.id(),
          BookingEvent.CONFIRMED,
          links.linkSuffix(tenantId, created.id()),
          null,
          true);
    } catch (RuntimeException e) {
      failed(tenantId, created.id(), e);
    }
  }

  /** After the salon edited the turno (PUT): a new time, professional or service is announced. */
  public void afterEdit(long tenantId, AppointmentResponse before, AppointmentResponse after) {
    try {
      if (!isOpen(before.status()) || !isOpen(after.status()) || !changed(before, after)) {
        return;
      }
      BookingEvent event =
          ONLINE.equals(after.source()) && PENDING.equals(after.status())
              ? BookingEvent.PENDING
              : BookingEvent.CONFIRMED;
      Optional<String> suffix = links.linkSuffix(tenantId, after.id());
      send(tenantId, after.id(), event, suffix, String.valueOf(Instant.now().toEpochMilli()));
    } catch (RuntimeException e) {
      failed(tenantId, after.id(), e);
    }
  }

  /** After the salon changed the status (PATCH): only a cancellation is announced. */
  public void afterStatusChange(
      long tenantId, AppointmentResponse before, AppointmentResponse after) {
    try {
      if (!isOpen(before.status()) || !CANCELLED.equals(after.status())) {
        return;
      }
      // A cancelled turno has no link of its own: the button takes her back to book again.
      Optional<String> suffix =
          settingsRepository
              .findByTenantId(tenantId)
              .map(BookingSettings::getSlug)
              .filter(s -> s != null && !s.isBlank());
      send(tenantId, after.id(), BookingEvent.CANCELLED, suffix, null);
    } catch (RuntimeException e) {
      failed(tenantId, after.id(), e);
    }
  }

  private void send(
      long tenantId, long id, BookingEvent event, Optional<String> suffix, String revision) {
    send(tenantId, id, event, suffix, revision, false);
  }

  private void send(
      long tenantId,
      long id,
      BookingEvent event,
      Optional<String> suffix,
      String revision,
      boolean requireContact) {
    // Without a booking address there is no link for the template's button: the notice goes by
    // email, without a link (BookingNotifier.REASON_NO_LINK).
    BookingContact contact =
        readTx.execute(
            s ->
                appointments
                    .findByIdAndTenant_Id(id, tenantId)
                    .map(BookingContact::of)
                    .orElse(null));
    if (contact == null) {
      return;
    }
    if (requireContact && isBlank(contact.phone()) && isBlank(contact.email())) {
      // Nobody to write to (a client without phone or email): nothing to try, nothing to log.
      return;
    }
    BookingNotifier.Outcome outcome =
        notifier.notify(tenantId, id, event, contact, suffix.orElse(null), revision);
    log.info(
        "BOOKING salon change notice tenantId={} appointmentId={} event={} channel={} reason={}",
        tenantId,
        id,
        event,
        outcome.channel(),
        outcome.reason());
  }

  private static boolean isBlank(String v) {
    return v == null || v.isBlank();
  }

  private static boolean isOpen(String status) {
    return PENDING.equals(status) || CONFIRMED.equals(status);
  }

  private static boolean changed(AppointmentResponse a, AppointmentResponse b) {
    return !Objects.equals(a.startAt(), b.startAt())
        || a.professionalId() != b.professionalId()
        || a.serviceId() != b.serviceId();
  }

  private static void failed(long tenantId, long id, RuntimeException e) {
    log.error(
        "BOOKING salon change notice failed tenantId={} appointmentId={} error={}",
        tenantId,
        id,
        e.toString());
  }
}
