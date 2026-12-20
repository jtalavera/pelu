package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.booking.PublicBookingResolver.OpenSalon;
import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.notice.ClientNoticeEmails;
import com.cursorpoc.backend.notice.ClientNoticeRecorder;
import com.cursorpoc.backend.whatsapp.BookingContact;
import com.cursorpoc.backend.whatsapp.BookingEvent;
import com.cursorpoc.backend.whatsapp.BookingNoticeFormatter;
import com.cursorpoc.backend.whatsapp.BookingNotifier;
import com.cursorpoc.backend.whatsapp.ManageLinkProvider;
import com.cursorpoc.backend.whatsapp.WhatsAppTemplateVariables;
import java.util.Optional;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * RSV-05 (criterio 12): the message that tells the person her booking was received. With a
 * management link (A5) it goes through {@link BookingNotifier} — WhatsApp with the confirmation or
 * pending template when she gave consent, the salon's email fallback otherwise. Until A5 there is
 * no link, and the templates have a link button, so then the notice is a plain email (if she gave
 * one) sent after the commit; without email she only has the confirmation screen. A failed notice
 * never undoes the booking (RT-14).
 */
@Component
public class OnlineBookingNotices {

  private static final Logger log = LoggerFactory.getLogger(OnlineBookingNotices.class);

  private final ManageLinkProvider links;
  private final BookingNotifier notifier;
  private final ClientNoticeEmails email;
  private final FemmeTimeProperties timeProperties;

  public OnlineBookingNotices(
      ManageLinkProvider links,
      BookingNotifier notifier,
      ClientNoticeEmails email,
      FemmeTimeProperties timeProperties) {
    this.links = links;
    this.notifier = notifier;
    this.email = email;
    this.timeProperties = timeProperties;
  }

  /** Call inside the booking transaction, after the turno is saved. */
  public void send(OpenSalon salon, Appointment appt, String fullName, boolean whatsappOptIn) {
    BookingEvent event =
        appt.getStatus() == AppointmentStatus.PENDING
            ? BookingEvent.PENDING
            : BookingEvent.CONFIRMED;
    try {
      Optional<String> link = links.linkSuffix(salon.tenantId(), appt.getId());
      if (link.isPresent()) {
        notifier.notify(
            salon.tenantId(),
            appt.getId(),
            event,
            BookingContact.online(
                fullName, appt.getContactPhone(), appt.getContactEmail(), whatsappOptIn),
            link.get());
        return;
      }
      if (appt.getContactEmail() != null) {
        emailAfterCommit(salon, appt, fullName, event);
      }
    } catch (RuntimeException e) {
      log.error(
          "BOOKING notice failed tenantId={} appointmentId={} error={}",
          salon.tenantId(),
          appt.getId(),
          e.toString());
    }
  }

  private void emailAfterCommit(
      OpenSalon salon, Appointment appt, String fullName, BookingEvent event) {
    String to = appt.getContactEmail();
    String subject =
        event == BookingEvent.PENDING
            ? "Recibimos tu solicitud de turno"
            : "Tu turno está confirmado";
    var zone = timeProperties.zoneId();
    String what =
        appt.getSalonService().getName()
            + ", el "
            + BookingNoticeFormatter.date(appt.getStartAt(), zone)
            + " a las "
            + BookingNoticeFormatter.time(appt.getStartAt(), zone);
    String body =
        event == BookingEvent.PENDING
            ? "Hola "
                + WhatsAppTemplateVariables.firstName(fullName)
                + ", recibimos tu solicitud de turno en "
                + salon.businessName()
                + ": "
                + what
                + ". El salón la va a confirmar y te avisamos por este medio."
            : "Hola "
                + WhatsAppTemplateVariables.firstName(fullName)
                + ", tu turno en "
                + salon.businessName()
                + " está confirmado: "
                + what
                + " con "
                + appt.getProfessional().getDisplayName()
                + ".";
    Runnable send =
        () -> {
          try {
            email.sendPlain(
                ClientNoticeRecorder.Context.booking(salon.tenantId(), appt.getId()),
                to,
                subject,
                body);
          } catch (RuntimeException e) {
            log.error(
                "BOOKING notice email failed tenantId={} error={}", salon.tenantId(), e.toString());
          }
        };
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              send.run();
            }
          });
    } else {
      send.run();
    }
  }
}
