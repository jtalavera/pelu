package com.cursorpoc.backend.web.dto;

/**
 * A salon's public booking address as the platform administrator sees it: the slug and the link it
 * makes. Both are {@code null} while the salon has no address yet.
 */
public record BookingAddressResponse(String slug, String publicUrl) {}
