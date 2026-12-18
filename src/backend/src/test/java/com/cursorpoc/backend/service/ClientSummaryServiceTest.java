package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.InvoiceLine;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceRecord;
import com.cursorpoc.backend.domain.ServiceRecordLine;
import com.cursorpoc.backend.domain.enums.ServiceKind;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.web.dto.ClientSummaryResponse;
import java.math.BigDecimal;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-67 — unit coverage of {@link ClientSummaryService}. The summary is built from the client's
 * ISSUED invoices (the repository already leaves voided ones out), with or without a ficha.
 */
@ExtendWith(MockitoExtension.class)
class ClientSummaryServiceTest {

  private static final long TENANT = 1L;
  private static final long CLIENT = 10L;
  private static final Instant NOW = Instant.parse("2026-10-21T15:00:00Z");

  @Mock private ClientRepository clientRepository;
  @Mock private InvoiceRepository invoiceRepository;

  private ClientSummaryService service;
  private final List<Invoice> invoices = new ArrayList<>();
  private final AtomicLong ids = new AtomicLong(1);

  @BeforeEach
  void setUp() {
    FemmeTimeProperties time = new FemmeTimeProperties();
    service =
        new ClientSummaryService(
            clientRepository, invoiceRepository, time, Clock.fixed(NOW, ZoneOffset.UTC));
    when(clientRepository.findByIdAndTenant_Id(CLIENT, TENANT))
        .thenReturn(Optional.of(new Client()));
    lenient()
        .when(invoiceRepository.findIssuedByClientWithLines(TENANT, CLIENT))
        .thenReturn(invoices);
  }

  private static Professional prof(long id, String name, boolean active) {
    Professional p = new Professional();
    p.setId(id);
    p.setFullName(name);
    p.setActive(active);
    return p;
  }

  private SalonService item(String name, ServiceKind kind) {
    SalonService s = new SalonService();
    s.setId(ids.incrementAndGet());
    s.setName(name);
    s.setKind(kind);
    return s;
  }

  /** An issued invoice {@code daysAgo} days ago; {@code total} is what the client paid. */
  private void invoice(long daysAgo, long total, Object[]... lines) {
    Invoice inv = new Invoice();
    inv.setId(ids.incrementAndGet());
    inv.setIssuedAt(NOW.minus(daysAgo, ChronoUnit.DAYS));
    inv.setTotal(BigDecimal.valueOf(total));
    for (Object[] l : lines) {
      InvoiceLine line = new InvoiceLine();
      line.setId(ids.incrementAndGet());
      line.setInvoice(inv);
      line.setSalonService((SalonService) l[0]);
      line.setProfessional((Professional) l[1]);
      line.setUnitPrice(BigDecimal.valueOf((Long) l[2]));
      line.setQuantity((Integer) l[3]);
      line.setLineTotal(BigDecimal.valueOf((Long) l[2] * (Integer) l[3]));
      inv.getLines().add(line);
    }
    invoices.add(inv);
  }

  private static Object[] line(SalonService s, Professional p, long price, int qty) {
    return new Object[] {s, p, price, qty};
  }

  @Test
  void emptyHistory() {
    ClientSummaryResponse res = service.getSummary(TENANT, CLIENT);
    assertThat(res.usualProfessionals()).isEmpty();
    assertThat(res.lastVisitAt()).isNull();
    assertThat(res.spentLast12Months()).isNull();
    assertThat(res.averageTicketLast12Months()).isNull();
    assertThat(res.lastServices()).isEmpty();
    assertThat(res.lastProducts()).isEmpty();
  }

  @Test
  void usualProfessionalCountsOnlyServicesInsideTheWindowAndReturnsTiesAlphabetically() {
    Professional zoe = prof(1, "ZOE", true);
    Professional ana = prof(2, "ANA", false);
    Professional old = prof(3, "OLD", true);
    SalonService cut = item("Corte", ServiceKind.SERVICE);
    SalonService shampoo = item("Shampoo", ServiceKind.PRODUCT);
    invoice(10, 100, line(cut, zoe, 100L, 1));
    invoice(20, 100, line(cut, ana, 100L, 1), line(shampoo, ana, 50L, 3));
    // Outside the 12-month window: 3 services for OLD do not make her the usual one.
    invoice(400, 300, line(cut, old, 100L, 1), line(cut, old, 100L, 1), line(cut, old, 100L, 1));

    ClientSummaryResponse res = service.getSummary(TENANT, CLIENT);

    assertThat(res.usualProfessionals())
        .extracting(ClientSummaryResponse.UsualProfessional::fullName)
        .containsExactly("ANA", "ZOE");
    assertThat(res.usualProfessionals().get(0).active()).isFalse();
    assertThat(res.usualProfessionals().get(0).serviceCount()).isEqualTo(1);
    // Last services have no window: the old ones still show, newest first, capped at 5.
    assertThat(res.lastServices()).hasSize(5);
    assertThat(res.lastServices().get(0).professionalName()).isEqualTo("ZOE");
    assertThat(res.lastVisitAt()).isEqualTo(NOW.minus(10, ChronoUnit.DAYS));
    assertThat(res.lastProducts()).hasSize(1);
    assertThat(res.lastProducts().get(0).quantity()).isEqualTo(3);
    assertThat(res.lastProducts().get(0).unitPrice()).isEqualByComparingTo("50");
    // Spend/average only over the two in-window invoices.
    assertThat(res.spentLast12Months()).isEqualByComparingTo("200");
    assertThat(res.averageTicketLast12Months()).isEqualByComparingTo("100");
  }

