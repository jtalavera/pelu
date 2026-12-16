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

  /**
   * The same road for an image (the salon's logo, a professional's photo): the limits and the salon
   * come first, and everything that is not an image of an open salon — unknown slug, closed salon,
   * no image — answers the same empty 404 (RT-01). The image is revalidated on every request
   * ({@code no-cache} + ETag), so a salon turning bookings off cuts it at once.
   */
  public ResponseEntity<byte[]> runImage(
      String endpoint,
      String slug,
      HttpServletRequest request,
      Function<PublicBookingResolver.OpenSalon, Optional<PublicBookingDtos.Image>> answer) {
    log.info("{} method=GET tenantId=n/a", endpoint);
    Long tenantId = null;
    try {
      rateLimiter.checkIp(request);
      Optional<PublicBookingResolver.OpenSalon> salon = resolver.resolve(slug);
      Optional<PublicBookingDtos.Image> image = Optional.empty();
      if (salon.isPresent()) {
        tenantId = salon.get().tenantId();
        rateLimiter.checkSalon(tenantId);
        image = answer.apply(salon.get());
      }
      String shownTenant = tenantId == null ? "n/a" : String.valueOf(tenantId);
      if (image.isEmpty()) {
        log.error("{} method=GET tenantId={} status=404", endpoint, shownTenant);
        return ResponseEntity.status(404).cacheControl(CacheControl.noStore()).build();
      }
      PublicBookingDtos.Image found = image.get();
      String etag = "\"" + Integer.toHexString(java.util.Arrays.hashCode(found.bytes())) + "\"";
      if (etag.equals(request.getHeader("If-None-Match"))) {
        log.info("{} method=GET tenantId={} status=304", endpoint, shownTenant);
        return ResponseEntity.status(304).eTag(etag).cacheControl(CacheControl.noCache()).build();
      }
      log.info("{} method=GET tenantId={} status=200", endpoint, shownTenant);
      return ResponseEntity.ok()
          .eTag(etag)
          .cacheControl(CacheControl.noCache())
          .header("Content-Type", found.contentType())
          .header("Content-Security-Policy", "default-src 'none'; sandbox")
          .header("X-Content-Type-Options", "nosniff")
          .body(found.bytes());
    } catch (ResponseStatusException e) {
      log.error(
          "{} method=GET tenantId={} status={}",
          endpoint,
          tenantId == null ? "n/a" : tenantId,
          e.getStatusCode().value());
      throw e;
    }
  }
}
