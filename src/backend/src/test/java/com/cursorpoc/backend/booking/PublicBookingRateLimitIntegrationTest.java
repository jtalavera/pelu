package com.cursorpoc.backend.booking;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.cursorpoc.backend.repository.BookingRateEventRepository;
import com.cursorpoc.backend.web.PublicBookingController;
import java.time.Instant;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

/** RSV-03: the public API answers {@code 429 RATE_LIMITED} past the per-IP limit. */
@SpringBootTest(
    properties = {
      "app.femme.booking.rate-limit.per-ip-per-minute=3",
      "app.femme.booking.rate-limit.per-salon-per-minute=100000"
    })
@ActiveProfiles("test")
class PublicBookingRateLimitIntegrationTest {

  @Autowired PublicBookingController controller;
  @Autowired PublicBookingRateLimiter limiter;
  @Autowired BookingRateEventRepository events;

  @BeforeEach
  void clean() {
    events.deleteAll();
  }

  private static MockHttpServletRequest from(String ip) {
    MockHttpServletRequest r = new MockHttpServletRequest();
    r.addHeader("X-Forwarded-For", ip + ", 10.0.0.1");
    return r;
  }

  @Test
  void theFourthRequestInAMinuteFromTheSameIpIsRefused() {
    for (int i = 0; i < 3; i++) {
      assertThat(controller.info("nada", from("203.0.113.9")).getStatusCode().value())
          .isEqualTo(200);
    }
    assertThatThrownBy(() -> controller.info("nada", from("203.0.113.9")))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> {
              assertThat(e.getStatusCode().value()).isEqualTo(429);
              assertThat(e.getReason()).isEqualTo("RATE_LIMITED");
            });
  }

  @Test
  void anotherIpIsNotAffected() {
    for (int i = 0; i < 3; i++) {
      controller.info("nada", from("203.0.113.10"));
    }
    assertThat(controller.info("nada", from("203.0.113.11")).getStatusCode().value())
        .isEqualTo(200);
  }

  @Test
  void theIpIsStoredOnlyAsAHash_andOldRowsArePurged() {
    controller.info("nada", from("203.0.113.12"));

    assertThat(events.findAll())
        .singleElement()
        .satisfies(
            e -> {
              assertThat(e.getKeyHash()).doesNotContain("203.0.113.12").hasSize(64);
              assertThat(e.getScope()).isEqualTo("IP");
            });

    events.save(
        new com.cursorpoc.backend.domain.BookingRateEvent(
            "IP", "old", Instant.now().minusSeconds(26 * 3600)));
    limiter.purge();
    assertThat(events.findAll()).extracting("keyHash").doesNotContain("old");
  }
}
