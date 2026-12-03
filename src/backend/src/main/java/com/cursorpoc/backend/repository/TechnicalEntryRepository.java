package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.TechnicalEntry;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface TechnicalEntryRepository extends JpaRepository<TechnicalEntry, Long> {

  List<TechnicalEntry> findByTenantIdAndServiceRecordIdOrderByIdAsc(
      Long tenantId, Long serviceRecordId);

  Optional<TechnicalEntry> findByIdAndTenantId(Long id, Long tenantId);

  Optional<TechnicalEntry> findByServiceRecordIdAndSalonServiceIdAndProfessionalId(
      Long serviceRecordId, Long salonServiceId, Long professionalId);

  List<TechnicalEntry> findByTenantIdAndServiceRecordIdIn(
      Long tenantId, java.util.Collection<Long> serviceRecordIds);

  long deleteByTenantId(Long tenantId);
}
