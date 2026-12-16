package com.cursorpoc.backend.web.dto;

/** The platform administrator's new public address for a salon (3–40 characters of [a-z0-9-]). */
public record BookingAddressRequest(String slug) {}
