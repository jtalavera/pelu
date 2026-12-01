package com.cursorpoc.backend.web;

import com.cursorpoc.backend.booking.PublicBookingConfirmService;
import com.cursorpoc.backend.booking.PublicBookingDtos;
import com.cursorpoc.backend.booking.PublicBookingRateLimiter;
import com.cursorpoc.backend.booking.PublicBookingRequests;
import com.cursorpoc.backend.booking.PublicBookingResolver;
import com.cursorpoc.backend.booking.PublicBookingService;
import com.cursorpoc.backend.booking.SlotNoLongerAvailableException;
import jakarta.servlet.http.HttpServletRequest;
import java.time.LocalDate;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * The public online booking API (no login). Everything under {@code /api/public/booking/**} is
 * {@code permitAll}: the salon is resolved ONLY from the slug in the path (RT-02) and the answer
 * lists only what a stranger may see (RT-03). A slug that does not exist, a salon with the flag
 * off, suspended or not accepting bookings all answer the identical neutral body (RT-01). Every
 * call counts against the per-IP and per-salon rate limit and nothing is ever cached.
 */
@RestController
@RequestMapping("/api/public/booking")
public class PublicBookingController {

  private static final Logger log = LoggerFactory.getLogger(PublicBookingController.class);

  private final PublicBookingResolver resolver;
  private final PublicBookingService service;
  private final PublicBookingRateLimiter rateLimiter;
  private final PublicBookingConfirmService confirmService;

  public PublicBookingController(
      PublicBookingResolver resolver,
      PublicBookingService service,
      PublicBookingRateLimiter rateLimiter,
      PublicBookingConfirmService confirmService) {
    this.resolver = resolver;
    this.service = service;
    this.rateLimiter = rateLimiter;
    this.confirmService = confirmService;
  }

  @GetMapping("/{slug}")
  public ResponseEntity<Object> info(@PathVariable String slug, HttpServletRequest request) {
    return handle("GET /api/public/booking/{slug}", slug, request, service::catalog);
  }

  /** Days of a range (max 14) with how many free times each has. */
  @GetMapping("/{slug}/availability")
  public ResponseEntity<Object> days(
      @PathVariable String slug,
      @RequestParam long serviceId,
      @RequestParam(required = false) Long professionalId,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
      HttpServletRequest request) {
    return handle(
        "GET /api/public/booking/{slug}/availability",
        slug,
        request,
        salon -> service.days(salon, serviceId, professionalId, from, to));
  }

  /** The free times of one day. */
  @GetMapping("/{slug}/availability/day")
  public ResponseEntity<Object> day(
      @PathVariable String slug,
      @RequestParam long serviceId,
      @RequestParam(required = false) Long professionalId,
      @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
      HttpServletRequest request) {
    return handle(
        "GET /api/public/booking/{slug}/availability/day",
        slug,
        request,
        salon -> service.day(salon, serviceId, professionalId, date));
  }

  /**
   * RSV-05: asks for a verification code. The honeypot {@code website} is filled only by robots:
   * then the answer looks like a success but nothing is sent or stored.
   */
  @PostMapping("/{slug}/otp")
  public ResponseEntity<Object> otp(
      @PathVariable String slug,
      @RequestBody PublicBookingRequests.Otp body,
      HttpServletRequest request) {
    return handle(
        "POST /api/public/booking/{slug}/otp",
        "POST",
        slug,
        request,
        salon ->
            body.website() != null && !body.website().isBlank()
                ? new PublicBookingDtos.OtpSent(true, "WHATSAPP", 600, 60)
                : confirmService.requestCode(
                    salon, body, PublicBookingRateLimiter.clientIp(request)));
  }

  /** RSV-05: confirms the booking with the code. */
  @PostMapping("/{slug}/confirm")
  public ResponseEntity<Object> confirm(
      @PathVariable String slug,
      @RequestBody PublicBookingRequests.Confirm body,
      HttpServletRequest request) {
    return handle(
        "POST /api/public/booking/{slug}/confirm",
        "POST",
        slug,
        request,
        salon ->
            body.website() != null && !body.website().isBlank()
                ? new PublicBookingDtos.Booked(
                    true, "PENDING", null, null, null, null, null, null, null, null)
                : confirmService.confirm(salon, body));
  }

  /** {@code 409 SLOT_NO_LONGER_AVAILABLE} carries the closest free times. */
  @ExceptionHandler(SlotNoLongerAvailableException.class)
  public ResponseEntity<Map<String, Object>> slotLost(SlotNoLongerAvailableException e) {
    return ResponseEntity.status(409)
        .cacheControl(CacheControl.noStore())
        .body(Map.of("error", "SLOT_NO_LONGER_AVAILABLE", "alternatives", e.alternatives()));
  }

  private ResponseEntity<Object> handle(
      String endpoint,
      String slug,
      HttpServletRequest request,
      Function<PublicBookingResolver.OpenSalon, Object> answer) {
    return handle(endpoint, "GET", slug, request, answer);
  }

  private ResponseEntity<Object> handle(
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
