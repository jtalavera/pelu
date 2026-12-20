package com.cursorpoc.backend.notice;

import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.ArgumentMatchers.isNull;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.domain.ClientNoticeLog;
import com.cursorpoc.backend.service.EmailService;
import org.junit.jupiter.api.Test;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** HU-106: every email to a client leaves exactly one row, and the send itself is untouched. */
class ClientNoticeEmailsTest {

  private final EmailService email = mock(EmailService.class);
  private final ClientNoticeRecorder recorder = mock(ClientNoticeRecorder.class);
  private final ClientNoticeEmails emails = new ClientNoticeEmails(email, recorder);
  private final ClientNoticeRecorder.Context ctx = ClientNoticeRecorder.Context.reminder(7L, 99L);

  @Test
  void aSendThatLeavesTheServerIsLoggedAsSent() {
    when(email.isDeliveryEnabled()).thenReturn(true);
    emails.sendPlain(ctx, "a@example.com", "Asunto", "Cuerpo");
    verify(email).sendPlainTextEmail("a@example.com", "Asunto", "Cuerpo");
    verify(recorder).record(ctx, "a@example.com", "Asunto", ClientNoticeLog.SENT, null);
  }

  @Test
  void withTheEmailChannelOffItIsLoggedAsNotSent_notAsSent() {
    when(email.isDeliveryEnabled()).thenReturn(false);
    emails.sendPlain(ctx, "a@example.com", "Asunto", "Cuerpo");
    verify(recorder).record(ctx, "a@example.com", "Asunto", ClientNoticeLog.NOT_SENT, null);
  }

  @Test
  void aFailedSendIsLoggedWithItsCode_andTheErrorStillReachesTheCaller() {
    doThrow(new ResponseStatusException(HttpStatus.INTERNAL_SERVER_ERROR, "EMAIL_SEND_FAILED"))
        .when(email)
        .sendPlainTextEmail(any(), any(), any());
    assertThatThrownBy(() -> emails.sendPlain(ctx, "a@example.com", "Asunto", "Cuerpo"))
        .isInstanceOf(ResponseStatusException.class);
    verify(recorder)
        .record(ctx, "a@example.com", "Asunto", ClientNoticeLog.FAILED, "EMAIL_SEND_FAILED");
  }

  @Test
  void aPdfEmailIsLoggedTheSameWay_andNeverStoresTheBody() {
    when(email.isDeliveryEnabled()).thenReturn(true);
    var inv = ClientNoticeRecorder.Context.invoice(7L, 5L);
    emails.sendPdf(inv, "c@example.com", "Factura 1", "Cuerpo secreto", "f.pdf", new byte[] {1});
    verify(email)
        .sendPdfAttachment(eq("c@example.com"), eq("Factura 1"), any(), eq("f.pdf"), any());
    verify(recorder).record(inv, "c@example.com", "Factura 1", ClientNoticeLog.SENT, null);
    verify(recorder, org.mockito.Mockito.never())
        .record(any(), any(), eq("Cuerpo secreto"), any(), isNull());
  }
}
