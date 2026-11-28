package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.ProfessionalTimeOff;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ProfessionalTimeOffRepository extends JpaRepository<ProfessionalTimeOff, Long> {

  @Query(
      "SELECT t FROM ProfessionalTimeOff t JOIN FETCH t.professional WHERE t.id = :id"
          + " AND t.tenant.id = :tenantId")
  Optional<ProfessionalTimeOff> findByIdAndTenantId(
      @Param("id") Long id, @Param("tenantId") Long tenantId);

  /** The time off that shares time with {@code [from, to)}, optionally of one professional. */
  @Query(
      "SELECT t FROM ProfessionalTimeOff t JOIN FETCH t.professional WHERE t.tenant.id = :tenantId"
          + " AND t.startAt < :to AND t.endAt > :from"
          + " AND (:professionalId IS NULL OR t.professional.id = :professionalId)"
          + " ORDER BY t.startAt ASC, t.id ASC")
  List<ProfessionalTimeOff> findOverlapping(
      @Param("tenantId") Long tenantId,
      @Param("from") Instant from,
      @Param("to") Instant to,
      @Param("professionalId") Long professionalId);

  @Query(
      "SELECT COUNT(t) FROM ProfessionalTimeOff t WHERE t.tenant.id = :tenantId"
          + " AND t.professional.id = :professionalId AND t.startAt < :to AND t.endAt > :from"
          + " AND (:excludeId IS NULL OR t.id <> :excludeId)")
  long countOverlapping(
      @Param("tenantId") Long tenantId,
      @Param("professionalId") Long professionalId,
      @Param("from") Instant from,
      @Param("to") Instant to,
      @Param("excludeId") Long excludeId);

  long deleteByTenant_Id(Long tenantId);
}
