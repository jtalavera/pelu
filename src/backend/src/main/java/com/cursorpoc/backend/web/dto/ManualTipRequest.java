package com.cursorpoc.backend.web.dto;

import jakarta.validation.constraints.NotNull;
import java.math.BigDecimal;
import java.time.Instant;

/**
 * Body of {@code POST /api/propinas/manual}. Only the professional is bean-validated; amount, date,
 * note and how it was paid are checked in the service so each failure answers with its own error
 * code. The tip enters the open cash session with that payment method.
 */
public record ManualTipRequest(
    @NotNull Long professionalId,
    BigDecimal amount,
    Instant tippedAt,
    String note,
    String paymentMethod,
    String cardBrand,
    String cardBrandOtherDescription) {}
