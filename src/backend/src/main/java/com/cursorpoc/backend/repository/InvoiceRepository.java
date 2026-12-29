package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.enums.InvoiceStatus;
import com.cursorpoc.backend.domain.enums.SifenNumberVoidingStatus;
import com.cursorpoc.backend.domain.enums.SifenSubmissionStatus;
import jakarta.persistence.LockModeType;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface InvoiceRepository extends JpaRepository<Invoice, Long> {

  Optional<Invoice> findByIdAndTenant_Id(Long id, Long tenantId);

  /** Which of {@code ids} are in one of the given SIFEN statuses. */
  @Query("SELECT i.id FROM Invoice i WHERE i.id IN :ids AND i.sifenSubmissionStatus IN :statuses")
  List<Long> findIdsBySifenStatusIn(
      @Param("ids") Collection<Long> ids,
      @Param("statuses") Collection<SifenSubmissionStatus> statuses);

  /**
   * RT-20: same pessimistic-row-lock pattern as {@code FiscalStampRepository.lockByIdAndTenantId} —
   * used by {@code SifenInvoiceSubmissionPersistenceService#claimForSubmission} so two concurrent
   * claims for the same invoice can never both see "unclaimed" (a plain read-then-write would race;
   * the second transaction blocks here until the first commits).
   */
  @Lock(LockModeType.PESSIMISTIC_WRITE)
  @Query("SELECT i FROM Invoice i WHERE i.id = :id AND i.tenant.id = :tenantId")
  Optional<Invoice> lockByIdAndTenantId(@Param("id") Long id, @Param("tenantId") Long tenantId);

  /**
   * RT-20: drives {@code SifenSubmissionReconciler} — covers both invoices never enqueued at all
   * (QUEUED, sifenNextAttemptAt still null) and invoices due for a backoff retry
   * (PENDING_VERIFICATION, sifenNextAttemptAt elapsed), skipping anything another instance
   * currently holds the lease on.
   *
   * <p>Envío por lote: every consulta-lote poll counts as an attempt, so a lote's invoice passes
   * {@code maxAttempts} within seconds of being sent. An invoice pending in a lote with a poll
   * actually scheduled ({@code sifenNextAttemptAt} set — it is cleared once polling gives up) is
   * therefore still recovered up to {@code maxBatchAttempts}, so a lost scheduled poll is
   * re-enqueued for the whole polling schedule.
   */
  @Query(
      """
      SELECT i FROM Invoice i
      WHERE i.sifenSubmissionStatus IN :statuses
      AND (i.sifenNextAttemptAt IS NULL OR i.sifenNextAttemptAt <= :now)
      AND (i.sifenProcessingStartedAt IS NULL OR i.sifenProcessingStartedAt < :leaseExpiry)
      AND (i.sifenAttemptCount < :maxAttempts
        OR (i.sifenSubmissionStatus = :pendingInBatch
          AND i.sifenBatchNumber IS NOT NULL
          AND i.sifenBatchNumber <> ''
          AND i.sifenNextAttemptAt IS NOT NULL
          AND i.sifenAttemptCount < :maxBatchAttempts))
      """)
  List<Invoice> findDueForSifenRetry(
      @Param("statuses") List<SifenSubmissionStatus> statuses,
      @Param("now") LocalDateTime now,
      @Param("leaseExpiry") LocalDateTime leaseExpiry,
      @Param("maxAttempts") int maxAttempts,
      @Param("pendingInBatch") SifenSubmissionStatus pendingInBatch,
      @Param("maxBatchAttempts") int maxBatchAttempts);

  /**
   * Issue #268: the SIFEN "rejected, not yet resolved" backlog per tenant, for the {@code
   * femme.sifen.rejected_unresolved} gauge (see {@code SifenRejectedBacklogMetrics}). Same rule as
   * {@code InvoiceService#sifenCorrectResendDeadline}: REJECTED, not voided, and its number not
   * already inutilizado (voiding approved) ante SIFEN. Each row is {@code [tenantId, count]}.
   * Deliberately cross-tenant — a platform-level telemetry job, never exposed via the API.
   */
  @Query(
      """
      SELECT i.tenant.id, COUNT(i) FROM Invoice i
      WHERE i.sifenSubmissionStatus = :rejected
      AND i.status <> :voided
      AND NOT EXISTS (
        SELECT v.id FROM SifenNumberVoidingEvent v
        WHERE v.invoiceId = i.id AND v.status IN :voidingDone)
      GROUP BY i.tenant.id
      """)
  List<Object[]> countSifenRejectedUnresolvedByTenant(
      @Param("rejected") SifenSubmissionStatus rejected,
      @Param("voided") InvoiceStatus voided,
      @Param("voidingDone") List<SifenNumberVoidingStatus> voidingDone);

  boolean existsByTenant_IdAndFiscalStamp_Id(Long tenantId, Long fiscalStampId);

  boolean existsByTenant_IdAndFiscalStamp_IdAndInvoiceNumberBetween(
      Long tenantId, Long fiscalStampId, int rangeFrom, int rangeTo);

  List<Invoice> findByTenant_IdAndIssuedAtBetweenOrderByIssuedAtDesc(
      Long tenantId, Instant from, Instant to);

  @Query(
      """
      SELECT i FROM Invoice i
      WHERE i.tenant.id = :tenantId
      AND (:fromDate IS NULL OR i.issuedAt >= :fromDate)
      AND (:toDate IS NULL OR i.issuedAt <= :toDate)
      AND (:clientId IS NULL OR i.client.id = :clientId)
      AND (:status IS NULL OR i.status = :status)
      AND (:sifenFilter = false
           OR i.sifenSubmissionStatus IN :sifenStatuses
           OR (:sifenIncludeNone = true AND i.sifenSubmissionStatus IS NULL))
      AND (:q IS NULL
           OR LOWER(i.clientDisplayName) LIKE LOWER(CONCAT('%', :q, '%'))
           OR CAST(i.invoiceNumber AS string) LIKE CONCAT('%', :q, '%')
           OR (:qInvoiceNumber IS NOT NULL AND i.invoiceNumber = :qInvoiceNumber))
      ORDER BY i.issuedAt DESC
      """)
  Page<Invoice> findByTenantWithFiltersPaged(
      @Param("tenantId") Long tenantId,
      @Param("fromDate") Instant fromDate,
      @Param("toDate") Instant toDate,
      @Param("clientId") Long clientId,
      @Param("status") InvoiceStatus status,
      @Param("sifenFilter") boolean sifenFilter,
      @Param("sifenStatuses") java.util.Collection<SifenSubmissionStatus> sifenStatuses,
      @Param("sifenIncludeNone") boolean sifenIncludeNone,
      @Param("q") String q,
      @Param("qInvoiceNumber") Integer qInvoiceNumber,
      Pageable pageable);

  /**
   * Issue #181: header-only projection for the "Historial de comprobantes" Excel/PDF report. Same
   * filters and ordering as {@link #findByTenantWithFiltersPaged}, but a single query with no lazy
   * {@code lines}/{@code paymentAllocations}/{@code client} loading per row (the report shows only
   * cabecera data) — {@code LEFT JOIN i.client c} + {@code COALESCE} resolves the display name the
   * same way {@code InvoiceService.toListItemDto} does.
   */
  @Query(
      """
      SELECT new com.cursorpoc.backend.service.InvoiceReportRow(
          i.invoiceNumber,
          COALESCE(c.fullName, i.clientDisplayName),
          i.status,
          i.total,
          i.issuedAt,
          i.sifenSubmissionStatus,
          fs.establishment,
          fs.expeditionPoint)
      FROM Invoice i
      LEFT JOIN i.client c
      LEFT JOIN i.fiscalStamp fs
      WHERE i.tenant.id = :tenantId
      AND (:fromDate IS NULL OR i.issuedAt >= :fromDate)
      AND (:toDate IS NULL OR i.issuedAt <= :toDate)
      AND (:clientId IS NULL OR i.client.id = :clientId)
      AND (:status IS NULL OR i.status = :status)
      AND (:sifenFilter = false
           OR i.sifenSubmissionStatus IN :sifenStatuses
           OR (:sifenIncludeNone = true AND i.sifenSubmissionStatus IS NULL))
      AND (:q IS NULL
           OR LOWER(i.clientDisplayName) LIKE LOWER(CONCAT('%', :q, '%'))
           OR CAST(i.invoiceNumber AS string) LIKE CONCAT('%', :q, '%')
           OR (:qInvoiceNumber IS NOT NULL AND i.invoiceNumber = :qInvoiceNumber))
      ORDER BY i.issuedAt DESC
      """)
  List<com.cursorpoc.backend.service.InvoiceReportRow> findReportRows(
      @Param("tenantId") Long tenantId,
      @Param("fromDate") Instant fromDate,
      @Param("toDate") Instant toDate,
      @Param("clientId") Long clientId,
      @Param("status") InvoiceStatus status,
      @Param("sifenFilter") boolean sifenFilter,
      @Param("sifenStatuses") java.util.Collection<SifenSubmissionStatus> sifenStatuses,
      @Param("sifenIncludeNone") boolean sifenIncludeNone,
      @Param("q") String q,
      @Param("qInvoiceNumber") Integer qInvoiceNumber,
      Pageable pageable);

  @Query(
      """
      SELECT COALESCE(SUM(i.total), 0) FROM Invoice i
      WHERE i.tenant.id = :tenantId
      AND i.status = 'ISSUED'
      AND (i.sifenSubmissionStatus IS NULL OR i.sifenSubmissionStatus <> 'REJECTED')
      AND (:fromDate IS NULL OR i.issuedAt >= :fromDate)
      AND (:toDate IS NULL OR i.issuedAt <= :toDate)
      AND (:clientId IS NULL OR i.client.id = :clientId)
      AND (:q IS NULL
           OR LOWER(i.clientDisplayName) LIKE LOWER(CONCAT('%', :q, '%'))
           OR CAST(i.invoiceNumber AS string) LIKE CONCAT('%', :q, '%')
           OR (:qInvoiceNumber IS NOT NULL AND i.invoiceNumber = :qInvoiceNumber))
      """)
  BigDecimal sumIssuedTotalWithFilters(
      @Param("tenantId") Long tenantId,
      @Param("fromDate") Instant fromDate,
      @Param("toDate") Instant toDate,
      @Param("clientId") Long clientId,
      @Param("q") String q,
      @Param("qInvoiceNumber") Integer qInvoiceNumber);

  @Query(
      """
      SELECT COALESCE(MAX(i.invoiceNumber), 0) FROM Invoice i
      WHERE i.tenant.id = :tenantId AND i.fiscalStamp.id = :fiscalStampId
      """)
  int findMaxInvoiceNumberByTenantAndFiscalStamp(
      @Param("tenantId") Long tenantId, @Param("fiscalStampId") Long fiscalStampId);

  List<Invoice> findByCashSession_IdAndTenant_Id(Long cashSessionId, Long tenantId);

  /** Every invoice of the salon issued in the range, voided ones included (the monthly quota). */
  @Query(
      "SELECT COUNT(i) FROM Invoice i WHERE i.tenant.id = :tenantId AND i.issuedAt >= :from"
          + " AND i.issuedAt < :to")
  long countIssuedBetween(
      @Param("tenantId") Long tenantId, @Param("from") Instant from, @Param("to") Instant to);

  /** Per salon, the invoices issued in the range (voided included): rows {@code [tenantId, n]}. */
  @Query(
      "SELECT i.tenant.id, COUNT(i) FROM Invoice i WHERE i.issuedAt >= :from AND i.issuedAt < :to"
          + " GROUP BY i.tenant.id")
  List<Object[]> countIssuedPerTenantBetween(@Param("from") Instant from, @Param("to") Instant to);

  @Query(
      """
      SELECT COALESCE(SUM(i.total), 0) FROM Invoice i
      WHERE i.tenant.id = :tenantId AND i.status = :status
      AND (i.sifenSubmissionStatus IS NULL OR i.sifenSubmissionStatus <> 'REJECTED')
      AND i.issuedAt >= :from AND i.issuedAt < :to
      """)
  BigDecimal sumTotalByTenantAndStatusAndIssuedBetween(
      @Param("tenantId") Long tenantId,
      @Param("status") InvoiceStatus status,
      @Param("from") Instant from,
      @Param("to") Instant to);

  @Query(
      """
      SELECT COALESCE(SUM(p.amount), 0) FROM InvoicePaymentAllocation p
      JOIN p.invoice i
      WHERE i.tenant.id = :tenantId AND i.status = :status
      AND (i.sifenSubmissionStatus IS NULL OR i.sifenSubmissionStatus <> 'REJECTED')
      AND i.issuedAt >= :from AND i.issuedAt < :to
      """)
  BigDecimal sumPaymentsByTenantAndStatusAndIssuedBetween(
      @Param("tenantId") Long tenantId,
      @Param("status") InvoiceStatus status,
      @Param("from") Instant from,
      @Param("to") Instant to);

  /**
   * Issue #219 — "Dashboard: fundamentos de gráficos + tendencia de facturación": lightweight
   * {@code issuedAt}/{@code total} projection for the revenue-trend chart, same "invoiced" filters
   * as {@link #sumTotalByTenantAndStatusAndIssuedBetween} (a non-REJECTED SIFEN outcome), bucketed
   * into calendar days by {@code DashboardService#buildRevenueTrend} — not done as a SQL {@code
   * GROUP BY} so bucketing can use the tenant's business timezone (same reasoning as {@code
   * DashboardService#buildInactiveClients}), not the DB server's.
   */
  @Query(
      """
      SELECT new com.cursorpoc.backend.service.InvoiceRevenueRow(i.issuedAt, i.total) FROM Invoice i
      WHERE i.tenant.id = :tenantId AND i.status = :status
      AND (i.sifenSubmissionStatus IS NULL OR i.sifenSubmissionStatus <> 'REJECTED')
      AND i.issuedAt >= :from AND i.issuedAt < :to
      """)
  List<com.cursorpoc.backend.service.InvoiceRevenueRow>
      findRevenueRowsByTenantAndStatusAndIssuedBetween(
          @Param("tenantId") Long tenantId,
          @Param("status") InvoiceStatus status,
          @Param("from") Instant from,
          @Param("to") Instant to);

  /**
   * Issue #220 — "Dashboard: gráfico de servicios más vendidos": revenue per linked {@code
   * SalonService}, same "invoiced" filters as {@link #sumTotalByTenantAndStatusAndIssuedBetween}
   * (ISSUED + non-REJECTED SIFEN outcome), summed over the given window and ordered by revenue
   * descending. Lines with no linked service (a free-text/custom line — {@code serviceId} is
   * optional on {@code InvoiceLineRequest}) are excluded since they can't be attributed to a named
   * service. Grouped by {@code salonService.id} (not just {@code name} — same reasoning as {@code
   * ClientRepository} grouping by {@code c.id, c.fullName, c.phone} rather than name alone: {@code
   * services.name} has no unique constraint, so two distinct services that happen to share a name —
   * a renamed-and-recreated service, a typo duplicate — would otherwise get silently merged into
   * one bar with combined revenue). {@code name} is a tie-break sort key, not a grouping key.
   * Ordered by revenue descending, then service name ascending — a deterministic tie-break so which
   * services survive the top-N cutoff on an exact-revenue tie doesn't depend on the DB engine's (H2
   * vs. SQL Server) unspecified tie ordering. Grouping/summing/ordering is done in SQL (unlike the
   * revenue-trend's day-bucketing, this doesn't need the tenant's business timezone) — {@code
   * DashboardService#buildTopServices} caps the result to the top N.
   */
  @Query(
      """
      SELECT new com.cursorpoc.backend.service.ServiceRevenueRow(
          l.salonService.id, l.salonService.name, SUM(l.lineTotal))
      FROM InvoiceLine l
      JOIN l.invoice i
      WHERE i.tenant.id = :tenantId AND i.status = :status
      AND (i.sifenSubmissionStatus IS NULL OR i.sifenSubmissionStatus <> 'REJECTED')
      AND i.issuedAt >= :from AND i.issuedAt < :to
      AND l.salonService IS NOT NULL
      GROUP BY l.salonService.id, l.salonService.name
      ORDER BY SUM(l.lineTotal) DESC, l.salonService.name ASC
      """)
  List<com.cursorpoc.backend.service.ServiceRevenueRow>
      findServiceRevenueByTenantAndStatusAndIssuedBetween(
          @Param("tenantId") Long tenantId,
          @Param("status") InvoiceStatus status,
          @Param("from") Instant from,
          @Param("to") Instant to);

  /**
   * Issue #221 — "Dashboard: gráfico de mezcla de medios de pago": revenue per {@code
   * PaymentMethod}, same "invoiced" filters/window as {@link
   * #sumPaymentsByTenantAndStatusAndIssuedBetween} (ISSUED + non-REJECTED SIFEN outcome, joined to
   * {@code Invoice.issuedAt} — {@code InvoicePaymentAllocation} has no timestamp of its own, so it
   * can only inherit its parent invoice's issuance window, same as the existing payments-sum
   * query). {@code PaymentMethod} is a fixed enum, not a mutable/duplicable label like a service
   * name, so grouping directly on it carries none of the id-vs-name risk {@code
   * findServiceRevenueByTenantAndStatusAndIssuedBetween} has to work around. Ordered by amount
   * descending, then method ascending — a deterministic tie-break, same reasoning as that query.
   */
  @Query(
      """
      SELECT new com.cursorpoc.backend.service.PaymentMethodRevenueRow(p.method, SUM(p.amount))
      FROM InvoicePaymentAllocation p
      JOIN p.invoice i
      WHERE i.tenant.id = :tenantId AND i.status = :status
      AND (i.sifenSubmissionStatus IS NULL OR i.sifenSubmissionStatus <> 'REJECTED')
      AND i.issuedAt >= :from AND i.issuedAt < :to
      GROUP BY p.method
      ORDER BY SUM(p.amount) DESC, p.method ASC
      """)
  List<com.cursorpoc.backend.service.PaymentMethodRevenueRow>
      findPaymentMethodRevenueByTenantAndStatusAndIssuedBetween(
          @Param("tenantId") Long tenantId,
          @Param("status") InvoiceStatus status,
          @Param("from") Instant from,
          @Param("to") Instant to);

  @Query(
      """
      SELECT COALESCE(SUM(i.total), 0) FROM Invoice i
      WHERE i.cashSession.id = :cashSessionId AND i.status = :status
      """)
  BigDecimal sumTotalByCashSessionAndStatus(
      @Param("cashSessionId") Long cashSessionId, @Param("status") InvoiceStatus status);

  @Query(
      """
      SELECT COUNT(i) FROM Invoice i
      WHERE i.cashSession.id = :cashSessionId AND i.status = :status
      """)
  long countByCashSessionAndStatus(
      @Param("cashSessionId") Long cashSessionId, @Param("status") InvoiceStatus status);

  List<Invoice> findAllByTenant_Id(Long tenantId);

  List<Invoice> findAllByClient_Tenant_Id(Long tenantId);

  boolean existsByClient_Id(Long clientId);

  /**
   * Client "Historial" (HU-67): every ISSUED invoice of a client with its lines, catalog item and
   * professional fetched. Voided invoices never count. A SIFEN-rejected invoice ("requiere
   * atención") stays: the sale happened and was charged, only its fiscal document needs fixing.
   */
  @Query(
      """
      SELECT DISTINCT i FROM Invoice i
      LEFT JOIN FETCH i.lines l
      LEFT JOIN FETCH l.salonService
      LEFT JOIN FETCH l.professional
      WHERE i.tenant.id = :tenantId
      AND i.client.id = :clientId
      AND i.status = com.cursorpoc.backend.domain.enums.InvoiceStatus.ISSUED
      """)
  List<Invoice> findIssuedByClientWithLines(
      @Param("tenantId") Long tenantId, @Param("clientId") Long clientId);

  boolean existsByServiceRecord_Id(Long serviceRecordId);

  boolean existsByAppointment_IdAndStatus(Long appointmentId, InvoiceStatus status);

  /**
   * Rows of [appointmentId, invoiceId]: the latest issued invoice of each turno, whether linked to
   * the turno itself or to the ficha that was charged (a ficha may serve several turnos, all
   * charged by one invoice).
   *
   * <p>Two index-backed lookups merged here, not one query joined on {@code appointment_id = … OR
   * service_record_id = …}: the OR kept SQL Server from using either index, so every agenda load
   * scanned all of the tenant's invoices (≈4,800 page reads, the top SQL CPU consumer in the
   * staging load test, 2026-11-15).
   */
  default List<Object[]> findInvoiceIdsByAppointmentIds(
      Long tenantId, java.util.Collection<Long> appointmentIds, InvoiceStatus status) {
    if (appointmentIds.isEmpty()) {
      return List.of();
    }
    java.util.Map<Long, Long> latest = new java.util.HashMap<>();
    for (List<Object[]> rows :
        List.of(
            findInvoiceIdsLinkedToAppointments(tenantId, appointmentIds, status),
            findInvoiceIdsLinkedThroughServiceRecords(tenantId, appointmentIds, status))) {
      for (Object[] row : rows) {
        latest.merge((Long) row[0], (Long) row[1], Math::max);
      }
    }
    return latest.entrySet().stream().map(e -> new Object[] {e.getKey(), e.getValue()}).toList();
  }

  /**
   * [appointmentId, latest invoiceId] for invoices linked to the turno itself
   * (ix_invoices_appointment).
   */
  @Query(
      """
      SELECT i.appointment.id, MAX(i.id) FROM Invoice i
      WHERE i.tenant.id = :tenantId AND i.status = :status AND i.appointment.id IN :appointmentIds
      GROUP BY i.appointment.id
      """)
  List<Object[]> findInvoiceIdsLinkedToAppointments(
      @Param("tenantId") Long tenantId,
      @Param("appointmentIds") java.util.Collection<Long> appointmentIds,
      @Param("status") InvoiceStatus status);

  /**
   * [appointmentId, latest invoiceId] for invoices of the turno's ficha
   * (uq_invoices_service_record).
   */
  @Query(
      """
      SELECT a.id, MAX(i.id) FROM Appointment a JOIN Invoice i ON i.serviceRecord.id = a.serviceRecord.id
      WHERE a.tenant.id = :tenantId AND i.tenant.id = :tenantId AND i.status = :status
      AND a.id IN :appointmentIds
      GROUP BY a.id
      """)
  List<Object[]> findInvoiceIdsLinkedThroughServiceRecords(
      @Param("tenantId") Long tenantId,
      @Param("appointmentIds") java.util.Collection<Long> appointmentIds,
      @Param("status") InvoiceStatus status);

  Optional<Invoice> findByServiceRecord_Id(Long serviceRecordId);
}
