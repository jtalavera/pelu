package com.cursorpoc.backend.booking;

import java.time.Instant;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * RSV-07: hourly trigger of {@link OnlineRequestExpiry#expireDue}. Gated like the reminder job by
 * {@code app.femme.email.enabled}, so it never polls under {@code e2e}; tests call the service.
 */
@Component
@ConditionalOnProperty(
    name = "app.femme.email.enabled",
    havingValue = "true",
    matchIfMissing = true)
public class OnlineRequestExpiryScheduler {

  private static final long INTERVAL_MILLIS = 60L * 60 * 1000;

  private final OnlineRequestExpiry requests;

  public OnlineRequestExpiryScheduler(OnlineRequestExpiry requests) {
    this.requests = requests;
  }

  @Scheduled(fixedDelay = INTERVAL_MILLIS, initialDelay = 5 * 60 * 1000)
  public void expire() {
    requests.expireDue(Instant.now());
  }
}
