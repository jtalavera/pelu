package com.cursorpoc.backend.web.dto;

import java.time.Instant;

/**
 * HU-106: one line of the «Avisos enviados» screen — a WhatsApp message or an email to a client.
 *
 * @param id {@code WA-<n>} or {@code EM-<n>}: unique across both sources
 * @param channel {@code WHATSAPP} or {@code EMAIL}
 * @param purpose why it went out ({@code REMINDER}, {@code BOOKING}, {@code INVOICE}, ...)
 * @param status {@code PENDING}, {@code SENT}, {@code DELIVERED}, {@code READ}, {@code FAILED},
 *     {@code CANCELLED} or, for emails only, {@code NOT_SENT} (the email channel is off)
 * @param emailFallback a failed WhatsApp whose client was told by email instead
 * @param attempts WhatsApp only; null for an email
 */
public record ClientNoticeItem(
    String id,
    String channel,
    String purpose,
    String recipient,
    String subject,
    String template,
    String status,
    String errorCode,
    Long clientId,
    String clientName,
    Long appointmentId,
    Instant appointmentStartAt,
    Long invoiceId,
    boolean emailFallback,
    Integer attempts,
    Instant occurredAt) {}
