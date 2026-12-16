package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.ServiceRecord;
import com.cursorpoc.backend.domain.enums.ServiceRecordStatus;
import java.time.Instant;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ServiceRecordRepository extends JpaRepository<ServiceRecord, Long> {

  Optional<ServiceRecord> findByIdAndTenant_Id(Long id, Long tenantId);

  long deleteByTenant_Id(Long tenantId);

  /**
   * Ids of the most used active services (not products) on the tenant's fichas created since {@code
   * since}, voided fichas excluded: most lines first, ties by name.
   */
  @Query(
      """
      SELECT l.salonService.id FROM ServiceRecordLine l
      WHERE l.serviceRecord.tenant.id = :tenantId
      AND l.serviceRecord.createdAt >= :since
      AND l.serviceRecord.status <> :voided
      AND l.salonService.kind = :kind AND l.salonService.active = true
      GROUP BY l.salonService.id, l.salonService.name
      ORDER BY COUNT(l) DESC, l.salonService.name ASC
      """)
  List<Long> findFrequentServiceIds(
      @Param("tenantId") Long tenantId,
      @Param("since") Instant since,
      @Param("voided") ServiceRecordStatus voided,
      @Param("kind") com.cursorpoc.backend.domain.enums.ServiceKind kind,
      Pageable pageable);

  /**
   * Open fichas of a client created in the range; a ficha may serve several turnos, so any is
   * assignable.
   */
  @Query(
      """
      SELECT r FROM ServiceRecord r
      WHERE r.tenant.id = :tenantId AND r.client.id = :clientId
      AND r.status = :status
      AND r.createdAt >= :from AND r.createdAt <= :to
      ORDER BY r.createdAt DESC
      """)
  List<ServiceRecord> findAssignable(
      @Param("tenantId") Long tenantId,
      @Param("clientId") Long clientId,
      @Param("status") ServiceRecordStatus status,
      @Param("from") Instant from,
      @Param("to") Instant to);

  /** Like {@link #findByTenantWithFiltersPaged}, for the fichas already paid or voided. */
  @Query(
      """
      SELECT r FROM ServiceRecord r
      WHERE r.tenant.id = :tenantId
      AND (:fromDate IS NULL OR r.createdAt >= :fromDate)
      AND (:toDate IS NULL OR r.createdAt <= :toDate)
      AND (:clientId IS NULL OR r.client.id = :clientId)
      AND r.status <> :open
      AND (:q IS NULL OR LOWER(r.client.fullName) LIKE LOWER(CONCAT('%', :q, '%')))
      ORDER BY r.createdAt DESC
      """)
  Page<ServiceRecord> findNotOpenWithFiltersPaged(
      @Param("tenantId") Long tenantId,
      @Param("fromDate") Instant fromDate,
      @Param("toDate") Instant toDate,
      @Param("clientId") Long clientId,
      @Param("open") ServiceRecordStatus open,
      @Param("q") String q,
      Pageable pageable);

  @Query(
      """
      SELECT r FROM ServiceRecord r
      WHERE r.tenant.id = :tenantId
      AND (:fromDate IS NULL OR r.createdAt >= :fromDate)
      AND (:toDate IS NULL OR r.createdAt <= :toDate)
      AND (:clientId IS NULL OR r.client.id = :clientId)
      AND (:status IS NULL OR r.status = :status)
      AND (:q IS NULL OR LOWER(r.client.fullName) LIKE LOWER(CONCAT('%', :q, '%')))
      ORDER BY r.createdAt DESC
      """)
  Page<ServiceRecord> findByTenantWithFiltersPaged(
      @Param("tenantId") Long tenantId,
      @Param("fromDate") Instant fromDate,
      @Param("toDate") Instant toDate,
      @Param("clientId") Long clientId,
      @Param("status") ServiceRecordStatus status,
      @Param("q") String q,
      Pageable pageable);

  /** HU-FTE-03: a client's fichas that really happened (not voided), newest first. */
  List<ServiceRecord> findByTenant_IdAndClient_IdAndStatusNotOrderByCreatedAtDesc(
      Long tenantId, Long clientId, ServiceRecordStatus status);

  /** HU-67: a client's records in one status, with lines, item and professional fetched. */
  @Query(
      """
      SELECT DISTINCT r FROM ServiceRecord r
      LEFT JOIN FETCH r.lines l
      LEFT JOIN FETCH l.salonService
      LEFT JOIN FETCH l.professional
      WHERE r.tenant.id = :tenantId
      AND r.client.id = :clientId
      AND r.status = :status
      """)
  List<ServiceRecord> findByTenantAndClientAndStatusWithLines(
      @Param("tenantId") Long tenantId,
      @Param("clientId") Long clientId,
      @Param("status") ServiceRecordStatus status);

  /**
   * Visits per client — CLOSED service records whose invoice was not voided (a voided sale is not a
   * visit), same rule as the profile summary (HU-67): rows of {@code [clientId, count,
   * lastClosedAt]}.
   */
  @Query(
      """
      SELECT r.client.id, COUNT(r), MAX(r.closedAt) FROM ServiceRecord r
      WHERE r.tenant.id = :tenantId
      AND r.status = :status
      AND r.client.id IN :clientIds
      AND NOT EXISTS (
        SELECT 1 FROM Invoice i
        WHERE i.serviceRecord = r
        AND i.status = com.cursorpoc.backend.domain.enums.InvoiceStatus.VOIDED)
      GROUP BY r.client.id
      """)
  List<Object[]> countByClientIds(
      @Param("tenantId") Long tenantId,
      @Param("status") ServiceRecordStatus status,
      @Param("clientIds") Collection<Long> clientIds);

  /**
   * Visits that never had a ficha: ISSUED invoices with no linked service record and at least one
   * SERVICE line (a products-only sale is not a visit). Rows of {@code [clientId, count,
   * lastIssuedAt]}; the invoices that do close a ficha are already counted by {@link
   * #countByClientIds}, so nothing is counted twice.
   */
  @Query(
      """
      SELECT i.client.id, COUNT(i), MAX(i.issuedAt) FROM Invoice i
      WHERE i.tenant.id = :tenantId
      AND i.status = com.cursorpoc.backend.domain.enums.InvoiceStatus.ISSUED
      AND i.serviceRecord IS NULL
      AND i.client.id IN :clientIds
      AND EXISTS (
        SELECT 1 FROM InvoiceLine l
        WHERE l.invoice = i
        AND l.salonService.kind = com.cursorpoc.backend.domain.enums.ServiceKind.SERVICE)
      GROUP BY i.client.id
      """)
  List<Object[]> countInvoiceOnlyVisitsByClientIds(
      @Param("tenantId") Long tenantId, @Param("clientIds") Collection<Long> clientIds);
}
