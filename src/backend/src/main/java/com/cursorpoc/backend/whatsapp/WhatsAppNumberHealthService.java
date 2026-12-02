package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.domain.WhatsAppNumberHealth;
import com.cursorpoc.backend.repository.WhatsAppNumberHealthRepository;
import java.time.Instant;
import java.util.Locale;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * HU-WAP-08 (criterio 4): keeps what Meta says about the number — the {@code
 * phone_number_quality_update} webhook carries an {@code event} ({@code FLAGGED}, {@code
 * DOWNGRADE}, {@code UPGRADE}, {@code ONBOARDING}, {@code UNFLAGGED}) and the {@code current_limit}
 * (the messaging tier). A flagged or downgraded number is {@code RED}/{@code YELLOW}, alerts the
 * platform and shows on its screen next to the templates.
 */
@Service
public class WhatsAppNumberHealthService {

  private static final Logger log = LoggerFactory.getLogger(WhatsAppNumberHealthService.class);
  static final String ALERT = "WHATSAPP_NUMBER_QUALITY_LOW";
  private static final Set<String> BAD = Set.of("FLAGGED", "DOWNGRADE");

  private final WhatsAppNumberHealthRepository repository;
  private final PlatformAlertService alerts;

  public WhatsAppNumberHealthService(
      WhatsAppNumberHealthRepository repository, PlatformAlertService alerts) {
    this.repository = repository;
    this.alerts = alerts;
  }

  @Transactional
  public WhatsAppNumberHealth get() {
    return repository
        .findById(WhatsAppNumberHealth.ID)
        .orElseGet(
            () -> {
              WhatsAppNumberHealth h = new WhatsAppNumberHealth();
              return repository.save(h);
            });
  }

  /** Applies one webhook event. Unknown events are only recorded. */
  @Transactional
  public void apply(String event, String currentLimit) {
    String ev = event == null ? "" : event.trim().toUpperCase(Locale.ROOT);
    WhatsAppNumberHealth h = get();
    h.setLastEvent(ev.isEmpty() ? null : ev.substring(0, Math.min(ev.length(), 64)));
    if (currentLimit != null && !currentLimit.isBlank()) {
      String limit = currentLimit.trim();
      h.setMessagingLimit(limit.substring(0, Math.min(limit.length(), 32)));
    }
    if (ev.equals("FLAGGED")) {
      h.setQuality("RED");
    } else if (ev.equals("DOWNGRADE")) {
      h.setQuality("YELLOW");
    } else if (ev.equals("UPGRADE") || ev.equals("UNFLAGGED") || ev.equals("ONBOARDING")) {
      h.setQuality("GREEN");
    }
    h.setUpdatedAt(Instant.now());
    log.info(
        "WHATSAPP number health event={} quality={} limit={}",
        ev,
        h.getQuality(),
        h.getMessagingLimit());
    if (BAD.contains(ev)) {
      alerts.raise(
          ALERT,
          "number",
          "Meta reported "
              + ev
              + " for the number (messaging limit "
              + h.getMessagingLimit()
              + ")");
    } else if (h.getQuality().equals("GREEN")) {
      alerts.resolveAll(ALERT, "number");
    }
  }
}
