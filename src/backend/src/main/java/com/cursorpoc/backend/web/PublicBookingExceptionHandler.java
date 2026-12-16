package com.cursorpoc.backend.web;

import com.cursorpoc.backend.booking.SlotNoLongerAvailableException;
import java.util.Map;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * {@code 409 SLOT_NO_LONGER_AVAILABLE} carries the closest free times, for every public booking
 * call. It goes BEFORE the generic handler of {@code ResponseStatusException}, which would answer
 * the code alone and lose the alternatives.
 */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(
    assignableTypes = {PublicBookingController.class, PublicManageController.class})
public class PublicBookingExceptionHandler {

  @ExceptionHandler(SlotNoLongerAvailableException.class)
  public ResponseEntity<Map<String, Object>> slotLost(SlotNoLongerAvailableException e) {
    return ResponseEntity.status(409)
        .cacheControl(CacheControl.noStore())
        .body(Map.of("error", "SLOT_NO_LONGER_AVAILABLE", "alternatives", e.alternatives()));
  }
}
