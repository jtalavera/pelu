package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.whatsapp.BookingNoticeFormatter;
import com.cursorpoc.backend.whatsapp.FallbackEmailSender;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/**
 * RSV-07 (criterios 1 y 8): the email that tells the SALON a request arrived or a client cancelled.
 * It carries only the client's name, the service, the professional and the time — never her phone
 * or her note — and goes to the address the salon chose for notices, or else its contact email. It
 * leaves after the commit of the caller, through the same sender as the WhatsApp email fallback
 * (the platform's email in production, a recorder in e2e), and a failure only gets logged (RT-14).
 */
@Component
public class SalonBookingMailer {

  private static final Logger log = LoggerFactory.getLogger(SalonBookingMailer.class);

  private final BookingSettingsRepository settingsRepository;
  private final BusinessProfileRepository businessProfiles;
  private final FallbackEmailSender email;
  private final FemmeTimeProperties timeProperties;

  public SalonBookingMailer(
      BookingSettingsRepository settingsRepository,
      BusinessProfileRepository businessProfiles,
      FallbackEmailSender email,
      FemmeTimeProperties timeProperties) {
    this.settingsRepository = settingsRepository;
    this.businessProfiles = businessProfiles;
    this.email = email;
    this.timeProperties = timeProperties;
  }

  /** A turno was booked online; {@code needsApproval} says the salon has to answer it. */
  public void requestReceived(Appointment a, boolean needsApproval) {
    String subject =
        needsApproval ? "Nueva solicitud de turno online" : "Nuevo turno reservado online";
    send(a, subject, needsApproval ? "Solicitud pendiente de aprobación" : "Turno confirmado");
  }

  /** The client cancelled her own turno (by her link or by WhatsApp). */
  public void clientCancelled(Appointment a) {
    send(a, "Una clienta canceló su turno", "Turno cancelado por la clienta");
  }

  private void send(Appointment a, String subject, String headline) {
    try {
      long tenantId = a.getTenant().getId();
      String to = recipient(tenantId);
      if (to == null) {
        log.info("BOOKING salon notice skipped (no email) tenantId={}", tenantId);
        return;
      }
      var zone = timeProperties.zoneId();
      String body =
          headline
              + "\n\nClienta: "
              + (a.getClient() == null ? "-" : a.getClient().getFullName())
              + "\nServicio: "
              + a.getSalonService().getName()
              + "\nProfesional: "
              + a.getProfessional().getDisplayName()
              + "\nFecha: "
              + BookingNoticeFormatter.date(a.getStartAt(), zone)
              + "\nHora: "
              + BookingNoticeFormatter.time(a.getStartAt(), zone)
              + "\n\nRevisalo en la sección «Reservas online» de tu panel.";
      afterCommit(
          () -> {
            try {
              email.send(to, subject, body);
            } catch (RuntimeException e) {
              log.error("BOOKING salon notice failed tenantId={} error={}", tenantId, e.toString());
            }
          });
    } catch (RuntimeException e) {
      log.error("BOOKING salon notice failed appointmentId={} error={}", a.getId(), e.toString());
    }
  }

  private String recipient(long tenantId) {
    String chosen =
        settingsRepository.findByTenantId(tenantId).map(s -> s.getNotifyEmail()).orElse(null);
    if (chosen != null && !chosen.isBlank()) {
      return chosen.trim();
    }
    return businessProfiles
        .findByTenantId(tenantId)
        .map(b -> b.getContactEmail())
        .filter(e -> e != null && !e.isBlank())
        .map(String::trim)
        .orElse(null);
  }

  private static void afterCommit(Runnable task) {
    if (TransactionSynchronizationManager.isSynchronizationActive()) {
      TransactionSynchronizationManager.registerSynchronization(
          new TransactionSynchronization() {
            @Override
            public void afterCommit() {
              task.run();
            }
          });
    } else {
      task.run();
    }
  }
}
