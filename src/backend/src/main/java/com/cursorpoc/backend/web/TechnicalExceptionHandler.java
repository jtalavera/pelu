package com.cursorpoc.backend.web;

import com.cursorpoc.backend.technical.TechnicalEntryInvalidException;
import java.util.Map;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/**
 * {@code 400 TECHNICAL_ENTRY_INVALID} names the field that failed (HU-FTE-01 criterio 9). It goes
 * BEFORE the generic handler of {@code ResponseStatusException}, which would answer the code alone.
 */
@Order(Ordered.HIGHEST_PRECEDENCE)
@RestControllerAdvice(assignableTypes = {TechnicalEntryController.class})
public class TechnicalExceptionHandler {

  @ExceptionHandler(TechnicalEntryInvalidException.class)
  public ResponseEntity<Map<String, Object>> invalid(TechnicalEntryInvalidException e) {
    return ResponseEntity.badRequest()
        .body(Map.of("error", TechnicalEntryInvalidException.CODE, "field", e.getField()));
  }
}
