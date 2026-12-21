package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import com.cursorpoc.backend.notice.ClientNoticeEmails;
import com.cursorpoc.backend.notice.ClientNoticeRecorder;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.service.AppointmentReminderPersistenceService.ReminderContext;
import com.cursorpoc.backend.whatsapp.WhatsAppReminderNotifier;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.context.MessageSource;

/**
 * Issue #218: unit coverage for the ~24h-ahead appointment reminder job — scheduler behavior isn't
 * something Playwright can trigger, so this is the acceptance-criteria coverage for the time window
 * and failure isolation across a batch. {@link AppointmentReminderPersistenceService}'s own test
 * covers the no-duplicate-sends and client-without-email skip logic, since code review moved that
 * guard logic there (per-appointment transaction scoping — see that class's Javadoc); the
 * reschedule-resets-the-flag decision is exercised in {@link AppointmentServiceTest} instead, since
 * it's {@code AppointmentService#update} that resets it.
 */
@ExtendWith({MockitoExtension.class, OutputCaptureExtension.class})
class AppointmentReminderServiceTest {

  @Mock private AppointmentRepository appointmentRepository;
  @Mock private AppointmentReminderPersistenceService persistenceService;
  @Mock private EmailService emailService;
  @Mock private WhatsAppReminderNotifier whatsApp;

  private MessageSource messageSource;
  private AppointmentReminderService scheduler;

  @BeforeEach
  void setUp() {
    messageSource = mock(MessageSource.class);
    lenient()
        .when(messageSource.getMessage(anyString(), any(), any(Locale.class)))
        .thenReturn("text");
    lenient()
        .when(whatsApp.tryWhatsApp(anyLong(), any()))
        .thenReturn(
            new WhatsAppReminderNotifier.Result(
                WhatsAppReminderNotifier.Outcome.NOT_ELIGIBLE, "TEST"));
    scheduler =
        new AppointmentReminderService(
            appointmentRepository,
            persistenceService,
            new ClientNoticeEmails(
                emailService, org.mockito.Mockito.mock(ClientNoticeRecorder.class)),
            messageSource,
            new FemmeTimeProperties(),
            whatsApp);
  }

  private static Appointment appointmentStub(long id) {
    Appointment a = new Appointment();
    a.setId(id);
    return a;
  }

  private static ReminderContext contextFor(long tenantId, String email) {
    return new ReminderContext(
        tenantId,
        "Demo Salon",
        email,
        "Maria Lopez",
        "Corte",
        "Ana Gomez",
        Instant.now(),
        null,
        false,
        null);
  }

  private static ReminderContext contextWithLink(long tenantId, boolean confirmable) {
    return new ReminderContext(
        tenantId,
        "Demo Salon",
        "cliente@example.com",
        "Maria Lopez",
        "Corte",
        "Ana Gomez",
        Instant.now(),
        "https://app.example.com/r/demo/turno/abc.def",
        confirmable,
        Instant.now().plus(Duration.ofHours(12)));
  }

  @Test
  void sendDueReminders_queriesTheCorrectTimeWindow() {
    when(appointmentRepository.findDueForReminder(any(), any(), any())).thenReturn(List.of());

    Instant before = Instant.now();
    scheduler.sendDueReminders();
    Instant after = Instant.now();

    ArgumentCaptor<Instant> fromCaptor = ArgumentCaptor.forClass(Instant.class);
    ArgumentCaptor<Instant> toCaptor = ArgumentCaptor.forClass(Instant.class);
    verify(appointmentRepository)
        .findDueForReminder(
            eq(List.of(AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED)),
            fromCaptor.capture(),
            toCaptor.capture());

    Instant from = fromCaptor.getValue();
    Instant to = toCaptor.getValue();

    // from ~= now (no lower bound beyond "hasn't started yet" — issue #218 follow-up), to ~= now +
    // 25h, both computed at call time.
    assertThat(from).isBetween(before, after);
    assertThat(to).isBetween(before.plus(Duration.ofHours(25)), after.plus(Duration.ofHours(25)));
    assertThat(Duration.between(from, to)).isEqualTo(Duration.ofHours(25));
  }

