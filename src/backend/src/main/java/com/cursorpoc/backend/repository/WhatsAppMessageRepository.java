package com.cursorpoc.backend.repository;

import com.cursorpoc.backend.domain.WhatsAppMessage;
import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

public interface WhatsAppMessageRepository extends JpaRepository<WhatsAppMessage, Long> {

  Optional<WhatsAppMessage> findByTenantIdAndDedupKey(Long tenantId, String dedupKey);

  List<WhatsAppMessage> findByTenantIdAndAppointmentIdOrderByIdDesc(
      Long tenantId, Long appointmentId);

  Optional<WhatsAppMessage> findFirstByMetaMessageId(String metaMessageId);

  /**
   * QUEUED rows to send now: new ones whose post-commit wake-up was lost (a restart, a full
   * executor), and retries whose wait is over.
   */
  @Query(
      "SELECT m.id FROM WhatsAppMessage m WHERE m.status = 'QUEUED' AND"
          + " ((m.nextAttemptAt IS NULL AND m.queuedAt < :staleBefore)"
          + " OR (m.nextAttemptAt IS NOT NULL AND m.nextAttemptAt <= :now)) ORDER BY m.id")
  List<Long> findDueIds(
      @Param("staleBefore") Instant staleBefore, @Param("now") Instant now, Pageable page);

  /** FAILED notices whose one-time email fallback has not gone out yet (a retry of that step). */
  @Query(
      "SELECT m.id FROM WhatsAppMessage m WHERE m.status = 'FAILED' AND m.fallbackEmail IS NOT NULL"
          + " AND m.fallbackEmailSentAt IS NULL AND m.failedAt > :since ORDER BY m.id")
  List<Long> findFallbackPendingIds(@Param("since") Instant since, Pageable page);

  /** At-most-once claim of the email fallback. */
  @Modifying
  @Query(
      "UPDATE WhatsAppMessage m SET m.fallbackEmailSentAt = :now WHERE m.id = :id"
          + " AND m.fallbackEmailSentAt IS NULL AND m.status = 'FAILED'")
  int claimFallback(@Param("id") Long id, @Param("now") Instant now);

  @Modifying
  @Query("UPDATE WhatsAppMessage m SET m.fallbackEmailSentAt = NULL WHERE m.id = :id")
  int releaseFallback(@Param("id") Long id);

  /**
   * Ids of the finished rows queued before {@code before} (the retention job deletes them in
   * batches). A message still waiting to be sent or retried is never one of them.
   */
  @Query(
      "SELECT m.id FROM WhatsAppMessage m WHERE m.queuedAt < :before"
          + " AND m.status <> 'QUEUED' AND m.status <> 'SENDING' ORDER BY m.id")
  List<Long> findIdsToPurge(@Param("before") Instant before, Pageable page);

  @Modifying
  @Query("DELETE FROM WhatsAppMessage m WHERE m.id IN :ids")
  int deleteByIds(@Param("ids") List<Long> ids);

  /**
   * HU-106: the salon's WhatsApp notices, newest first, for the «Avisos enviados» screen. {@code
   * problemsOnly} keeps the FAILED ones; {@code q} matches the number or the client's name.
   */
  @Query(
      """
      SELECT m FROM WhatsAppMessage m LEFT JOIN Client c ON c.id = m.clientId
      WHERE m.tenantId = :tenantId
      AND m.queuedAt >= :fromDate
      AND (:toDate IS NULL OR m.queuedAt < :toDate)
      AND (:problemsOnly = FALSE OR m.status = 'FAILED')
      AND (:q IS NULL OR LOWER(m.recipient) LIKE LOWER(CONCAT('%', :q, '%'))
           OR LOWER(c.fullName) LIKE LOWER(CONCAT('%', :q, '%')))
      ORDER BY m.queuedAt DESC, m.id DESC
      """)
  org.springframework.data.domain.Page<WhatsAppMessage> searchForNotices(
      @Param("tenantId") Long tenantId,
      @Param("fromDate") Instant fromDate,
      @Param("toDate") Instant toDate,
      @Param("problemsOnly") boolean problemsOnly,
      @Param("q") String q,
      Pageable pageable);

  /** Messages of one appointment in a given state (e.g. the QUEUED ones, to cancel them). */
  List<WhatsAppMessage> findByTenantIdAndAppointmentIdAndStatusAndPurposeIn(
      Long tenantId, Long appointmentId, String status, java.util.Collection<String> purposes);

  /** The notices of one appointment of a salon, newest first. */
  List<WhatsAppMessage> findByTenantIdAndAppointmentIdAndPurposeInOrderByIdDesc(
      Long tenantId, Long appointmentId, java.util.Collection<String> purposes);

  /** Atomic claim: only one worker moves a row from QUEUED to SENDING. */
  @Modifying
  @Query(
      "UPDATE WhatsAppMessage m SET m.status = 'SENDING', m.attempts = m.attempts + 1"
          + " WHERE m.id = :id AND m.status = 'QUEUED'")
  int claim(@Param("id") Long id);

  /**
   * The salons that sent something to this phone since {@code since} (HU-WAP-06 criterio 3: a free
   * message is attributed to a salon only when exactly one qualifies).
   */
  @Query(
      "SELECT DISTINCT m.tenantId FROM WhatsAppMessage m WHERE m.recipient = :phone"
          + " AND m.sentAt >= :since AND m.status IN ('SENT', 'DELIVERED', 'READ')")
  List<Long> findTenantIdsSentTo(@Param("phone") String phone, @Param("since") Instant since);

  /**
   * HU-WAP-08 criterio 6: messages that really went to Meta since {@code since} ({@code attempts}
   * &gt; 0, so notices WhatsApp could never carry do not count) and how many of them failed. A
   * message stopped at send time for consent (a BAJA, a withdrawn consent) is not a Meta failure.
   */
  @Query(
      "SELECT COUNT(m) FROM WhatsAppMessage m WHERE m.queuedAt >= :since AND m.attempts > 0"
          + " AND m.status IN ('SENT', 'DELIVERED', 'READ', 'FAILED')"
          + " AND (m.errorCode IS NULL OR m.errorCode NOT IN ('DAILY_CAP_REACHED',"
          + " 'MONTHLY_CAP_REACHED', 'CHANNEL_UNAVAILABLE', 'OPTED_OUT', 'NO_CONSENT',"
          + " 'GENERIC_CLIENT'))")
  long countAttemptedSince(@Param("since") Instant since);

  @Query(
      "SELECT COUNT(m) FROM WhatsAppMessage m WHERE m.queuedAt >= :since AND m.attempts > 0"
          + " AND m.status = 'FAILED' AND m.errorCode NOT IN ('DAILY_CAP_REACHED',"
          + " 'MONTHLY_CAP_REACHED', 'CHANNEL_UNAVAILABLE', 'OPTED_OUT', 'NO_CONSENT',"
          + " 'GENERIC_CLIENT')")
  long countFailedSince(@Param("since") Instant since);
}
