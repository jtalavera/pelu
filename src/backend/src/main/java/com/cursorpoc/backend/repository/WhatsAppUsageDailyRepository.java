package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.WhatsAppUsageDaily;
import java.time.LocalDate;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface WhatsAppUsageDailyRepository extends JpaRepository<WhatsAppUsageDaily, Long> {

  /** Adds one to the counter of the day; 0 rows means it does not exist yet. */
  @Modifying
  @Query(
      "UPDATE WhatsAppUsageDaily u SET u.messages = u.messages + 1 WHERE u.tenantId = :tenantId"
          + " AND u.usageDate = :date AND u.purpose = :purpose")
  int increment(
      @Param("tenantId") Long tenantId,
      @Param("date") LocalDate date,
      @Param("purpose") String purpose);

  @Query(
      "SELECT COALESCE(SUM(u.messages), 0) FROM WhatsAppUsageDaily u WHERE u.tenantId = :tenantId"
          + " AND u.usageDate = :date AND u.purpose = :purpose")
  long sumForSalon(
      @Param("tenantId") Long tenantId,
      @Param("date") LocalDate date,
      @Param("purpose") String purpose);

  @Query(
      "SELECT COALESCE(SUM(u.messages), 0) FROM WhatsAppUsageDaily u WHERE u.tenantId = :tenantId"
          + " AND u.usageDate = :date AND u.purpose IN (:purposes)")
  long sumForSalonPurposes(
      @Param("tenantId") Long tenantId,
      @Param("date") LocalDate date,
      @Param("purposes") java.util.Collection<String> purposes);

  @Query(
      "SELECT COALESCE(SUM(u.messages), 0) FROM WhatsAppUsageDaily u WHERE u.usageDate = :date"
          + " AND u.purpose = :purpose")
  long sumGlobal(@Param("date") LocalDate date, @Param("purpose") String purpose);

  @Query("SELECT COALESCE(SUM(u.messages), 0) FROM WhatsAppUsageDaily u WHERE u.usageDate = :date")
  long sumGlobalAll(@Param("date") LocalDate date);

  /** Rows {@code [tenantId, purpose, messages]} of a date range (the monthly report). */
  @Query(
      "SELECT u.tenantId, u.purpose, SUM(u.messages) FROM WhatsAppUsageDaily u"
          + " WHERE u.usageDate >= :from AND u.usageDate < :to GROUP BY u.tenantId, u.purpose"
          + " ORDER BY u.tenantId, u.purpose")
  List<Object[]> totalsBetween(@Param("from") LocalDate from, @Param("to") LocalDate to);

  /** Messages of one salon, every purpose, in a date range (the monthly quota). */
  @Query(
      "SELECT COALESCE(SUM(u.messages), 0) FROM WhatsAppUsageDaily u WHERE u.tenantId = :tenantId"
          + " AND u.usageDate >= :from AND u.usageDate < :to")
  long sumForSalonBetween(
      @Param("tenantId") Long tenantId, @Param("from") LocalDate from, @Param("to") LocalDate to);

  long deleteByTenantId(Long tenantId);
}
