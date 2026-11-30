package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.domain.BookingRateEvent;
import com.cursorpoc.backend.repository.BookingRateEventRepository;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.time.Instant;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Per-IP and per-salon rate limit of the public booking API, kept in the database so every instance
 * counts together. The IP is stored only as a keyed hash, never in clear (RT-07). The IP comes from
 * the first {@code X-Forwarded-For} entry (Azure's proxy sets it); a caller can fake it, which is
 * why the per-salon cap also exists. Over the limit: {@code 429 RATE_LIMITED}.
 */
@Component
public class PublicBookingRateLimiter {

  private static final Logger log = LoggerFactory.getLogger(PublicBookingRateLimiter.class);
  private static final Duration WINDOW = Duration.ofMinutes(1);

  private final BookingRateEventRepository events;
  private final BookingHasher hasher;
  private final int perIpPerMinute;
  private final int perSalonPerMinute;

  public PublicBookingRateLimiter(
      BookingRateEventRepository events,
      BookingHasher hasher,
      @Value("${app.femme.booking.rate-limit.per-ip-per-minute:60}") int perIpPerMinute,
      @Value("${app.femme.booking.rate-limit.per-salon-per-minute:600}") int perSalonPerMinute) {
    this.events = events;
    this.hasher = hasher;
    this.perIpPerMinute = perIpPerMinute;
    this.perSalonPerMinute = perSalonPerMinute;
  }

  /** Counts one request of the caller; throws {@code 429 RATE_LIMITED} when over the IP limit. */
  @Transactional
  public void checkIp(HttpServletRequest request) {
    count("IP", hash(clientIp(request)), perIpPerMinute);
  }

  /** Counts one request against the salon's own cap. */
  @Transactional
  public void checkSalon(long tenantId) {
    count("SALON", hash("salon:" + tenantId), perSalonPerMinute);
  }

  /**
   * Counts one event of an arbitrary key (for example the IP hourly cap of the verification codes);
   * throws {@code 429 RATE_LIMITED} past {@code limit} inside {@code window}.
   */
  @Transactional
  public void check(String scope, String rawKey, int limit, Duration window) {
    count(scope, hash(rawKey), limit, window);
  }

  private void count(String scope, String keyHash, int limit) {
    count(scope, keyHash, limit, WINDOW);
  }

  private void count(String scope, String keyHash, int limit, Duration window) {
    Instant now = Instant.now();
    if (events.countSince(scope, keyHash, now.minus(window)) >= limit) {
      log.warn("Public booking rate limit hit scope={}", scope);
      throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED");
    }
    events.save(new BookingRateEvent(scope, keyHash, now));
  }

  @Scheduled(fixedDelay = 600_000L, initialDelay = 600_000L)
  @Transactional
  public void purge() {
    events.deleteOlderThan(Instant.now().minus(Duration.ofHours(25)));
  }

  public static String clientIp(HttpServletRequest request) {
    String forwarded = request.getHeader("X-Forwarded-For");
    if (forwarded != null && !forwarded.isBlank()) {
      String first = forwarded.split(",")[0].trim();
      if (!first.isEmpty()) {
        return first;
      }
    }
    return request.getRemoteAddr() == null ? "unknown" : request.getRemoteAddr();
  }

  private String hash(String value) {
    return hasher.hash("rate", value);
  }
}
