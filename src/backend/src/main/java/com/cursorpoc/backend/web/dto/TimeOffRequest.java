package com.cursorpoc.backend.web.dto;

/**
 * An absence of a professional or a closure of the salon (RSV-01). {@code professionalId} is used
 * by absences and ignored by closures. With {@code allDay}, {@code startDate}/{@code endDate} are
 * local calendar days ({@code yyyy-MM-dd}, both included); otherwise {@code startAt}/{@code endAt}
 * are ISO instants.
 */
public record TimeOffRequest(
    Long professionalId,
    boolean allDay,
    String startDate,
    String endDate,
    String startAt,
    String endAt,
    String reason,
    String note) {}
