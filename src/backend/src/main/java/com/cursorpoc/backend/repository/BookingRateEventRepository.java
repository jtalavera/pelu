package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.BookingRateEvent;
import java.time.Instant;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface BookingRateEventRepository extends JpaRepository<BookingRateEvent, Long> {

  @Query(
      "SELECT COUNT(e) FROM BookingRateEvent e WHERE e.scope = :scope AND e.keyHash = :keyHash"
          + " AND e.createdAt >= :since")
  long countSince(
      @Param("scope") String scope,
      @Param("keyHash") String keyHash,
      @Param("since") Instant since);

  @Modifying
  @Query("DELETE FROM BookingRateEvent e WHERE e.createdAt < :before")
  int deleteOlderThan(@Param("before") Instant before);
}
