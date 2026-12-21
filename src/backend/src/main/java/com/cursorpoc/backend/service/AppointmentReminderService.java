package com.cursorpoc.backend.service;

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
import java.time.format.DateTimeFormatter;
import java.time.format.TextStyle;
import java.util.List;
import java.util.Locale;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.MessageSource;
import org.springframework.stereotype.Service;

/**
 * Issue #218 / HU-WAP-05: the reminder logic (run hourly by {@link AppointmentReminderScheduler})
 * that sends clients a reminder for their upcoming appointment.
 *
 * <p><b>Time window</b>: on every run, picks up every not-yet-reminded appointment whose {@code
 * startAt} is still in the future but no more than {@link #MAX_LEAD_TIME} (25h) away. For an
 * appointment booked well in advance, the first tick to see it inside that 25h ceiling is the one
 * close to the nominal "~24h before" mark, so the common case still reads as a day-ahead reminder.
 * <b>Issue #218 follow-up (same-day / last-minute bookings, and a startup catch-up sweep)</b>:
 * there's deliberately no lower bound on how soon the appointment is — a same-day booking made with
 * only a few hours' notice, or one that missed its nominal window entirely because the process was
 * down when it should have been picked up, both still match (as long as the appointment hasn't
 * started yet) and get reminded on the very next tick rather than never. That "next tick" also
 * includes the first one after a restart, which is what turns this into a startup catch-up sweep
 * for anything that fell through during the downtime — no separate backfill job needed. Correctness
 * (no duplicate sends) comes entirely from {@code reminder_sent_at}: {@link
 * AppointmentRepository#findDueForReminder} only returns appointments where it's still {@code
 * null}, so revisiting an appointment already reminded is always a no-op regardless of how many
 * ticks pass.
 *
 * <p><b>Reschedule handling</b>: {@code reminder_sent_at} means "a reminder was sent for THIS
 * {@code startAt}", not "ever sent for this appointment id". {@link AppointmentService#update}
 * resets it to {@code null} whenever {@code startAt} actually changes, so a rescheduled appointment
 * is treated as needing a brand-new reminder for its new time — the old reminder described a slot
 * that no longer exists, so re-sending for the new one is the correct behavior rather than a bug to
 * guard against. A cancelled appointment simply stops matching {@link #REMINDABLE_STATUSES} and is
 * never revisited.
 *
 * <p><b>Per-appointment transaction scoping</b>: the DB read (is this appointment still due?) and
 * the DB write (mark it reminded) for a single appointment are each their own short transaction,
 * via {@link AppointmentReminderPersistenceService} — never the whole batch. See that class's
 * Javadoc: this is what makes a crash/restart mid-run leave every appointment already reminded
 * earlier in the same run durably marked, instead of rolling all of them back together with
 * whichever appointment was in flight.
 *
 * <p><b>WhatsApp (HU-WAP-05)</b>: each due turno is first offered to {@link
 * WhatsAppReminderNotifier}; only when it says the turno is not eligible does the email go out.
 *
 * <p><b>e2e / disabled email</b>: gated by the same {@code app.femme.email.enabled} flag that
 * already governs every other outbound email in this app ({@code application-e2e.properties} sets
 * it to {@code false}) — when it's off, this bean isn't even registered, so the job never runs and
 * never polls the database under {@code e2e}.
 */
@Service
public class AppointmentReminderService {

  private static final Logger log = LoggerFactory.getLogger(AppointmentReminderService.class);

  /**
   * Appointments stop being considered once they're more than this far ahead of "now" — no lower
   * bound, so same-day bookings and anything a downtime window caused to be missed still match as
   * long as they haven't started yet.
   */
  static final Duration MAX_LEAD_TIME = Duration.ofHours(25);

  private static final List<AppointmentStatus> REMINDABLE_STATUSES =
      List.of(AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED);

  /** Appointment reminders are always sent in Spanish, same as the other SIFEN client emails. */
  private static final Locale REMINDER_LOCALE = Locale.forLanguageTag("es-PY");

  private static final DateTimeFormatter DATE_FORMAT = DateTimeFormatter.ofPattern("dd/MM/yyyy");
  private static final DateTimeFormatter TIME_FORMAT = DateTimeFormatter.ofPattern("HH:mm");

  private final AppointmentRepository appointmentRepository;
  private final AppointmentReminderPersistenceService persistenceService;
  private final ClientNoticeEmails clientEmails;
  private final MessageSource messageSource;
  private final FemmeTimeProperties timeProperties;
  private final WhatsAppReminderNotifier whatsAppNotifier;

  public AppointmentReminderService(
      AppointmentRepository appointmentRepository,
      AppointmentReminderPersistenceService persistenceService,
      ClientNoticeEmails clientEmails,
      MessageSource messageSource,
      FemmeTimeProperties timeProperties,
      WhatsAppReminderNotifier whatsAppNotifier) {
    this.appointmentRepository = appointmentRepository;
    this.persistenceService = persistenceService;
    this.clientEmails = clientEmails;
    this.messageSource = messageSource;
    this.timeProperties = timeProperties;
    this.whatsAppNotifier = whatsAppNotifier;
  }

  public void sendDueReminders() {
    sendDueReminders(Instant.now());
  }

