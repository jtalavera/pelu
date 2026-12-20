package com.cursorpoc.backend.notice;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.ClientNoticeLog;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.WhatsAppMessage;
import com.cursorpoc.backend.repository.ClientNoticeLogRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.repository.TierRepository;
import com.cursorpoc.backend.repository.WhatsAppMessageRepository;
import com.cursorpoc.backend.web.ClientNoticeTestSupportController;
import com.cursorpoc.backend.web.dto.ClientNoticeItem;
import com.cursorpoc.backend.web.dto.PageResponse;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-106 against the real context: the «Avisos enviados» list (WhatsApp + email in one, newest
 * first, filters, tenant isolation, never older than the retention period) and the retention job
 * that deletes the email rows after 90 days.
 */
@SpringBootTest
@ActiveProfiles("test")
class ClientNoticeLogIntegrationTest {

  private static final AtomicLong SEQ = new AtomicLong();

  @Autowired ClientNoticeLogService service;
  @Autowired ClientNoticeRetentionJob retention;
  @Autowired ClientNoticeLogRepository emailLog;
  @Autowired WhatsAppMessageRepository whatsappLog;
  @Autowired ClientRepository clients;
  @Autowired TenantRepository tenants;
  @Autowired TierRepository tiers;
  @Autowired ApplicationContext context;

  private Tenant tenant;
  private Tenant other;
  private Client maria;
  private Client ana;

