package com.cursorpoc.backend.technical;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

/** HU-FTE-01 criterio 9: values outside the template's schema; carries the field that failed. */
public class TechnicalEntryInvalidException extends ResponseStatusException {

  public static final String CODE = "TECHNICAL_ENTRY_INVALID";

  private final String field;

  public TechnicalEntryInvalidException(String field) {
    super(HttpStatus.BAD_REQUEST, CODE);
    this.field = field;
  }

  public String getField() {
    return field;
  }
}