  @Test
  void spendSumsEveryInvoiceInTheWindowEvenWithoutAFichaOrAServiceLine() {
    Professional ana = prof(1, "Ana", true);
    SalonService cut = item("Corte", ServiceKind.SERVICE);
    SalonService shampoo = item("Shampoo", ServiceKind.PRODUCT);
    // Several sales in the last weeks, like a client billed straight from the cash register.
    invoice(5, 80_000, line(cut, ana, 80_000L, 1));
    invoice(11, 1_000_000, line(cut, ana, 1_000_000L, 1));
    invoice(20, 950_000, line(cut, ana, 950_000L, 1));
    // A products-only sale is money spent too, though not a visit.
    invoice(25, 90_000, line(shampoo, null, 45_000L, 2));
    // Free-text line (no catalog item): money only.
    invoice(30, 30_000);

    ClientSummaryResponse res = service.getSummary(TENANT, CLIENT);

    assertThat(res.spentLast12Months()).isEqualByComparingTo("2150000");
    assertThat(res.averageTicketLast12Months()).isEqualByComparingTo("430000");
    // The last visit is the latest invoice that billed a service.
    assertThat(res.lastVisitAt()).isEqualTo(NOW.minus(5, ChronoUnit.DAYS));
  }

  @Test
  void radiographyRanksServicesAndProfessionalsOverTheWholeHistory() {
    Professional laura = prof(1, "Laura", true);
    Professional ana = prof(2, "Ana", true);
    SalonService color = item("Coloración", ServiceKind.SERVICE);
    SalonService cut = item("Corte", ServiceKind.SERVICE);
    SalonService shampoo = item("Shampoo", ServiceKind.PRODUCT);
    invoice(10, 100, line(color, laura, 100L, 1), line(shampoo, laura, 50L, 1));
    invoice(30, 100, line(color, laura, 100L, 1), line(cut, ana, 100L, 1));
    // Old visits still count: the radiography looks at the whole history.
    invoice(500, 100, line(cut, ana, 100L, 1), line(cut, ana, 100L, 1));

    ClientSummaryResponse res = service.getSummary(TENANT, CLIENT);

    assertThat(res.topServices())
        .extracting(ClientSummaryResponse.TopService::serviceName)
        .containsExactly("Corte", "Coloración");
    assertThat(res.topServices().get(0).count()).isEqualTo(3);
    assertThat(res.topServices().get(1).count()).isEqualTo(2);
    // Products never count as services.
    assertThat(res.topServices())
        .extracting(ClientSummaryResponse.TopService::serviceName)
        .doesNotContain("Shampoo");
    assertThat(res.professionalRanking())
        .extracting(ClientSummaryResponse.ProfessionalRank::fullName)
        .containsExactly("Ana", "Laura");
    assertThat(res.professionalRanking().get(0).serviceCount()).isEqualTo(3);
  }

  @Test
  void topServicesCountTheQuantityBilledAndKeepSameNamedServicesApart() {
    Professional ana = prof(1, "Ana", true);
    SalonService cut = item("Corte", ServiceKind.SERVICE);
    SalonService twinCut = item("Corte", ServiceKind.SERVICE);
    invoice(10, 300, line(cut, ana, 100L, 3));
    invoice(20, 100, line(twinCut, ana, 100L, 1));

    ClientSummaryResponse res = service.getSummary(TENANT, CLIENT);

    assertThat(res.topServices()).hasSize(2);
    assertThat(res.topServices().get(0).count()).isEqualTo(3);
    assertThat(res.topServices().get(1).count()).isEqualTo(1);
  }

  @Test
  void lastServicesShowWhatWasChargedForTheLine() {
    Professional ana = prof(1, "Ana", true);
    SalonService cut = item("Corte", ServiceKind.SERVICE);
    invoice(10, 200, line(cut, ana, 100L, 2));

    ClientSummaryResponse res = service.getSummary(TENANT, CLIENT);

    assertThat(res.lastServices()).hasSize(1);
    assertThat(res.lastServices().get(0).price()).isEqualByComparingTo("200");
  }

  @Test
  void aLineWithoutProfessionalTakesItFromTheFichaThatTheInvoiceClosed() {
    Professional laura = prof(1, "Laura", true);
    SalonService cut = item("Corte", ServiceKind.SERVICE);
    // An older invoice: its line carries no professional, but the ficha it closed names Laura.
    invoice(10, 100, line(cut, null, 100L, 1));
    ServiceRecord ficha = new ServiceRecord();
    ServiceRecordLine fichaLine = new ServiceRecordLine();
    fichaLine.setSalonService(cut);
    fichaLine.setProfessional(laura);
    ficha.getLines().add(fichaLine);
    invoices.get(0).setServiceRecord(ficha);

    ClientSummaryResponse res = service.getSummary(TENANT, CLIENT);

    assertThat(res.professionalRanking())
        .extracting(ClientSummaryResponse.ProfessionalRank::fullName)
        .containsExactly("Laura");
    assertThat(res.usualProfessionals()).hasSize(1);
    assertThat(res.lastServices().get(0).professionalName()).isEqualTo("Laura");
  }

  @Test
  void emptyHistoryHasEmptyRadiography() {
    ClientSummaryResponse res = service.getSummary(TENANT, CLIENT);
    assertThat(res.topServices()).isEmpty();
    assertThat(res.professionalRanking()).isEmpty();
  }

  @Test
  void unknownClientIs404() {
    when(clientRepository.findByIdAndTenant_Id(CLIENT, TENANT)).thenReturn(Optional.empty());
    assertThatThrownBy(() -> service.getSummary(TENANT, CLIENT))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("CLIENT_NOT_FOUND");
  }
}
