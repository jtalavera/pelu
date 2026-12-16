package com.cursorpoc.backend.web;

import com.cursorpoc.backend.booking.BookingSettingsService;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.web.dto.BookingAddressRequest;
import com.cursorpoc.backend.web.dto.BookingAddressResponse;
import java.util.function.Supplier;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-02e: the salon's public booking address (the {@code /r/<address>} link) belongs to the
 * platform. Only the Platform Admin reads and sets it here; the salon's own administrator sees it
 * read-only and {@code PUT /api/booking/settings} refuses a {@code slug} (403).
 */
@RestController
@RequestMapping("/api/platform/tenants/{id}/booking-address")
public class PlatformBookingAddressController {

  private static final Logger log = LoggerFactory.getLogger(PlatformBookingAddressController.class);

  private final BookingSettingsService service;

  public PlatformBookingAddressController(BookingSettingsService service) {
    this.service = service;
  }

  @GetMapping
  public BookingAddressResponse get(
      @AuthenticationPrincipal FemmeUserPrincipal principal, @PathVariable("id") long id) {
    return run(principal, "GET", id, () -> service.getAddress(id));
  }

  @PutMapping
  public BookingAddressResponse set(
      @AuthenticationPrincipal FemmeUserPrincipal principal,
      @PathVariable("id") long id,
      @RequestBody BookingAddressRequest request) {
    return run(principal, "PUT", id, () -> service.setAddress(id, request.slug()));
  }

  private static BookingAddressResponse run(
      FemmeUserPrincipal principal,
      String method,
      long tenantId,
      Supplier<BookingAddressResponse> action) {
    String route = method + " /api/platform/tenants/{id}/booking-address";
    if (principal == null) {
      log.error("{} tenantId={} status=401 - no principal", route, tenantId);
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "UNAUTHORIZED");
    }
    if (principal.getRole() != UserRole.PLATFORM_ADMIN) {
      log.error(
          "{} tenantId={} status=403 - role={} is not PLATFORM_ADMIN",
          route,
          tenantId,
          principal.getRole().name());
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    log.info("{} adminUserId={} tenantId={}", route, principal.getUserId(), tenantId);
    try {
      BookingAddressResponse response = action.get();
      log.info("{} adminUserId={} tenantId={} status=200", route, principal.getUserId(), tenantId);
      return response;
    } catch (ResponseStatusException ex) {
      log.error(
          "{} adminUserId={} tenantId={} status={} error={}",
          route,
          principal.getUserId(),
          tenantId,
          ex.getStatusCode().value(),
          ex.getReason());
      throw ex;
    }
  }
}
