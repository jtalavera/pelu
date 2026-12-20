package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import java.time.Duration;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * RSV-02 criterio 8: the salon's own deadline («Horas límite para cancelar o reprogramar sola»)
 * decides whether a client may still cancel a turno, for EVERY turno of the salon. A salon that has
 * not configured the online booking yet falls back to the platform deadline {@code
 * app.femme.whatsapp.cancellation-deadline-hours} (default 0: any turno that has not started).
 */
@Component
public class DeadlineCancellationPolicy implements CancellationPolicy {

  private final BookingSettingsRepository settings;
  private final Duration platformDeadline;

  public DeadlineCancellationPolicy(
      BookingSettingsRepository settings,
      @Value("${app.femme.whatsapp.cancellation-deadline-hours:0}") int platformDeadlineHours) {
    this.settings = settings;
    this.platformDeadline = Duration.ofHours(platformDeadlineHours);
  }

  @Override
  public boolean allowsClientCancellation(Appointment appointment, Instant now) {
    return appointment.getStartAt().isAfter(now.plus(deadlineOf(appointment)).minusNanos(1));
  }

  @Override
  public Instant clientCancellationDeadline(Appointment appointment) {
    return appointment.getStartAt().minus(deadlineOf(appointment));
  }

  private Duration deadlineOf(Appointment appointment) {
    return settings
        .findByTenantId(appointment.getTenant().getId())
        .map(s -> Duration.ofHours(s.getCancelDeadlineHours()))
        .orElse(platformDeadline);
  }
}
