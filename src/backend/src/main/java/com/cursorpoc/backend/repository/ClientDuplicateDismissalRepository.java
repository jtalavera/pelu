package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.ClientDuplicateDismissal;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ClientDuplicateDismissalRepository
    extends JpaRepository<ClientDuplicateDismissal, Long> {

  List<ClientDuplicateDismissal> findByTenantId(Long tenantId);

  boolean existsByTenantIdAndClientLowIdAndClientHighId(
      Long tenantId, Long clientLowId, Long clientHighId);

  /** A merged ficha leaves the radar: its dismissed pairs (either side) go with it. */
  @Modifying
  @Query(
      "DELETE FROM ClientDuplicateDismissal d WHERE d.tenantId = :tenantId"
          + " AND (d.clientLowId IN :ids OR d.clientHighId IN :ids)")
  int deleteInvolving(@Param("tenantId") Long tenantId, @Param("ids") Collection<Long> ids);
}