  /** {@code now} is a parameter so tests can simulate the passing of time. */
  public void sendDueReminders(Instant now) {
    Instant deadline = now.plus(MAX_LEAD_TIME);

    List<Long> dueAppointmentIds =
        appointmentRepository.findDueForReminder(REMINDABLE_STATUSES, now, deadline).stream()
            .map(Appointment::getId)
            .toList();

    for (Long appointmentId : dueAppointmentIds) {
      try {
        sendReminder(appointmentId, now);
      } catch (Exception ex) {
        log.error("Appointment reminder failed appointmentId={}", appointmentId, ex);
      }
    }
  }

  /**
   * The sentence of the emails that carry her link which says until when she can still cancel or
   * move the turno from it (the salon's «Plazo para cancelar o reprogramar»), or that it has
   * passed. Empty when the email has no link.
   */
  private String deadlineLine(ReminderContext context, Instant now) {
    if (context.manageUrl() == null || context.changeDeadline() == null) {
      return "";
    }
    if (context.changeDeadline().isBefore(now)) {
      return messageSource.getMessage(
          "email.appointmentReminder.deadlinePassed", new Object[] {}, REMINDER_LOCALE);
    }
    // HU-116: «02:00» alone reads like a typo for a turno in the afternoon, so the sentence also
    // names the weekday, the part of the day and how long before the turno the deadline falls.
    var local = context.changeDeadline().atZone(timeProperties.zoneId());
    String day =
        local.getDayOfWeek().getDisplayName(TextStyle.FULL, REMINDER_LOCALE)
            + " "
            + DATE_FORMAT.format(local);
    String dayPart =
        messageSource.getMessage(
            "email.appointmentReminder.dayPart." + dayPartKey(local.getHour()),
            new Object[] {},
            REMINDER_LOCALE);
    long hoursBefore =
        Math.max(0, Duration.between(context.changeDeadline(), context.startAt()).toHours());
    if (hoursBefore == 0) {
      return messageSource.getMessage(
          "email.appointmentReminder.deadlineAtStart",
          new Object[] {day, TIME_FORMAT.format(local), dayPart},
          REMINDER_LOCALE);
    }
    return messageSource.getMessage(
        "email.appointmentReminder.deadline",
        new Object[] {day, TIME_FORMAT.format(local), dayPart, hoursBefore},
        REMINDER_LOCALE);
  }

  /**
   * The part of the day a 24-hour clock hour belongs to (so «02:00» is read as the small hours).
   */
  static String dayPartKey(int hour) {
    if (hour < 6) {
      return "dawn";
    }
    if (hour < 12) {
      return "morning";
    }
    return hour < 19 ? "afternoon" : "night";
  }

  private void sendReminder(long appointmentId, Instant now) {
    // HU-WAP-05: WhatsApp first; the email below is the path for everyone else (never both).
    WhatsAppReminderNotifier.Result wa = whatsAppNotifier.tryWhatsApp(appointmentId, now);
    if (wa.outcome() != WhatsAppReminderNotifier.Outcome.NOT_ELIGIBLE) {
      if (wa.outcome() != WhatsAppReminderNotifier.Outcome.QUEUED) {
        log.info(
            "Appointment reminder not sent this run appointmentId={} outcome={} reason={}",
            appointmentId,
            wa.outcome(),
            wa.reason());
      }
      return;
    }
    // Why the reminder is not going over WhatsApp (NO_CONSENT, REMINDERS_DISABLED, ...), so a
    // reminder that arrives by email can be explained from the log alone.
    log.info(
        "Appointment reminder not eligible for WhatsApp appointmentId={} reason={}; trying email",
        appointmentId,
        wa.reason());
    ReminderContext context = persistenceService.resolveReminderContext(appointmentId);
    if (context == null) {
      // Nothing to send — already logged (skip reason) by resolveReminderContext, or the
      // appointment no longer exists.
      return;
    }

    try {
      var localStartAt = context.startAt().atZone(timeProperties.zoneId());
      String subject =
          messageSource.getMessage(
              "email.appointmentReminder.subject",
              new Object[] {context.tenantName()},
              REMINDER_LOCALE);
      // HU-104: with the signed link of the turno the email lets her confirm it (a PENDING turno)
      // or see, move or cancel it; without a link it is the plain reminder it always was.
      String bodyKey =
          context.manageUrl() == null
              ? "email.appointmentReminder.body"
              : context.confirmable()
                  ? "email.appointmentReminder.bodyConfirm"
                  : "email.appointmentReminder.bodyManage";
      String body =
          messageSource.getMessage(
              bodyKey,
              new Object[] {
                context.clientName(),
                context.tenantName(),
                DATE_FORMAT.format(localStartAt),
                TIME_FORMAT.format(localStartAt),
                context.serviceName(),
                context.professionalName(),
                context.manageUrl(),
                deadlineLine(context, now)
              },
              REMINDER_LOCALE);

      clientEmails.sendPlain(
          ClientNoticeRecorder.Context.reminder(context.tenantId(), appointmentId),
          context.clientEmail(),
          subject,
          body);
      persistenceService.markReminded(appointmentId, Instant.now());
      log.info(
          "Appointment reminder sent tenantId={} appointmentId={} to={}",
          context.tenantId(),
          appointmentId,
          context.clientEmail());
    } catch (Exception ex) {
      log.error(
          "Appointment reminder send failed tenantId={} appointmentId={}",
          context.tenantId(),
          appointmentId,
          ex);
    }
  }
}
