package com.cursorpoc.backend.booking;

import com.cursorpoc.backend.domain.BookingRateEvent;
import com.cursorpoc.backend.repository.BookingRateEventRepository;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.time.Instant;
import java.util.HexFormat;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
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
  private final BookingConfig config;
  private final int perIpPerMinute;
  private final int perSalonPerMinute;

  public PublicBookingRateLimiter(
      BookingRateEventRepository events,
      BookingConfig config,
      @Value("${app.femme.booking.rate-limit.per-ip-per-minute:60}") int perIpPerMinute,
      @Value("${app.femme.booking.rate-limit.per-salon-per-minute:600}") int perSalonPerMinute) {
    this.events = events;
    this.config = config;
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

  private void count(String scope, String keyHash, int limit) {
    Instant now = Instant.now();
    if (events.countSince(scope, keyHash, now.minus(WINDOW)) >= limit) {
      log.warn("Public booking rate limit hit scope={}", scope);
      throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "RATE_LIMITED");
    }
    events.save(new BookingRateEvent(scope, keyHash, now));
  }

  @Scheduled(fixedDelay = 600_000L, initialDelay = 600_000L)
  @Transactional
  public void purge() {
    events.deleteOlderThan(Instant.now().minus(Duration.ofHours(1)));
  }

  static String clientIp(HttpServletRequest request) {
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
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      // Without the server secret (a salon cannot be open then) fall back to a fixed key: the
      // limiter must never answer differently, or it would reveal the configuration (RT-01).
      String key = config.isConfigured() ? config.tokenSecret() : "femme-booking-rate-limit";
      mac.init(new SecretKeySpec(key.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      return HexFormat.of().formatHex(mac.doFinal(value.getBytes(StandardCharsets.UTF_8)));
    } catch (Exception e) {
      throw new IllegalStateException("Cannot hash rate-limit key", e);
    }
  }
}