  @BeforeEach
  void setUp() {
    Tier tier = new Tier();
    tier.setName("t-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    tier = tiers.save(tier);
    tenant = newTenant(tier);
    other = newTenant(tier);
    maria = client(tenant, "MARÍA PÉREZ");
    ana = client(tenant, "ANA GÓMEZ");
  }

  private Tenant newTenant(Tier tier) {
    Tenant t = new Tenant();
    t.setName("Salón " + SEQ.incrementAndGet() + "-" + System.nanoTime());
    t.setTier(tier);
    return tenants.save(t);
  }

  private Client client(Tenant t, String name) {
    Client c = new Client();
    c.setTenant(t);
    c.setFullName(name);
    c.setActive(true);
    c.setVisitCount(0);
    return clients.save(c);
  }

  private ClientNoticeLog email(
      Tenant t, Client c, String purpose, String recipient, String status, long ageHours) {
    ClientNoticeLog n = new ClientNoticeLog();
    n.setTenantId(t.getId());
    n.setClientId(c == null ? null : c.getId());
    n.setPurpose(purpose);
    n.setRecipient(recipient);
    n.setSubject("Asunto " + purpose);
    n.setStatus(status);
    n.setErrorCode(ClientNoticeLog.FAILED.equals(status) ? "EMAIL_SEND_FAILED" : null);
    n.setCreatedAt(Instant.now().minus(Duration.ofHours(ageHours)));
    return emailLog.saveAndFlush(n);
  }

  private WhatsAppMessage whatsapp(
      Tenant t, Client c, String purpose, String status, long ageHours) {
    WhatsAppMessage m = new WhatsAppMessage();
    m.setTenantId(t.getId());
    m.setClientId(c == null ? null : c.getId());
    m.setPurpose(purpose);
    m.setTemplate("pelu_recordatorio_turno");
    m.setRecipient("+595981555666");
    m.setPayload("{}");
    m.setDedupKey("k-" + SEQ.incrementAndGet() + "-" + System.nanoTime());
    m.setStatus(status);
    m.setErrorCode(WhatsAppMessage.FAILED.equals(status) ? "RECIPIENT_UNREACHABLE" : null);
    m.setAttempts(1);
    m.setQueuedAt(Instant.now().minus(Duration.ofHours(ageHours)));
    return whatsappLog.saveAndFlush(m);
  }

  private PageResponse<ClientNoticeItem> list(String channel, String status, String q) {
    return service.search(tenant.getId(), channel, status, null, null, q, 0, 50);
  }

  @Test
  void bothChannelsInOneListNewestFirst_withTheirOwnIds() {
    email(tenant, maria, "REMINDER", "maria@example.com", ClientNoticeLog.SENT, 5);
    whatsapp(tenant, ana, "BOOKING", WhatsAppMessage.DELIVERED, 2);
    email(tenant, ana, "INVOICE", "ana@example.com", ClientNoticeLog.SENT, 9);

    var page = list(null, null, null);

    assertThat(page.totalElements()).isEqualTo(3);
    assertThat(page.content())
        .extracting(ClientNoticeItem::channel)
        .containsExactly("WHATSAPP", "EMAIL", "EMAIL");
    assertThat(page.content())
        .extracting(ClientNoticeItem::purpose)
        .containsExactly("BOOKING", "REMINDER", "INVOICE");
    assertThat(page.content().get(0).id()).startsWith("WA-");
    assertThat(page.content().get(1).id()).startsWith("EM-");
    assertThat(page.content().get(0).clientName()).isEqualTo("ANA GÓMEZ");
    assertThat(page.content().get(1).recipient()).isEqualTo("maria@example.com");
    assertThat(page.content().get(1).subject()).isEqualTo("Asunto REMINDER");
    assertThat(page.content().get(0).template()).isEqualTo("pelu_recordatorio_turno");
  }

  @Test
  void channelFilterKeepsOnlyThatChannel() {
    email(tenant, maria, "REMINDER", "m@example.com", ClientNoticeLog.SENT, 1);
    whatsapp(tenant, maria, "REMINDER", WhatsAppMessage.SENT, 1);

    assertThat(list("EMAIL", null, null).content())
        .extracting(ClientNoticeItem::channel)
        .containsOnly("EMAIL");
    assertThat(list("WHATSAPP", null, null).content())
        .extracting(ClientNoticeItem::channel)
        .containsOnly("WHATSAPP");
    assertThat(list("ALL", null, null).totalElements()).isEqualTo(2);
  }

  @Test
  void problemsOnlyKeepsFailedAndNotSent_andQueuedShowsAsPending() {
    email(tenant, maria, "REMINDER", "ok@example.com", ClientNoticeLog.SENT, 1);
    email(tenant, maria, "REMINDER", "bad@example.com", ClientNoticeLog.FAILED, 2);
    email(tenant, maria, "REMINDER", "off@example.com", ClientNoticeLog.NOT_SENT, 3);
    whatsapp(tenant, ana, "REMINDER", WhatsAppMessage.FAILED, 4);
    whatsapp(tenant, ana, "REMINDER", WhatsAppMessage.READ, 5);
    whatsapp(tenant, ana, "REMINDER", WhatsAppMessage.QUEUED, 6);

    var problems = list(null, "PROBLEMS", null);
    assertThat(problems.totalElements()).isEqualTo(3);
    assertThat(problems.content())
        .extracting(ClientNoticeItem::status)
        .containsExactly("FAILED", "NOT_SENT", "FAILED");

    var all = list("WHATSAPP", null, null);
    assertThat(all.content())
        .extracting(ClientNoticeItem::status)
        .containsExactly("FAILED", "READ", "PENDING");
  }

  @Test
  void searchMatchesTheClientNameOrTheRecipient() {
    email(tenant, maria, "REMINDER", "contacto@example.com", ClientNoticeLog.SENT, 1);
    email(tenant, ana, "REMINDER", "otra@example.com", ClientNoticeLog.SENT, 2);

    assertThat(list(null, null, "maría").content())
        .extracting(ClientNoticeItem::recipient)
        .containsExactly("contacto@example.com");
    assertThat(list(null, null, "OTRA@").content())
        .extracting(ClientNoticeItem::clientName)
        .containsExactly("ANA GÓMEZ");
    assertThat(list(null, null, "nadie").totalElements()).isZero();
  }

  @Test
  void aSalonNeverSeesAnotherSalonsNotices() {
    email(other, null, "REMINDER", "ajeno@example.com", ClientNoticeLog.SENT, 1);
    whatsapp(other, null, "REMINDER", WhatsAppMessage.SENT, 1);
    email(tenant, maria, "REMINDER", "mio@example.com", ClientNoticeLog.SENT, 1);

    var mine = list(null, null, null);
    assertThat(mine.content())
        .extracting(ClientNoticeItem::recipient)
        .containsExactly("mio@example.com");
  }

  @Test
  void nothingOlderThanThe90DaysIsShown_evenBeforeTheJobDeletesIt() {
    email(tenant, maria, "REMINDER", "viejo@example.com", ClientNoticeLog.SENT, 24 * 91);
    whatsapp(tenant, maria, "REMINDER", WhatsAppMessage.SENT, 24 * 95);
    email(tenant, maria, "REMINDER", "reciente@example.com", ClientNoticeLog.SENT, 24 * 89);

    var page = list(null, null, null);
    assertThat(page.content())
        .extracting(ClientNoticeItem::recipient)
        .containsExactly("reciente@example.com");

    // Even asking for a year back: the ceiling is the retention period.
    var asked =
        service.search(
            tenant.getId(),
            null,
            null,
            Instant.now().minus(Duration.ofDays(300)).toString().substring(0, 10),
            null,
            null,
            0,
            50);
    assertThat(asked.totalElements()).isEqualTo(1);
  }

  @Test
  void pagingCutsTheMergedListExactly() {
    for (int i = 1; i <= 7; i++) {
      email(tenant, maria, "REMINDER", "e" + i + "@example.com", ClientNoticeLog.SENT, i * 2L);
      whatsapp(tenant, ana, "REMINDER", WhatsAppMessage.SENT, i * 2L - 1);
    }
    var first = service.search(tenant.getId(), null, null, null, null, null, 0, 5);
    var second = service.search(tenant.getId(), null, null, null, null, null, 1, 5);
    var third = service.search(tenant.getId(), null, null, null, null, null, 2, 5);

    assertThat(first.totalElements()).isEqualTo(14);
    assertThat(first.totalPages()).isEqualTo(3);
    assertThat(first.content()).hasSize(5);
    assertThat(second.content()).hasSize(5);
    assertThat(third.content()).hasSize(4);
    List<String> ids = new java.util.ArrayList<>();
    for (var p : List.of(first, second, third)) {
      p.content().forEach(i -> ids.add(i.id()));
    }
    assertThat(ids).doesNotHaveDuplicates().hasSize(14);
    // newest first across the pages: the alternating WA / EM of the seeding
    assertThat(first.content().get(0).channel()).isEqualTo("WHATSAPP");
    assertThat(first.content().get(1).channel()).isEqualTo("EMAIL");
  }

  @Test
  void badFiltersAreRejected() {
    assertThatThrownBy(() -> service.search(tenant.getId(), "SMS", null, null, null, null, 0, 10))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("INVALID_NOTICE_FILTER"));
    assertThatThrownBy(
            () -> service.search(tenant.getId(), null, "BROKEN", null, null, null, 0, 10))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("INVALID_NOTICE_FILTER"));
    assertThatThrownBy(
            () ->
                service.search(tenant.getId(), null, null, "2099-02-01", "2099-01-01", null, 0, 10))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("INVALID_DATE_RANGE"));
    assertThatThrownBy(
            () -> service.search(tenant.getId(), null, null, "no-es-fecha", null, null, 0, 10))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            e -> assertThat(e.getReason()).isEqualTo("INVALID_DATE_RANGE"));
  }

  @Test
  void aFailedWhatsAppTellsWhetherTheClientWasToldByEmailInstead() {
    var failed = whatsapp(tenant, ana, "REMINDER", WhatsAppMessage.FAILED, 1);
    failed.setFallbackEmailSentAt(Instant.now());
    whatsappLog.saveAndFlush(failed);
    whatsapp(tenant, ana, "REMINDER", WhatsAppMessage.FAILED, 2);

    var items = list("WHATSAPP", null, null).content();
    assertThat(items).extracting(ClientNoticeItem::emailFallback).containsExactly(true, false);
  }

  @Test
  void retentionDeletesTheEmailRowsOlderThanThePeriod_andKeepsTheRest() {
    ClientNoticeLog old =
        email(tenant, maria, "REMINDER", "viejo@example.com", ClientNoticeLog.SENT, 24 * 91);
    ClientNoticeLog older =
        email(other, null, "INVOICE", "mas-viejo@example.com", ClientNoticeLog.FAILED, 24 * 200);
    ClientNoticeLog fresh =
        email(tenant, maria, "REMINDER", "nuevo@example.com", ClientNoticeLog.SENT, 24 * 10);

    retention.run();

    assertThat(emailLog.findById(old.getId())).isEmpty();
    assertThat(emailLog.findById(older.getId())).isEmpty();
    assertThat(emailLog.findById(fresh.getId())).isPresent();
  }

  @Test
  void retentionRunsInBatchesUntilNothingIsLeft() {
    for (int i = 0; i < 1_100; i++) {
      ClientNoticeLog n = new ClientNoticeLog();
      n.setTenantId(tenant.getId());
      n.setPurpose("REMINDER");
      n.setRecipient("lote" + i + "@example.com");
      n.setStatus(ClientNoticeLog.SENT);
      n.setCreatedAt(Instant.now().minus(Duration.ofDays(120)));
      emailLog.save(n);
    }
    emailLog.flush();
    int deleted = retention.runBefore(Instant.now().minus(Duration.ofDays(90)));
    assertThat(deleted).isGreaterThanOrEqualTo(1_100);
    assertThat(
            emailLog.findIdsCreatedBefore(
                Instant.now().minus(Duration.ofDays(90)),
                org.springframework.data.domain.PageRequest.of(0, 10)))
        .isEmpty();
  }

  @Test
  void theE2eTestSupportEndpointDoesNotExistOutsideTheDemoProfiles() {
    assertThat(context.getBeansOfType(ClientNoticeTestSupportController.class)).isEmpty();
  }
}
