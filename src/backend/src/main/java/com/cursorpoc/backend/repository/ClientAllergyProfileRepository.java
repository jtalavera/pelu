package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.ClientAllergyProfile;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ClientAllergyProfileRepository extends JpaRepository<ClientAllergyProfile, Long> {

  List<ClientAllergyProfile> findByTenantIdAndClientIdIn(Long tenantId, Collection<Long> clientIds);
}
