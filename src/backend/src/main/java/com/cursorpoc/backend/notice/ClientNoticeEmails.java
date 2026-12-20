package com.cursorpoc.backend.notice;

import com.cursorpoc.backend.domain.ClientNoticeLog;
import com.cursorpoc.backend.service.EmailService;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-106: the way every email TO A CLIENT goes out. It sends through {@link EmailService} exactly
 * as before (same exceptions, same dev/e2e logging) and leaves one row in the notices log: SENT,
 * NOT_SENT (the email channel is off) or FAILED with an error code. Emails to the salon's own staff
 * (activation, password reset) and the booking access code are not client notices and do not use
 * it.
 */
@Component
public class ClientNoticeEmails {

  private final EmailService emailService;
  private final ClientNoticeRecorder recorder;

  public ClientNoticeEmails(EmailService emailService, ClientNoticeRecorder recorder) {
    this.emailService = emailService;
    this.recorder = recorder;
  }

  public void sendPlain(
      ClientNoticeRecorder.Context ctx, String toEmail, String subject, String body) {
    try {
      emailService.sendPlainTextEmail(toEmail, subject, body);
    } catch (RuntimeException e) {
      recorder.record(ctx, toEmail, subject, ClientNoticeLog.FAILED, errorCode(e));
      throw e;
    }
    recorder.record(ctx, toEmail, subject, okStatus(), null);
  }

  public void sendPdf(
      ClientNoticeRecorder.Context ctx,
      String toEmail,
      String subject,
      String body,
      String filename,
      byte[] bytes) {
    try {
      emailService.sendPdfAttachment(toEmail, subject, body, filename, bytes);
    } catch (RuntimeException e) {
      recorder.record(ctx, toEmail, subject, ClientNoticeLog.FAILED, errorCode(e));
      throw e;
    }
    recorder.record(ctx, toEmail, subject, okStatus(), null);
  }

  private String okStatus() {
    return emailService.isDeliveryEnabled() ? ClientNoticeLog.SENT : ClientNoticeLog.NOT_SENT;
  }

  private static String errorCode(RuntimeException e) {
    if (e instanceof ResponseStatusException rse && rse.getReason() != null) {
      return rse.getReason();
    }
    return e.getClass().getSimpleName();
  }
}
