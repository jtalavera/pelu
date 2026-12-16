package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.BookingOtp;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface BookingOtpRepository extends JpaRepository<BookingOtp, Long> {

  /** The newest code of this phone that was not used yet (pass {@code PageRequest.of(0, 1)}). */
  @Query(
      "SELECT o FROM BookingOtp o WHERE o.tenantId = :tenantId AND o.phoneHash = :phoneHash"
          + " AND o.consumedAt IS NULL ORDER BY o.createdAt DESC, o.id DESC")
  List<BookingOtp> findOpenByPhone(
      @Param("tenantId") Long tenantId, @Param("phoneHash") String phoneHash, Pageable page);

  @Query(
      "SELECT COUNT(o) FROM BookingOtp o WHERE o.tenantId = :tenantId AND o.phoneHash = :phoneHash"
          + " AND o.createdAt >= :since")
  long countByPhoneSince(
      @Param("tenantId") Long tenantId,
      @Param("phoneHash") String phoneHash,
      @Param("since") Instant since);

  @Query(
      "SELECT COUNT(o) FROM BookingOtp o WHERE o.tenantId = :tenantId AND o.emailHash = :emailHash"
          + " AND o.createdAt >= :since")
  long countByEmailSince(
      @Param("tenantId") Long tenantId,
      @Param("emailHash") String emailHash,
      @Param("since") Instant since);

  @Query("SELECT COUNT(o) FROM BookingOtp o WHERE o.tenantId = :tenantId AND o.createdAt >= :since")
  long countByTenantSince(@Param("tenantId") Long tenantId, @Param("since") Instant since);

  /** Marks the code as used; 0 rows means somebody used it first. */
  @Modifying
  @Query("UPDATE BookingOtp o SET o.consumedAt = :now WHERE o.id = :id AND o.consumedAt IS NULL")
  int consume(@Param("id") Long id, @Param("now") Instant now);

  @Modifying
  @Query("DELETE FROM BookingOtp o WHERE o.createdAt < :before")
  int deleteOlderThan(@Param("before") Instant before);

  long deleteByTenantId(Long tenantId);

  /** HU-WAP-08 criterio 7: different phones one IP asked codes for, without finishing a booking. */
  @Query(
      "SELECT COUNT(DISTINCT o.phoneHash) FROM BookingOtp o WHERE o.ipHash = :ipHash"
          + " AND o.consumedAt IS NULL AND o.createdAt >= :since")
  long countOpenPhonesByIpSince(@Param("ipHash") String ipHash, @Param("since") Instant since);

  /** The same for one salon's page, over every IP. */
  @Query(
      "SELECT COUNT(DISTINCT o.phoneHash) FROM BookingOtp o WHERE o.tenantId = :tenantId"
          + " AND o.consumedAt IS NULL AND o.createdAt >= :since")
  long countOpenPhonesByTenantSince(
      @Param("tenantId") Long tenantId, @Param("since") Instant since);
}
