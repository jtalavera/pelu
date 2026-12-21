package com.cursorpoc.backend.service;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * Issue #218: periodic trigger of {@link AppointmentReminderService} (hourly by default; the
 * environment can shorten it with {@code app.femme.reminders.interval-ms} / {@code
 * APP_FEMME_REMINDERS_INTERVAL_MS}, e.g. every 2 minutes in dev so a demo shows the reminder
 * arriving). A shorter interval never re-sends: a turno is only picked while its {@code
 * reminderSentAt} is empty. Gated by the same {@code app.femme.email.enabled} flag that governs
 * every other outbound email ({@code application-e2e.properties} sets it to {@code false}): when it
 * is off this bean is not registered, so the job never polls the database under {@code e2e}. The
 * logic itself lives in the service so tests can run it with a simulated clock.
 */
@Component
@ConditionalOnProperty(
    name = "app.femme.email.enabled",
    havingValue = "true",
    matchIfMissing = true)
public class AppointmentReminderScheduler {

  private final AppointmentReminderService reminders;

  public AppointmentReminderScheduler(AppointmentReminderService reminders) {
    this.reminders = reminders;
  }

  @Scheduled(fixedDelayString = "${app.femme.reminders.interval-ms:3600000}") // default: hourly
  public void sendDueReminders() {
    reminders.sendDueReminders();
  }
}