  @Test
  void sendDueReminders_sendsReminder_andMarksAppointmentAsReminded() {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(1L)));
    when(persistenceService.resolveReminderContext(1L))
        .thenReturn(contextFor(1L, "cliente@example.com"));

    scheduler.sendDueReminders();

    verify(emailService).sendPlainTextEmail(eq("cliente@example.com"), anyString(), anyString());
    verify(persistenceService).markReminded(eq(1L), any(Instant.class));
  }

  /** HU-104: which text goes out, and that the signed link travels in it. */
  private void assertEmailBodyKey(ReminderContext context, String expectedKey) {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(context.tenantId())));
    when(persistenceService.resolveReminderContext(context.tenantId())).thenReturn(context);

    scheduler.sendDueReminders();

    ArgumentCaptor<Object[]> args = ArgumentCaptor.forClass(Object[].class);
    verify(messageSource).getMessage(eq(expectedKey), args.capture(), any(Locale.class));
    assertThat(args.getValue()[6]).isEqualTo(context.manageUrl());
    verify(emailService).sendPlainTextEmail(eq("cliente@example.com"), anyString(), anyString());
  }

  @Test
  void email_pendingTurnoWithALink_asksTheClientToConfirmWithOneClick() {
    assertEmailBodyKey(contextWithLink(41L, true), "email.appointmentReminder.bodyConfirm");
  }

  @Test
  void email_confirmedTurnoWithALink_offersToSeeMoveOrCancel() {
    assertEmailBodyKey(contextWithLink(42L, false), "email.appointmentReminder.bodyManage");
  }

  private static ReminderContext contextWithDeadline(long tenantId, Instant changeDeadline) {
    return contextWithDeadline(tenantId, Instant.now(), changeDeadline);
  }

  private static ReminderContext contextWithDeadline(
      long tenantId, Instant startAt, Instant changeDeadline) {
    return new ReminderContext(
        tenantId,
        "Demo Salon",
        "cliente@example.com",
        "Maria Lopez",
        "Corte",
        "Ana Gomez",
        startAt,
        "https://app.example.com/r/demo/turno/abc.def",
        false,
        changeDeadline);
  }

  /** The emails that carry the link say until when she can still change or cancel from it. */
  @Test
  void email_withALink_printsTheDeadlineInTheSalonsLocalTimeWithWeekdayDayPartAndHoursBefore() {
    Instant deadline = Instant.parse("2031-03-05T15:00:00Z");
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(44L)));
    when(persistenceService.resolveReminderContext(44L))
        .thenReturn(contextWithDeadline(44L, deadline.plus(Duration.ofHours(12)), deadline));
    when(messageSource.getMessage(
            eq("email.appointmentReminder.dayPart.afternoon"),
            any(Object[].class),
            any(Locale.class)))
        .thenReturn("de la tarde");

    scheduler.sendDueReminders();

    var local = deadline.atZone(new FemmeTimeProperties().zoneId());
    ArgumentCaptor<Object[]> args = ArgumentCaptor.forClass(Object[].class);
    verify(messageSource)
        .getMessage(eq("email.appointmentReminder.deadline"), args.capture(), any(Locale.class));
    assertThat(args.getValue())
        .containsExactly(
            local
                    .getDayOfWeek()
                    .getDisplayName(java.time.format.TextStyle.FULL, Locale.forLanguageTag("es-PY"))
                + " "
                + java.time.format.DateTimeFormatter.ofPattern("dd/MM/yyyy").format(local),
            java.time.format.DateTimeFormatter.ofPattern("HH:mm").format(local),
            "de la tarde",
            12L);
    verify(messageSource, never())
        .getMessage(
            eq("email.appointmentReminder.deadlinePassed"), any(Object[].class), any(Locale.class));
  }

  /** A plazo of 0 hours means «until the turno starts»: no «0 horas antes» sentence. */
  @Test
  void email_withADeadlineAtTheStartOfTheTurno_usesTheAtStartSentence() {
    Instant start = Instant.parse("2031-03-05T15:00:00Z");
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(47L)));
    when(persistenceService.resolveReminderContext(47L))
        .thenReturn(contextWithDeadline(47L, start, start));

    scheduler.sendDueReminders();

    verify(messageSource)
        .getMessage(
            eq("email.appointmentReminder.deadlineAtStart"),
            any(Object[].class),
            any(Locale.class));
    verify(messageSource, never())
        .getMessage(
            eq("email.appointmentReminder.deadline"), any(Object[].class), any(Locale.class));
  }

  @Test
  void dayPartKey_splitsTheClockIntoDawnMorningAfternoonAndNight() {
    assertThat(AppointmentReminderService.dayPartKey(0)).isEqualTo("dawn");
    assertThat(AppointmentReminderService.dayPartKey(2)).isEqualTo("dawn");
    assertThat(AppointmentReminderService.dayPartKey(5)).isEqualTo("dawn");
    assertThat(AppointmentReminderService.dayPartKey(6)).isEqualTo("morning");
    assertThat(AppointmentReminderService.dayPartKey(11)).isEqualTo("morning");
    assertThat(AppointmentReminderService.dayPartKey(12)).isEqualTo("afternoon");
    assertThat(AppointmentReminderService.dayPartKey(18)).isEqualTo("afternoon");
    assertThat(AppointmentReminderService.dayPartKey(19)).isEqualTo("night");
    assertThat(AppointmentReminderService.dayPartKey(23)).isEqualTo("night");
  }

  @Test
  void email_withALinkWhoseDeadlineAlreadyPassed_saysSoInsteadOfAPastDate() {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(45L)));
    when(persistenceService.resolveReminderContext(45L))
        .thenReturn(contextWithDeadline(45L, Instant.parse("2020-01-01T00:00:00Z")));

    scheduler.sendDueReminders();

    verify(messageSource)
        .getMessage(
            eq("email.appointmentReminder.deadlinePassed"), any(Object[].class), any(Locale.class));
    verify(messageSource, never())
        .getMessage(
            eq("email.appointmentReminder.deadline"), any(Object[].class), any(Locale.class));
  }

  @Test
  void email_withoutALink_hasNoDeadlineLine() {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(46L)));
    when(persistenceService.resolveReminderContext(46L))
        .thenReturn(contextFor(46L, "cliente@example.com"));

    scheduler.sendDueReminders();

    verify(messageSource, never())
        .getMessage(
            eq("email.appointmentReminder.deadline"), any(Object[].class), any(Locale.class));
    verify(messageSource, never())
        .getMessage(
            eq("email.appointmentReminder.deadlinePassed"), any(Object[].class), any(Locale.class));
  }

  @Test
  void email_withoutALink_isThePlainReminderItAlwaysWas() {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(43L)));
    when(persistenceService.resolveReminderContext(43L))
        .thenReturn(contextFor(43L, "cliente@example.com"));

    scheduler.sendDueReminders();

    verify(messageSource)
        .getMessage(eq("email.appointmentReminder.body"), any(Object[].class), any(Locale.class));
    verify(messageSource, never())
        .getMessage(
            eq("email.appointmentReminder.bodyConfirm"), any(Object[].class), any(Locale.class));
  }

  @Test
  void sendDueReminders_logsWhyTheReminderIsNotGoingOverWhatsApp(CapturedOutput output) {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(7L)));
    when(whatsApp.tryWhatsApp(eq(7L), any()))
        .thenReturn(
            new WhatsAppReminderNotifier.Result(
                WhatsAppReminderNotifier.Outcome.NOT_ELIGIBLE, "NO_CONSENT"));
    when(persistenceService.resolveReminderContext(7L))
        .thenReturn(contextFor(7L, "cliente@example.com"));

    scheduler.sendDueReminders();

    assertThat(output)
        .contains(
            "Appointment reminder not eligible for WhatsApp appointmentId=7 reason=NO_CONSENT");
    verify(emailService).sendPlainTextEmail(eq("cliente@example.com"), anyString(), anyString());
  }

  @Test
  void sendDueReminders_logsWhenNoReminderGoesOutThisRun(CapturedOutput output) {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(8L)));
    when(whatsApp.tryWhatsApp(eq(8L), any()))
        .thenReturn(
            new WhatsAppReminderNotifier.Result(
                WhatsAppReminderNotifier.Outcome.SKIPPED, "AWAITING_APPROVAL"));

    scheduler.sendDueReminders();

    assertThat(output)
        .contains(
            "Appointment reminder not sent this run appointmentId=8 outcome=SKIPPED"
                + " reason=AWAITING_APPROVAL");
    verify(emailService, never()).sendPlainTextEmail(anyString(), anyString(), anyString());
  }

  @Test
  void sendDueReminders_queuedOverWhatsApp_logsNothingExtra(CapturedOutput output) {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(9L)));
    when(whatsApp.tryWhatsApp(eq(9L), any()))
        .thenReturn(
            new WhatsAppReminderNotifier.Result(WhatsAppReminderNotifier.Outcome.QUEUED, null));

    scheduler.sendDueReminders();

    assertThat(output).doesNotContain("appointmentId=9");
    verify(emailService, never()).sendPlainTextEmail(anyString(), anyString(), anyString());
  }

  /**
   * {@link AppointmentReminderPersistenceService#resolveReminderContext} is what encodes "skip,
   * already reminded" / "skip, no client email" (see its own test) — from the scheduler's point of
   * view both collapse to the same signal: a {@code null} context means nothing to send.
   */
  @Test
  void sendDueReminders_nullContext_skipsWithoutSendingOrThrowing() {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(2L)));
    when(persistenceService.resolveReminderContext(2L)).thenReturn(null);

    assertThatCode(() -> scheduler.sendDueReminders()).doesNotThrowAnyException();

    verify(emailService, never()).sendPlainTextEmail(any(), any(), any());
    verify(persistenceService, never()).markReminded(anyLong(), any());
  }

  /**
   * Code review follow-up: a send failure for one appointment must not propagate out of the batch,
   * must not mark that appointment reminded, and must not stop a later appointment in the same run
   * from being processed and marked — proving the per-appointment transaction scoping in {@link
   * AppointmentReminderPersistenceService} actually isolates each appointment's outcome.
   */
  @Test
  void sendDueReminders_emailSendFailure_isIsolatedPerAppointment_andDoesNotStopTheBatch() {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(10L), appointmentStub(11L)));
    when(persistenceService.resolveReminderContext(10L))
        .thenReturn(contextFor(1L, "fails@example.com"));
    when(persistenceService.resolveReminderContext(11L))
        .thenReturn(contextFor(1L, "ok@example.com"));
    doThrow(new RuntimeException("ACS unreachable"))
        .when(emailService)
        .sendPlainTextEmail(eq("fails@example.com"), anyString(), anyString());

    assertThatCode(() -> scheduler.sendDueReminders()).doesNotThrowAnyException();

    verify(persistenceService, never()).markReminded(eq(10L), any());
    verify(emailService).sendPlainTextEmail(eq("ok@example.com"), anyString(), anyString());
    verify(persistenceService).markReminded(eq(11L), any(Instant.class));
  }

  @Test
  void whatsAppQueued_noEmailIsSent() {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(20L)));
    when(whatsApp.tryWhatsApp(eq(20L), any()))
        .thenReturn(
            new WhatsAppReminderNotifier.Result(WhatsAppReminderNotifier.Outcome.QUEUED, null));

    scheduler.sendDueReminders();

    verify(persistenceService, never()).resolveReminderContext(anyLong());
    verify(emailService, never()).sendPlainTextEmail(any(), any(), any());
  }

  @Test
  void whatsAppDeferredOrSkipped_noEmailAndNothingMarked() {
    when(appointmentRepository.findDueForReminder(any(), any(), any()))
        .thenReturn(List.of(appointmentStub(21L), appointmentStub(22L)));
    when(whatsApp.tryWhatsApp(eq(21L), any()))
        .thenReturn(
            new WhatsAppReminderNotifier.Result(
                WhatsAppReminderNotifier.Outcome.DEFERRED, "QUIET_HOURS"));
    when(whatsApp.tryWhatsApp(eq(22L), any()))
        .thenReturn(
            new WhatsAppReminderNotifier.Result(
                WhatsAppReminderNotifier.Outcome.SKIPPED, "AWAITING_APPROVAL"));

    scheduler.sendDueReminders();

    verify(emailService, never()).sendPlainTextEmail(any(), any(), any());
    verify(persistenceService, never()).markReminded(anyLong(), any());
  }

  @Test
  void simulatedClock_usesTheGivenInstantForTheWindow() {
    when(appointmentRepository.findDueForReminder(any(), any(), any())).thenReturn(List.of());
    Instant fake = Instant.parse("2031-01-01T10:00:00Z");

    scheduler.sendDueReminders(fake);

    verify(appointmentRepository)
        .findDueForReminder(any(), eq(fake), eq(fake.plus(Duration.ofHours(25))));
  }
}
