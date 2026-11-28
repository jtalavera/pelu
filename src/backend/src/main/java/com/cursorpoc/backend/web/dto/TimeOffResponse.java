package com.cursorpoc.backend.web.dto;

/** {@code professionalId}/{@code professionalName} are null for a salon closure. */
public record TimeOffResponse(
    long id,
    Long professionalId,
    String professionalName,
    boolean allDay,
    String startAt,
    String endAt,
    String reason,
    String note) {}
