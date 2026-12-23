package com.cursorpoc.backend.testsupport;

import java.time.Instant;
import java.time.ZoneId;

/** Test helper for «later today» in the salon's business zone, not in UTC. */
public final class BusinessDay {

  private BusinessDay() {}

  /**
   * {@code now + seconds}, but never past the last second of the business day of {@code now}.
   *
   * <p>«Today» for the salon is the day in its own zone (Asunción), so «now + 3 minutes» is already
   * tomorrow between 23:57 and 00:00 there. A test that books a turno «today» with a plain {@code
   * Instant.now().plusSeconds(180)} fails every night in that window.
   */
  public static Instant laterToday(Instant now, ZoneId zone, long seconds) {
    Instant endOfDay =
        now.atZone(zone).toLocalDate().plusDays(1).atStartOfDay(zone).toInstant().minusSeconds(1);
    Instant later = now.plusSeconds(seconds);
    return later.isAfter(endOfDay) ? endOfDay : later;
  }
}
