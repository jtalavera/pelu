package com.cursorpoc.backend.web.dto;

/** How a manual tip was paid: the method and, for cards, the brand (and its text when OTHER). */
public record ManualTipPaymentRequest(
    String method, String cardBrand, String cardBrandOtherDescription) {}
