package com.cursorpoc.backend.web.dto;

import java.math.BigDecimal;

public record ServiceResponse(
    long id,
    long categoryId,
    String categoryName,
    String categoryAccentKey,
    Long taxId,
    String taxName,
    BigDecimal taxRate,
    String name,
    BigDecimal priceMinor,
    int durationMinutes,
    boolean active,
    String kind,
    String sku,
    // HU-FTE-06: the service asks for a valid patch test; the ficha uses it to show the alert.
    boolean requiresPatchTest) {

  /** The shape before HU-FTE-06 (no patch-test rule). */
  public ServiceResponse(
      long id,
      long categoryId,
      String categoryName,
      String categoryAccentKey,
      Long taxId,
      String taxName,
      BigDecimal taxRate,
      String name,
      BigDecimal priceMinor,
      int durationMinutes,
      boolean active,
      String kind,
      String sku) {
    this(
        id,
        categoryId,
        categoryName,
        categoryAccentKey,
        taxId,
        taxName,
        taxRate,
        name,
        priceMinor,
        durationMinutes,
        active,
        kind,
        sku,
        false);
  }
}
