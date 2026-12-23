package com.cursorpoc.backend.testsupport;

import static org.assertj.core.api.Assertions.assertThat;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import org.junit.jupiter.api.Test;

class BusinessDayTest {

  private static final ZoneId ASUNCION = ZoneId.of("America/Asuncion");

  private static Instant at(String localDateTime) {
    return java.time.LocalDateTime.parse(localDateTime).atZone(ASUNCION).toInstant();
  }

  @Test
  void midday_isJustNowPlusTheSeconds() {
    Instant now = at("2026-12-22T12:00:00");
    assertThat(BusinessDay.laterToday(now, ASUNCION, 180)).isEqualTo(now.plusSeconds(180));
  }

  @Test
  void threeMinutesBeforeMidnightInAsuncion_staysInTheSameBusinessDay() {
    // 02:57 UTC of the 23rd is 23:57 of the 22nd in Asunción: now + 180 s would be the 23rd.
    Instant now = Instant.parse("2026-12-23T02:57:30Z");
    Instant later = BusinessDay.laterToday(now, ASUNCION, 180);
    assertThat(later.atZone(ASUNCION).toLocalDate()).isEqualTo(LocalDate.of(2026, 12, 22));
    assertThat(later).isAfter(now);
    assertThat(now.plusSeconds(180).atZone(ASUNCION).toLocalDate())
        .as("what the old code did")
        .isEqualTo(LocalDate.of(2026, 12, 23));
  }

  @Test
  void justAfterMidnight_isTheNewDayAndNeedsNoClamp() {
    Instant now = at("2026-12-23T00:01:00");
    assertThat(BusinessDay.laterToday(now, ASUNCION, 180)).isEqualTo(now.plusSeconds(180));
  }
}
