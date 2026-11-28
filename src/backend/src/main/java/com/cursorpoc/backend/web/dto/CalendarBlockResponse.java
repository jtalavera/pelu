package com.cursorpoc.backend.web.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

/**
 * What the calendar shades (RSV-01 criterio 4). {@code kind}: {@code TIME_OFF} or {@code CLOSURE}.
 * {@code reason} is sent to the administrator only; a professional gets just «not available» (no
 * reason, no note).
 */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record CalendarBlockResponse(
    String kind,
    long id,
    Long professionalId,
    String startAt,
    String endAt,
    boolean allDay,
    String reason) {}
