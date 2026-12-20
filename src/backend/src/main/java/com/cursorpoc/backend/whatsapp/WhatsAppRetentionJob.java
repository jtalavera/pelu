package com.cursorpoc.backend.whatsapp;

import com.cursorpoc.backend.repository.WhatsAppMessageRepository;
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
 * HU-WAP-07 (criterio 9, changed): after the retention period (default 90 days) a message is
 * DELETED. What the platform needs to see about consumption does not come from these rows but from
 * {@code whatsapp_usage_daily} (HU-WAP-08), a counter per salon, day and purpose that is kept; the
 * monthly report and the monthly quotas add that counter up.
 */
@Component
public class WhatsAppRetentionJob {

  private static final Logger log = LoggerFactory.getLogger(WhatsAppRetentionJob.class);
  private static final int BATCH = 500;

  private final WhatsAppMessageRepository messages;
  private final int retentionDays;
  private final TransactionTemplate tx;

  public WhatsAppRetentionJob(
      WhatsAppMessageRepository messages,
      PlatformTransactionManager transactionManager,
      @Value("${app.femme.whatsapp.retention-days:90}") int retentionDays) {
    this.messages = messages;
    this.retentionDays = retentionDays;
    this.tx = new TransactionTemplate(transactionManager);
  }

  @Scheduled(cron = "${app.femme.whatsapp.retention-cron:0 30 3 * * *}")
  public void run() {
    runBefore(Instant.now().minus(Duration.ofDays(retentionDays)));
  }

  /** Deletes every finished message queued before {@code cutoff}. Returns how many were deleted. */
  public int runBefore(Instant cutoff) {
    int total = 0;
    int n;
    do {
      n = deleteBatch(cutoff);
      total += n;
    } while (n == BATCH);
    if (total > 0) {
      log.info("WHATSAPP retention deleted {} messages older than {}", total, cutoff);
    }
    return total;
  }

  /** One short transaction per batch (a plain call to a @Transactional method would not apply). */
  private int deleteBatch(Instant cutoff) {
    Integer n =
        tx.execute(
            status -> {
              List<Long> ids = messages.findIdsToPurge(cutoff, PageRequest.of(0, BATCH));
              return ids.isEmpty() ? 0 : messages.deleteByIds(ids);
            });
    return n == null ? 0 : n;
  }
}
