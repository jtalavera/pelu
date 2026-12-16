package com.cursorpoc.backend.web;

import com.cursorpoc.backend.booking.BookingAccess;
import com.cursorpoc.backend.booking.BookingSettingsService;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.web.dto.BookingCatalogRequest;
import com.cursorpoc.backend.web.dto.BookingCatalogResponse;
import com.cursorpoc.backend.web.dto.BookingSettingsRequest;
import com.cursorpoc.backend.web.dto.BookingSettingsResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-02: the administrator's «Reservas online» configuration. Only the administrator, only with
 * the {@code ONLINE_BOOKING} flag on for the salon (otherwise {@code 403 ONLINE_BOOKING_DISABLED}),
 * and always for the caller's own salon.
 */
@RestController
@RequestMapping("/api/booking")
public class BookingSettingsController {

  private static final Logger log = LoggerFactory.getLogger(BookingSettingsController.class);

  private final BookingSettingsService service;
  private final BookingAccess access;

  public BookingSettingsController(BookingSettingsService service, BookingAccess access) {
    this.service = service;
    this.access = access;
  }

  @GetMapping("/settings")
  public BookingSettingsResponse get(@AuthenticationPrincipal FemmeUserPrincipal p) {
    long tenantId = admin(p);
    log.info("GET /api/booking/settings method=GET tenantId={}", tenantId);
    BookingSettingsResponse out = service.get(tenantId);
    log.info("GET /api/booking/settings method=GET tenantId={} status=200", tenantId);
    return out;
  }

  @PutMapping("/settings")
  public BookingSettingsResponse update(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody BookingSettingsRequest body) {
    long tenantId = admin(p);
    log.info("PUT /api/booking/settings method=PUT tenantId={}", tenantId);
    BookingSettingsResponse out = service.update(tenantId, body);
    log.info("PUT /api/booking/settings method=PUT tenantId={} status=200", tenantId);
    return out;
  }

  @GetMapping("/catalog")
  public BookingCatalogResponse catalog(@AuthenticationPrincipal FemmeUserPrincipal p) {
    long tenantId = admin(p);
    log.info("GET /api/booking/catalog method=GET tenantId={}", tenantId);
    BookingCatalogResponse out = service.catalog(tenantId);
    log.info("GET /api/booking/catalog method=GET tenantId={} status=200", tenantId);
    return out;
  }

  @PutMapping("/catalog")
  public BookingCatalogResponse updateCatalog(
      @AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody BookingCatalogRequest body) {
    long tenantId = admin(p);
    log.info("PUT /api/booking/catalog method=PUT tenantId={}", tenantId);
    BookingCatalogResponse out = service.updateCatalog(tenantId, body);
    log.info("PUT /api/booking/catalog method=PUT tenantId={} status=200", tenantId);
    return out;
  }

  private long admin(FemmeUserPrincipal p) {
    access.requireEnabled(p);
    if (p.getRole() != UserRole.ADMIN) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    return p.getTenantId();
  }
}
