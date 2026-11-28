package com.cursorpoc.backend.web.dto;

/** A turno that a new absence or closure would fall on (RSV-01 criterio 6). */
public record TimeOffConflictResponse(
    long appointmentId,
    String startAt,
    String endAt,
    String status,
    String clientName,
    String serviceName,
    long professionalId,
    String professionalName) {}
