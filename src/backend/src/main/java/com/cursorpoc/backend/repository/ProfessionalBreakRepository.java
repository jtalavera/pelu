package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.ProfessionalBreak;
import java.util.Collection;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface ProfessionalBreakRepository extends JpaRepository<ProfessionalBreak, Long> {

  Optional<ProfessionalBreak> findByProfessionalId(Long professionalId);

  /** The breaks of several professionals in one query. */
  List<ProfessionalBreak> findByProfessionalIdIn(Collection<Long> professionalIds);

  void deleteByProfessionalId(Long professionalId);

  long deleteByProfessional_Tenant_Id(Long tenantId);
}
