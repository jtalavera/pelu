package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.ClientNoticeLog;
import java.time.Instant;
import java.util.List;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface ClientNoticeLogRepository extends JpaRepository<ClientNoticeLog, Long> {

  /**
   * HU-106: the salon's e-mail notices, newest first. {@code problemsOnly} keeps the ones that did
   * not go out (FAILED, NOT_SENT); {@code q} matches the recipient or the client's name.
   */
  @Query(
      """
      SELECT n FROM ClientNoticeLog n LEFT JOIN Client c ON c.id = n.clientId
      WHERE n.tenantId = :tenantId
      AND n.createdAt >= :fromDate
      AND (:toDate IS NULL OR n.createdAt < :toDate)
      AND (:problemsOnly = FALSE OR n.status IN ('FAILED', 'NOT_SENT'))
      AND (:q IS NULL OR LOWER(n.recipient) LIKE LOWER(CONCAT('%', :q, '%'))
           OR LOWER(c.fullName) LIKE LOWER(CONCAT('%', :q, '%')))
      ORDER BY n.createdAt DESC, n.id DESC
      """)
  Page<ClientNoticeLog> search(
      @Param("tenantId") Long tenantId,
      @Param("fromDate") Instant fromDate,
      @Param("toDate") Instant toDate,
      @Param("problemsOnly") boolean problemsOnly,
      @Param("q") String q,
      Pageable pageable);

  /** Ids of the rows created before {@code before} (the retention job deletes them in batches). */
  @Query("SELECT n.id FROM ClientNoticeLog n WHERE n.createdAt < :before ORDER BY n.id")
  List<Long> findIdsCreatedBefore(@Param("before") Instant before, Pageable page);

  @Modifying
  @Query("DELETE FROM ClientNoticeLog n WHERE n.id IN :ids")
  int deleteByIds(@Param("ids") List<Long> ids);
}
