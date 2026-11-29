package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.BookingProfessionalService;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface BookingProfessionalServiceRepository
    extends JpaRepository<BookingProfessionalService, Long> {

  @Query(
      "SELECT b FROM BookingProfessionalService b JOIN FETCH b.professional JOIN FETCH b.service"
          + " WHERE b.tenant.id = :tenantId")
  List<BookingProfessionalService> findAllByTenantId(@Param("tenantId") Long tenantId);

  @Modifying
  @Query("DELETE FROM BookingProfessionalService b WHERE b.tenant.id = :tenantId")
  int deleteAllByTenantId(@Param("tenantId") Long tenantId);
}
