package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.enums.AppointmentStatus;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ClientRepository extends JpaRepository<Client, Long> {

  Optional<Client> findByIdAndTenant_Id(Long id, Long tenantId);

  List<Client> findByTenant_Id(Long tenantId);

  @Query(
      """
      SELECT c FROM Client c WHERE c.tenant.id = :tenantId AND c.generic = false
      AND (:q IS NULL
           OR LOWER(c.fullName) LIKE LOWER(CONCAT('%', :q, '%'))
           OR (c.phone IS NOT NULL AND c.phone LIKE CONCAT('%', :q, '%'))
           OR (c.email IS NOT NULL AND LOWER(c.email) LIKE LOWER(CONCAT('%', :q, '%')))
           OR (c.ruc IS NOT NULL AND c.ruc LIKE CONCAT('%', :q, '%')))
      AND c.mergedIntoClientId IS NULL
      AND (:active IS NULL OR c.active = :active)
      AND (:withRuc IS NULL OR c.ruc IS NOT NULL)
      AND (:createdSince IS NULL OR c.createdAt >= :createdSince)
      ORDER BY c.fullName ASC
      """)
  Page<Client> findByTenantFilteredPaged(
      @Param("tenantId") Long tenantId,
      @Param("q") String q,
      @Param("active") Boolean active,
      @Param("withRuc") Boolean withRuc,
      @Param("createdSince") Instant createdSince,
      Pageable pageable);

  Optional<Client> findFirstByTenant_IdAndGenericTrue(Long tenantId);

  long deleteByTenant_Id(Long tenantId);

  /**
   * Issue #216: per active client, the most recent {@code COMPLETED} appointment's {@code startAt}
   * (or {@code null} when the client never had one) — the raw data the "Panel de clientes
   * inactivos" dashboard widget is built from. Filtering/sorting/limiting by days of inactivity
   * happens in {@code DashboardService}, since that requires the tenant's timezone ("today") which
   * isn't available to a JPQL query.
   */
  interface InactiveClientRow {
    Long getClientId();

    String getFullName();

    String getPhone();

    Instant getLastCompletedVisit();
  }

  @Query(
      """
      SELECT c.id AS clientId, c.fullName AS fullName, c.phone AS phone,
             MAX(a.startAt) AS lastCompletedVisit
      FROM Client c
      LEFT JOIN Appointment a ON a.client = c AND a.status = :completedStatus AND a.tenant.id = :tenantId
      WHERE c.tenant.id = :tenantId AND c.active = true AND c.generic = false
      GROUP BY c.id, c.fullName, c.phone
      """)
  List<InactiveClientRow> findActiveClientsWithLastCompletedVisit(
      @Param("tenantId") Long tenantId,
      @Param("completedStatus") AppointmentStatus completedStatus);

  /** HU-69: active clients with a birthday on file (dashboard alerts). */
  List<Client> findByTenant_IdAndActiveTrueAndBirthdayMonthIsNotNull(Long tenantId);

  /** RSV-02 criterio 11: how many clients of the salon agreed to receive WhatsApp. */
  long countByTenant_IdAndWhatsappOptInTrue(Long tenantId);

  /** The salon's real (non-generic) active clients. */
  long countByTenant_IdAndActiveTrueAndGenericFalse(Long tenantId);

  /** RSV-05: active, non-generic clients with this email (case-insensitive). */
  @Query(
      "SELECT c FROM Client c WHERE c.tenant.id = :tenantId AND c.active = true"
          + " AND c.generic = false AND c.email IS NOT NULL AND LOWER(c.email) = LOWER(:email)")
  List<Client> findActiveByEmail(@Param("tenantId") Long tenantId, @Param("email") String email);

  /**
   * RSV-05: active clients whose phone, stripped of spaces, dashes, parentheses and «+», ends with
   * {@code tail} (the last digits of the normalized phone). The caller compares the full number.
   */
  @Query(
      "SELECT c FROM Client c WHERE c.tenant.id = :tenantId AND c.active = true"
          + " AND c.generic = false AND c.phone IS NOT NULL"
          + " AND REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(c.phone, ' ', ''), '-', ''), '(', ''),"
          + " ')', ''), '+', '') LIKE CONCAT('%', :tail)")
  List<Client> findActiveByPhoneTail(@Param("tenantId") Long tenantId, @Param("tail") String tail);

  /** HU-112: the real (non-generic) active clients of the salon, the pool for duplicate search. */
  List<Client> findByTenant_IdAndActiveTrueAndGenericFalse(Long tenantId);
}
