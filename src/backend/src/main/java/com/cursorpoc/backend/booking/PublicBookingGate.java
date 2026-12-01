package com.cursorpoc.backend.booking;

import jakarta.servlet.http.HttpServletRequest;
import java.util.Optional;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

/**
 * What every public booking call goes through, in this order: the per-IP limit, the salon from the
 * slug alone (RT-02), the per-salon limit, and the answer. A salon that is not open answers the one
 * neutral body (RT-01). Nothing is ever cached, and every call is logged with its tenant (never
 * with a token or any personal data).
 */
@Component
public class PublicBookingGate {

  private static final Logger log = LoggerFactory.getLogger(PublicBookingGate.class);

  private final PublicBookingResolver resolver;
  private final PublicBookingRateLimiter rateLimiter;

  public PublicBookingGate(PublicBookingResolver resolver, PublicBookingRateLimiter rateLimiter) {
    this.resolver = resolver;
    this.rateLimiter = rateLimiter;
  }

  public ResponseEntity<Object> run(
      String endpoint,
      String method,
      String slug,
      HttpServletRequest request,
      Function<PublicBookingResolver.OpenSalon, Object> answer) {
    log.info("{} method={} tenantId=n/a", endpoint, method);
    Long tenantId = null;
    try {
      rateLimiter.checkIp(request);
      Optional<PublicBookingResolver.OpenSalon> salon = resolver.resolve(slug);
      Object body;
      if (salon.isPresent()) {
        tenantId = salon.get().tenantId();
        rateLimiter.checkSalon(tenantId);
        body = answer.apply(salon.get());
      } else {
        body = PublicBookingDtos.Unavailable.instance();
      }
      log.info(
          "{} method={} tenantId={} status=200",
          endpoint,
          method,
          tenantId == null ? "n/a" : tenantId);
      // A salon turning bookings off must cut the page at once: nothing may be cached.
      return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(body);
    } catch (ResponseStatusException e) {
      log.error(
          "{} method={} tenantId={} status={}",
          endpoint,
          method,
          tenantId == null ? "n/a" : tenantId,
          e.getStatusCode().value());
      throw e;
    }
  }
}
