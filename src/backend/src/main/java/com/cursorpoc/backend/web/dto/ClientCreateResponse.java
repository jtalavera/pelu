package com.cursorpoc.backend.web.dto;

import com.fasterxml.jackson.annotation.JsonUnwrapped;

/**
 * HU-144: the answer of {@code POST /api/clients}. It is the ficha exactly as before (same fields)
 * plus {@code existing}: {@code true} when an active ficha with the same phone and the same CI /
 * RUC was already there and was used instead of creating another.
 */
public record ClientCreateResponse(@JsonUnwrapped ClientResponse client, boolean existing) {}
