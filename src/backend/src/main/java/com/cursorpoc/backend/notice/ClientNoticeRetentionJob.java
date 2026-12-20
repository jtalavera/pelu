package com.cursorpoc.backend.notice;

import com.cursorpoc.backend.repository.ClientNoticeLogRepository;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.PageRequest;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * HU-106: the email notices log keeps at most {@code retention-days} (default 90, three months);
 * older rows are DELETED, not masked. (The WhatsApp log has its own, different retention: HU-WAP-07
 * masks the number but keeps the counts for cost control.)
 */
@Component
public class ClientNoticeRetentionJob {

  private static final Logger log = LoggerFactory.getLogger(ClientNoticeRetentionJob.class);
  private static final int BATCH = 500;

  private final ClientNoticeLogRepository logs;
  private final int retentionDays;
  private final TransactionTemplate tx;

  public ClientNoticeRetentionJob(
      ClientNoticeLogRepository logs,
      PlatformTransactionManager transactionManager,
      @Value("${app.femme.notices.retention-days:90}") int retentionDays) {
    this.logs = logs;
    this.retentionDays = retentionDays;
    this.tx = new TransactionTemplate(transactionManager);
  }

  @Scheduled(cron = "${app.femme.notices.retention-cron:0 45 3 * * *}")
  public void run() {
    runBefore(Instant.now().minus(Duration.ofDays(retentionDays)));
  }

  /** Deletes every row created before {@code cutoff}. Returns how many were deleted. */
  public int runBefore(Instant cutoff) {
    int total = 0;
    int n;
    do {
      n = deleteBatch(cutoff);
      total += n;
    } while (n == BATCH);
    if (total > 0) {
      log.info("NOTICE log retention deleted {} rows older than {}", total, cutoff);
    }
    return total;
  }

  /** One short transaction per batch (a plain call to a @Transactional method would not apply). */
  private int deleteBatch(Instant cutoff) {
    Integer n =
        tx.execute(
            status -> {
              List<Long> ids = logs.findIdsCreatedBefore(cutoff, PageRequest.of(0, BATCH));
              return ids.isEmpty() ? 0 : logs.deleteByIds(ids);
            });
    return n == null ? 0 : n;
  }
}
