package com.cursorpoc.backend.web;

import com.cursorpoc.backend.booking.BookingSlug;
import com.cursorpoc.backend.domain.BookingSettings;
import com.cursorpoc.backend.repository.BookingSettingsRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * e2e only ({@code femme.data-init.enabled=true}, like {@link AppointmentTestSupportController}):
 * sets the caller's salon address and «Aceptar reservas» switch directly, until the real
 * configuration screen exists (RSV-02, A2). MUST stay disabled in production; the screen will
 * replace its use.
 */
@RestController
@RequestMapping("/api/admin/booking-test-support")
@ConditionalOnProperty(name = "femme.data-init.enabled", havingValue = "true")
public class BookingTestSupportController {

  public record SettingsRequest(String slug, Boolean accepting) {}

  private final BookingSettingsRepository settings;
  private final TenantRepository tenants;
  private final com.cursorpoc.backend.booking.InMemoryBookingOtpTap otpTap;
  private final com.cursorpoc.backend.booking.OnlineRequestExpiry requests;

  public BookingTestSupportController(
      BookingSettingsRepository settings,
      TenantRepository tenants,
      com.cursorpoc.backend.booking.InMemoryBookingOtpTap otpTap,
      com.cursorpoc.backend.booking.OnlineRequestExpiry requests) {
    this.requests = requests;
    this.settings = settings;
    this.tenants = tenants;
    this.otpTap = otpTap;
  }

  /**
   * RSV-05 e2e: the last verification code «sent» to a phone of the caller's salon (nothing leaves
   * the server with WhatsApp and email off).
   */
  @org.springframework.web.bind.annotation.GetMapping("/otp")
  public Map<String, Object> lastOtp(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @org.springframework.web.bind.annotation.RequestParam String phone) {
    if (p == null || !p.hasTenant()) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    String e164 =
        com.cursorpoc.backend.util.PhoneNumberNormalizer.normalize(phone)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_PHONE"));
    var sent =
        otpTap
            .last(p.getTenantId(), e164)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "OTP_NOT_FOUND"));
    return Map.of("code", sent.code(), "channel", sent.channel());
  }

  /** RSV-07 e2e: runs the expiry job as if it were {@code now} (default: right now). */
  @PostMapping("/run-request-expiry")
  public Map<String, Object> runExpiry(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @org.springframework.web.bind.annotation.RequestParam(required = false) String now) {
    if (p == null || !p.hasTenant()) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    var at = now == null ? java.time.Instant.now() : java.time.Instant.parse(now);
    return Map.of("closed", requests.expireDue(at));
  }

  /**
   * Back to «never configured»: removes the caller's salon row (the next read shows the defaults).
   */
  @org.springframework.web.bind.annotation.DeleteMapping("/settings")
  @Transactional
  public Map<String, Object> reset(@AuthenticationPrincipal FemmeUserPrincipal p) {
    if (p == null || !p.hasTenant()) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    settings.findByTenantId(p.getTenantId()).ifPresent(settings::delete);
    return Map.of("ok", true);
  }

  @PostMapping("/settings")
  @Transactional
  public Map<String, Object> set(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody SettingsRequest body) {
    if (p == null || !p.hasTenant()) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    BookingSettings s =
        settings
            .findByTenantId(p.getTenantId())
            .orElseGet(() -> new BookingSettings(tenants.getReferenceById(p.getTenantId())));
    if (body.slug() != null) {
      String slug = BookingSlug.normalize(body.slug()).orElse(null);
      if (slug == null) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "BOOKING_SLUG_INVALID");
      }
      s.setSlug(slug);
    }
    if (body.accepting() != null) {
      s.setAcceptingBookings(body.accepting());
    }
    settings.save(s);
    return Map.of("ok", true);
  }
}
