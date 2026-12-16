package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface AppointmentRepository extends JpaRepository<Appointment, Long> {

  Optional<Appointment> findByIdAndTenant_Id(Long id, Long tenantId);

  /**
   * RSV-01 criterio 6: the turnos still to be attended (not cancelled, completed or no-show) that
   * share time with {@code [from, to)} — the ones a new absence or closure would fall on. Of one
   * professional, or of the whole salon when {@code professionalId} is null.
   */
  @Query(
      """
      SELECT a FROM Appointment a
      JOIN FETCH a.professional
      JOIN FETCH a.salonService
      LEFT JOIN FETCH a.client
      WHERE a.tenant.id = :tenantId
      AND a.status IN :statuses
      AND a.startAt < :to AND a.endAt > :from
      AND (:professionalId IS NULL OR a.professional.id = :professionalId)
      ORDER BY a.startAt ASC, a.id ASC
      """)
  List<Appointment> findOpenOverlapping(
      @Param("tenantId") Long tenantId,
      @Param("from") Instant from,
      @Param("to") Instant to,
      @Param("professionalId") Long professionalId,
      @Param("statuses") java.util.Collection<AppointmentStatus> statuses);

  @Query(
      """
      SELECT COUNT(a) FROM Appointment a WHERE a.tenant.id = :tenantId
      AND a.professional.id = :professionalId
      AND a.status <> :cancelled
      AND a.startAt < :endAt AND a.endAt > :startAt
      AND (:excludeId IS NULL OR a.id <> :excludeId)
      """)
  long countOverlapping(
      @Param("tenantId") Long tenantId,
      @Param("professionalId") Long professionalId,
      @Param("startAt") Instant startAt,
      @Param("endAt") Instant endAt,
      @Param("excludeId") Long excludeId,
      @Param("cancelled") AppointmentStatus cancelled);

  @Query(
      """
      SELECT a FROM Appointment a WHERE a.tenant.id = :tenantId
      AND a.startAt >= :from AND a.startAt < :to
      ORDER BY a.startAt ASC
      """)
  List<Appointment> findInRange(
      @Param("tenantId") Long tenantId, @Param("from") Instant from, @Param("to") Instant to);

  @Query(
      """
      SELECT a FROM Appointment a
      LEFT JOIN FETCH a.client
      JOIN FETCH a.professional
      JOIN FETCH a.salonService
      WHERE a.tenant.id = :tenantId
      AND a.startAt >= :from AND a.startAt < :to
      AND (:professionalId IS NULL OR a.professional.id = :professionalId)
      AND (:clientId IS NULL OR (a.client IS NOT NULL AND a.client.id = :clientId))
      ORDER BY a.startAt ASC
      """)
  List<Appointment> findInRangeFiltered(
      @Param("tenantId") Long tenantId,
      @Param("from") Instant from,
      @Param("to") Instant to,
      @Param("professionalId") Long professionalId,
      @Param("clientId") Long clientId);

  /**
   * Paged past appointments for a specific client within {@code [from, to)}, newest first. Used by
   * the client history "Anteriores" table (issue #59).
   */
  @Query(
      """
      SELECT a FROM Appointment a WHERE a.tenant.id = :tenantId
      AND a.client.id = :clientId
      AND a.startAt >= :from AND a.startAt < :to
      ORDER BY a.startAt DESC
      """)
  Page<Appointment> findClientHistoryPaged(
      @Param("tenantId") Long tenantId,
      @Param("clientId") Long clientId,
      @Param("from") Instant from,
      @Param("to") Instant to,
      Pageable pageable);

  long countByTenant_IdAndStatus(Long tenantId, AppointmentStatus status);

  long countByTenant_IdAndStatusAndStartAtGreaterThanEqualAndStartAtLessThan(
      Long tenantId, AppointmentStatus status, Instant startInclusive, Instant endExclusive);

  @Query(
      """
      SELECT COUNT(a) FROM Appointment a WHERE a.tenant.id = :tenantId
      AND a.startAt >= :dayStart AND a.startAt < :dayEnd
      """)
  long countByTenantIdAndDay(
      @Param("tenantId") Long tenantId,
      @Param("dayStart") Instant dayStart,
      @Param("dayEnd") Instant dayEnd);

  /**
   * Distinct registered clients with at least one non-cancelled appointment in {@code [from, to)}.
   */
  @Query(
      """
      SELECT COUNT(DISTINCT a.client.id) FROM Appointment a
      WHERE a.tenant.id = :tenantId
      AND a.client IS NOT NULL
      AND a.startAt >= :from AND a.startAt < :to
      AND a.status IN ('PENDING', 'CONFIRMED', 'IN_PROGRESS', 'COMPLETED')
      """)
  long countDistinctClientsWithAppointmentsBetween(
      @Param("tenantId") Long tenantId, @Param("from") Instant from, @Param("to") Instant to);

  /**
   * Issue #218 (+ follow-up): appointments whose reminder hasn't been sent for their current {@code
   * startAt} slot yet, still in a remindable status, that haven't started yet ({@code from}, i.e.
   * "now") and aren't more than {@code AppointmentReminderService.MAX_LEAD_TIME} away ({@code to})
   * — deliberately no lower bound so a same-day booking or one a downtime window caused to be
   * missed still matches instead of being silently skipped forever.
   */
  @Query(
      """
      SELECT a FROM Appointment a WHERE a.reminderSentAt IS NULL
      AND a.status IN :statuses
      AND a.startAt > :from AND a.startAt <= :to
      ORDER BY a.startAt ASC
      """)
  List<Appointment> findDueForReminder(
      @Param("statuses") List<AppointmentStatus> statuses,
      @Param("from") Instant from,
      @Param("to") Instant to);

  /**
   * Issue #222 — "Dashboard: gráfico de turnos por día de semana": raw start instants in {@code
   * [from, to)}, restricted to the same "counts as real appointment activity" statuses as {@link
   * #countDistinctClientsWithAppointmentsBetween} (excludes {@code CANCELLED}/{@code NO_SHOW}).
   * Projects only {@code startAt} — day-of-week bucketing needs no other column — leaving the
   * timezone-aware bucketing itself to {@code DashboardService} (in Java, using {@code
   * FemmeTimeProperties.zoneId()}) rather than a DB-side {@code GROUP BY}: SQL Server has no clean
   * IANA-timezone conversion, H2 (used in tests/e2e) would need a different one, and the
   * appointment volume here is salon-scale, so aggregating the already-small result set in memory
   * is both simpler and consistent across environments. Deterministic ordering (by {@code startAt}
   * ascending) even though the caller only counts, for consistency with every other ordered query
   * in this repository.
   */
  @Query(
      """
      SELECT a.startAt FROM Appointment a WHERE a.tenant.id = :tenantId
      AND a.status IN :statuses
      AND a.startAt >= :from AND a.startAt < :to
      ORDER BY a.startAt ASC
      """)
  List<Instant> findStartAtsByTenantAndStatusInAndStartAtBetween(
      @Param("tenantId") Long tenantId,
      @Param("statuses") List<AppointmentStatus> statuses,
      @Param("from") Instant from,
      @Param("to") Instant to);

  long deleteByTenant_Id(Long tenantId);

  boolean existsByClient_Id(Long clientId);

  /** RSV-05: the future, still active turnos booked online with this verified phone. */
  @Query(
      "SELECT COUNT(a) FROM Appointment a WHERE a.tenant.id = :tenantId"
          + " AND a.contactPhone = :phone AND a.startAt > :now AND a.status IN (:statuses)")
  long countFutureByContactPhone(
      @Param("tenantId") Long tenantId,
      @Param("phone") String phone,
      @Param("now") Instant now,
      @Param("statuses") List<AppointmentStatus> statuses);

  /** RSV-07: the future online turnos of a salon in a given status, soonest first. */
  @Query(
      "SELECT a FROM Appointment a WHERE a.tenant.id = :tenantId AND a.source = :source"
          + " AND a.status = :status AND a.startAt > :now ORDER BY a.startAt ASC")
  List<Appointment> findOnlineByStatus(
      @Param("tenantId") Long tenantId,
      @Param("source") com.cursorpoc.backend.domain.enums.AppointmentSource source,
      @Param("status") AppointmentStatus status,
      @Param("now") Instant now);

  /** RSV-07: every salon's future online turnos waiting for approval (the expiry job). */
  @Query(
      "SELECT a FROM Appointment a WHERE a.source = :source AND a.status = :status"
          + " AND a.startAt > :now ORDER BY a.id ASC")
  List<Appointment> findAllOnlineByStatus(
      @Param("source") com.cursorpoc.backend.domain.enums.AppointmentSource source,
      @Param("status") AppointmentStatus status,
      @Param("now") Instant now);

  /**
   * RSV-10: online bookings made since {@code since}, grouped by the link they came from ({@code
   * null} = no origin). Rows are {@code [bookingOrigin, count]}.
   */
  @Query(
      "SELECT a.bookingOrigin, COUNT(a) FROM Appointment a WHERE a.tenant.id = :tenantId"
          + " AND a.source = :source AND a.bookedAt >= :since GROUP BY a.bookingOrigin")
  List<Object[]> countOnlineByOrigin(
      @Param("tenantId") Long tenantId,
      @Param("source") com.cursorpoc.backend.domain.enums.AppointmentSource source,
      @Param("since") Instant since);
}
