package com.cursorpoc.backend.repository;

import static org.assertj.core.api.Assertions.assertThat;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.AppUser;
import com.cursorpoc.backend.domain.CashSession;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.FiscalStamp;
import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.InvoiceLine;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceCategory;
import com.cursorpoc.backend.domain.ServiceRecord;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.Tier;
import com.cursorpoc.backend.domain.enums.InvoiceStatus;
import com.cursorpoc.backend.domain.enums.ServiceRecordStatus;
import com.cursorpoc.backend.domain.enums.SifenSubmissionStatus;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.service.ClientSummaryService;
import com.cursorpoc.backend.web.dto.ClientSummaryResponse;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.List;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

/**
 * Client "Historial" (HU-67) against the real JPA mapping: the summary is built from ISSUED
 * invoices — with or without a ficha, SIFEN-rejected ones included, voided ones never — and the
 * visit count does not include a ficha whose invoice was voided.
 */
@SpringBootTest
@ActiveProfiles("test")
@Transactional
class ClientSummaryInvoicesIntegrationTest {

  @Autowired private TierRepository tierRepository;
  @Autowired private TenantRepository tenantRepository;
  @Autowired private AppUserRepository appUserRepository;
  @Autowired private FiscalStampRepository fiscalStampRepository;
  @Autowired private CashSessionRepository cashSessionRepository;
  @Autowired private ClientRepository clientRepository;
  @Autowired private ProfessionalRepository professionalRepository;
  @Autowired private ServiceCategoryRepository serviceCategoryRepository;
  @Autowired private SalonServiceRepository salonServiceRepository;
  @Autowired private ServiceRecordRepository serviceRecordRepository;
  @Autowired private InvoiceRepository invoiceRepository;

  private int nextNumber = 1;

  private record World(
      Tenant tenant,
      FiscalStamp stamp,
      CashSession session,
      Client client,
      Professional professional,
      SalonService service) {}

  private World world;
  private ClientSummaryService summaryService;

  @BeforeEach
  void setUp() {
    world = newWorld();
    summaryService =
        new ClientSummaryService(clientRepository, invoiceRepository, new FemmeTimeProperties());
  }

  @Test
  void summaryCountsEveryIssuedInvoiceIncludingOnesWithoutFichaAndRejectedByTheTaxOffice() {
    invoice(world, null, InvoiceStatus.ISSUED, null, 80_000, 2);
    // "Requiere atención": SIFEN rejected the document, but the sale was charged.
    invoice(world, null, InvoiceStatus.ISSUED, SifenSubmissionStatus.REJECTED, 1_000_000, 10);
    ServiceRecord ficha = serviceRecord(world);
    invoice(world, ficha, InvoiceStatus.ISSUED, SifenSubmissionStatus.APPROVED, 230_000, 30);
    // Voided: never counted.
    invoice(world, null, InvoiceStatus.VOIDED, null, 500_000, 3);

    ClientSummaryResponse res = summaryService.getSummary(tenantId(), clientId());

    assertThat(res.spentLast12Months()).isEqualByComparingTo("1310000");
    assertThat(res.averageTicketLast12Months()).isEqualByComparingTo("436667");
    assertThat(res.topServices()).hasSize(1);
    assertThat(res.topServices().get(0).count()).isEqualTo(3);
    assertThat(res.lastServices()).hasSize(3);
    assertThat(res.lastVisitAt()).isNotNull();
  }

  @Test
  void aFichaWhoseInvoiceWasVoidedIsNotAVisit() {
    ServiceRecord kept = serviceRecord(world);
    invoice(world, kept, InvoiceStatus.ISSUED, null, 100_000, 5);
    ServiceRecord voided = serviceRecord(world);
    invoice(world, voided, InvoiceStatus.VOIDED, null, 100_000, 4);
    invoiceRepository.flush();

    List<Object[]> rows =
        serviceRecordRepository.countByClientIds(
            tenantId(), ServiceRecordStatus.CLOSED, List.of(clientId()));

    assertThat(rows).hasSize(1);
    assertThat(((Number) rows.get(0)[1]).intValue()).isEqualTo(1);
  }

