package com.cursorpoc.backend.web.dto;

import java.time.LocalDate;
import java.util.List;

/**
 * Issue #194: paged "Numeración inutilizada" list. Mirrors {@link PagedInvoicesResponse}'s shape,
 * plus a cross-page summary ({@code pendingCount} / {@code soonestPendingDeadline}) so the tab's "X
 * inutilizaciones pendientes" line stays accurate while the user is on page 2+. {@code
 * soonestPendingDeadline} is null when nothing is pending.
 *
 * <p>HU-84: {@code counts} sizes the list's tabs (independent of the search text), and {@code
 * overdueActionCount} / {@code soonestActionDeadline} feed the "X para resolver" summary line: how
 * many of the rows that need action are past their deadline, and the nearest deadline still ahead
 * (null when none is).
 */
public record PagedSifenNumberVoidingResponse(
    List<SifenNumberVoidingEventResponse> content,
    int page,
    int size,
    long totalElements,
    int totalPages,
    int pendingCount,
    LocalDate soonestPendingDeadline,
    Counts counts,
    int overdueActionCount,
    LocalDate soonestActionDeadline) {

  /**
   * Rows per tab: {@code action} = PENDING/REJECTED not superseded; see the service for the rest.
   */
  public record Counts(int action, int approved, int resolved, int all) {}
}
