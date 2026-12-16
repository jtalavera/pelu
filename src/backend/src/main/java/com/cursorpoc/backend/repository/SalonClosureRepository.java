package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.SalonClosure;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface SalonClosureRepository extends JpaRepository<SalonClosure, Long> {

  @Query("SELECT c FROM SalonClosure c WHERE c.id = :id AND c.tenant.id = :tenantId")
  Optional<SalonClosure> findByIdAndTenantId(
      @Param("id") Long id, @Param("tenantId") Long tenantId);

  @Query(
      "SELECT c FROM SalonClosure c WHERE c.tenant.id = :tenantId AND c.startAt < :to"
          + " AND c.endAt > :from ORDER BY c.startAt ASC, c.id ASC")
  List<SalonClosure> findOverlapping(
      @Param("tenantId") Long tenantId, @Param("from") Instant from, @Param("to") Instant to);

  @Query(
      "SELECT COUNT(c) FROM SalonClosure c WHERE c.tenant.id = :tenantId AND c.startAt < :to"
          + " AND c.endAt > :from AND (:excludeId IS NULL OR c.id <> :excludeId)")
  long countOverlapping(
      @Param("tenantId") Long tenantId,
      @Param("from") Instant from,
      @Param("to") Instant to,
      @Param("excludeId") Long excludeId);

  long deleteByTenant_Id(Long tenantId);
}
