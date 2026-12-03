package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.ClientPatchTest;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ClientPatchTestRepository extends JpaRepository<ClientPatchTest, Long> {

  List<ClientPatchTest> findByTenantIdAndClientIdOrderByPerformedOnDescIdDesc(
      Long tenantId, Long clientId);

  List<ClientPatchTest> findByTenantIdAndClientIdInAndVoidedAtIsNull(
      Long tenantId, Collection<Long> clientIds);

  Optional<ClientPatchTest> findByIdAndTenantIdAndClientId(Long id, Long tenantId, Long clientId);
}
