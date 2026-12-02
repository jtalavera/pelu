package com.cursorpoc.backend.web;

import com.cursorpoc.backend.booking.BookingAccess;
import com.cursorpoc.backend.booking.BookingShareService;
import com.cursorpoc.backend.booking.BookingShareService.Share;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * RSV-10: the administrator's «Compartir» screen — the link, the suggested texts, the QR and the
 * bookings by origin. Only the administrator, only with the {@code ONLINE_BOOKING} flag on, always
 * for the caller's own salon.
 */
@RestController
@RequestMapping("/api/booking/share")
public class BookingShareController {

  private static final Logger log = LoggerFactory.getLogger(BookingShareController.class);

  private final BookingShareService service;
  private final BookingAccess access;

  public BookingShareController(BookingShareService service, BookingAccess access) {
    this.service = service;
    this.access = access;
  }

  @GetMapping
  public Share share(@AuthenticationPrincipal FemmeUserPrincipal p) {
    long tenantId = admin(p);
    log.info("GET /api/booking/share method=GET tenantId={}", tenantId);
    Share out = service.share(tenantId);
    log.info("GET /api/booking/share method=GET tenantId={} status=200", tenantId);
    return out;
  }

  @GetMapping("/qr")
  public ResponseEntity<byte[]> qr(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @RequestParam(name = "c", required = false) String origin) {
    long tenantId = admin(p);
    log.info("GET /api/booking/share/qr method=GET tenantId={}", tenantId);
    byte[] png = service.qrPng(tenantId, origin);
    log.info("GET /api/booking/share/qr method=GET tenantId={} status=200", tenantId);
    return ResponseEntity.ok()
        .contentType(MediaType.IMAGE_PNG)
        .cacheControl(CacheControl.noStore())
        .body(png);
  }

  private long admin(FemmeUserPrincipal p) {
    access.requireEnabled(p);
    if (p.getRole() != UserRole.ADMIN) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    return p.getTenantId();
  }
}
