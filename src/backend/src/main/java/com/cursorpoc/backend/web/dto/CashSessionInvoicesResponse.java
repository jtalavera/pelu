package com.cursorpoc.backend.web.dto;

import java.math.BigDecimal;
import java.time.Instant;
import java.util.List;

/**
 * Every invoice that entered a cash register (HU-115): what was billed, the tip that came with the
 * invoice, the tip left after issuing it, what was collected and by which payment method.
 */
public record CashSessionInvoicesResponse(
    List<Row> rows,
    int invoiceCount,
    BigDecimal totalInvoiced,
    BigDecimal totalIssuanceTips,
    BigDecimal totalLateTips,
    BigDecimal totalCollected) {

  /**
   * One invoice of the register. {@code payments} merges the invoice's own payments with the tips
   * left after issuing it that entered this register, so it adds up to {@code collected}. A {@code
   * tipOnly} row is an invoice issued in another register whose late tip entered this one: nothing
   * was billed here, only the tip.
   */
  public record Row(
      Long invoiceId,
      String invoiceNumberFormatted,
      Instant issuedAt,
      String clientDisplayName,
      BigDecimal total,
      BigDecimal issuanceTip,
      BigDecimal lateTip,
      BigDecimal collected,
      List<CashSessionDetailResponse.PaymentMethodSummary> payments,
      boolean tipOnly) {}
}
