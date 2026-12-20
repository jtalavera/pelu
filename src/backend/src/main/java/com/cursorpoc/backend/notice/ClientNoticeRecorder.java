package com.cursorpoc.backend.notice;

import com.cursorpoc.backend.domain.ClientNoticeLog;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.ClientNoticeLogRepository;
import com.cursorpoc.backend.repository.InvoiceRepository;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.annotation.Transactional;

/**
 * HU-106: writes one row of {@link ClientNoticeLog} per e-mail attempt to a client. It runs in its
 * own transaction (the callers are often read-only or already committed) and <b>never throws</b>: a
 * failing log must not turn a sent email into an error, nor hide a real send failure.
 */
@Component
public class ClientNoticeRecorder {

  private static final Logger log = LoggerFactory.getLogger(ClientNoticeRecorder.class);

  private final ClientNoticeLogRepository logs;
  private final AppointmentRepository appointments;
  private final InvoiceRepository invoices;

  public ClientNoticeRecorder(
      ClientNoticeLogRepository logs,
      AppointmentRepository appointments,
      InvoiceRepository invoices) {
    this.logs = logs;
    this.appointments = appointments;
    this.invoices = invoices;
  }

  /** What an email is about: the salon, why it goes out and which turno / comprobante it is for. */
  public record Context(
      long tenantId, String purpose, Long clientId, Long appointmentId, Long invoiceId) {

    public static Context reminder(long tenantId, long appointmentId) {
      return new Context(tenantId, ClientNoticeLog.PURPOSE_REMINDER, null, appointmentId, null);
    }

    public static Context booking(long tenantId, long appointmentId) {
      return new Context(tenantId, ClientNoticeLog.PURPOSE_BOOKING, null, appointmentId, null);
    }

    public static Context invoice(long tenantId, long invoiceId) {
      return new Context(tenantId, ClientNoticeLog.PURPOSE_INVOICE, null, null, invoiceId);
    }

    public static Context invoiceCancellation(long tenantId, long invoiceId) {
      return new Context(
          tenantId, ClientNoticeLog.PURPOSE_INVOICE_CANCELLATION, null, null, invoiceId);
    }
  }

  @Transactional(propagation = Propagation.REQUIRES_NEW)
  public void record(Context ctx, String recipient, String subject, String status, String error) {
    try {
      ClientNoticeLog row = new ClientNoticeLog();
      row.setTenantId(ctx.tenantId());
      row.setPurpose(ctx.purpose());
      row.setRecipient(cut(recipient, 320));
      row.setSubject(cut(subject, 300));
      row.setStatus(status);
      row.setErrorCode(cut(error, 64));
      row.setAppointmentId(ctx.appointmentId());
      row.setInvoiceId(ctx.invoiceId());
      row.setClientId(ctx.clientId() != null ? ctx.clientId() : resolveClientId(ctx));
      row.setCreatedAt(Instant.now());
      logs.save(row);
    } catch (RuntimeException e) {
      log.warn(
          "NOTICE log not written tenantId={} purpose={} error={}",
          ctx.tenantId(),
          ctx.purpose(),
          e.toString());
    }
  }

  /** The client of the turno (or of the comprobante) the email is about, when it has one. */
  private Long resolveClientId(Context ctx) {
    if (ctx.appointmentId() != null) {
      return appointments
          .findById(ctx.appointmentId())
          .map(a -> a.getClient() == null ? null : a.getClient().getId())
          .orElse(null);
    }
    if (ctx.invoiceId() != null) {
      return invoices
          .findById(ctx.invoiceId())
          .map(i -> i.getClient() == null ? null : i.getClient().getId())
          .orElse(null);
    }
    return null;
  }

  private static String cut(String s, int max) {
    if (s == null) {
      return null;
    }
    return s.length() <= max ? s : s.substring(0, max);
  }
}