  private long tenantId() {
    return world.tenant().getId();
  }

  private long clientId() {
    return world.client().getId();
  }

  // ── helpers ─────────────────────────────────────────────────────────────────────────────────

  private World newWorld() {
    String n = String.valueOf(System.nanoTime());
    Tier tier = new Tier();
    tier.setName("Tier " + n);
    tier = tierRepository.save(tier);
    Tenant tenant = new Tenant();
    tenant.setName("Tenant " + n);
    tenant.setTier(tier);
    tenant = tenantRepository.save(tenant);

    AppUser user = new AppUser();
    user.setTenant(tenant);
    user.setEmail("agenda" + n + "@example.com");
    user.setPasswordHash("irrelevant-hash-value");
    user.setRole(UserRole.ADMIN);
    user.setEnabled(true);
    user = appUserRepository.save(user);

    FiscalStamp stamp = new FiscalStamp();
    stamp.setTenant(tenant);
    stamp.setStampNumber("ST-" + n);
    stamp.setValidFrom(LocalDate.of(2026, 1, 1));
    stamp.setRangeFrom(1);
    stamp.setNextEmissionNumber(1);
    stamp.setActive(true);
    stamp = fiscalStampRepository.save(stamp);

    CashSession session = new CashSession();
    session.setTenant(tenant);
    session.setOpenedByUser(user);
    session.setOpenedAt(Instant.now());
    session.setOpeningCashAmount(BigDecimal.ZERO);
    session = cashSessionRepository.save(session);

    Client client = new Client();
    client.setTenant(tenant);
    client.setFullName("Cliente " + n);
    client.setActive(true);
    client = clientRepository.save(client);

    Professional professional = new Professional();
    professional.setTenant(tenant);
    professional.setFullName("Profesional " + n);
    professional.setActive(true);
    professional = professionalRepository.save(professional);

    ServiceCategory category = new ServiceCategory();
    category.setTenant(tenant);
    category.setName("Cat " + n);
    category.setActive(true);
    category = serviceCategoryRepository.save(category);

    SalonService service = new SalonService();
    service.setTenant(tenant);
    service.setCategory(category);
    service.setName("Corte " + n);
    service.setPriceMinor(new BigDecimal("50000"));
    service.setDurationMinutes(30);
    service.setActive(true);
    service = salonServiceRepository.save(service);

    return new World(tenant, stamp, session, client, professional, service);
  }

  private ServiceRecord serviceRecord(World w) {
    ServiceRecord r = new ServiceRecord();
    r.setTenant(w.tenant());
    r.setClient(w.client());
    r.setStatus(ServiceRecordStatus.CLOSED);
    r.setTotalAmount(new BigDecimal("50000"));
    r.setCreatedAt(Instant.now());
    r.setClosedAt(Instant.now());
    return serviceRecordRepository.save(r);
  }

  private Invoice invoice(
      World w,
      ServiceRecord ficha,
      InvoiceStatus status,
      SifenSubmissionStatus sifen,
      long total,
      long daysAgo) {
    Invoice invoice = new Invoice();
    invoice.setTenant(w.tenant());
    invoice.setClient(w.client());
    invoice.setFiscalStamp(w.stamp());
    invoice.setCashSession(w.session());
    invoice.setInvoiceNumber(nextNumber++);
    invoice.setStatus(status);
    invoice.setSifenSubmissionStatus(sifen);
    invoice.setSubtotal(BigDecimal.valueOf(total));
    invoice.setTotal(BigDecimal.valueOf(total));
    invoice.setIssuedAt(Instant.now().minus(daysAgo, ChronoUnit.DAYS));
    invoice.setServiceRecord(ficha);
    InvoiceLine line = new InvoiceLine();
    line.setInvoice(invoice);
    line.setSalonService(w.service());
    line.setProfessional(w.professional());
    line.setDescription("Corte");
    line.setQuantity(1);
    line.setUnitPrice(BigDecimal.valueOf(total));
    line.setLineTotal(BigDecimal.valueOf(total));
    invoice.getLines().add(line);
    return invoiceRepository.save(invoice);
  }
}
