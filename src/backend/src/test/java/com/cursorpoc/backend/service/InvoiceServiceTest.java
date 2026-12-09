package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyBoolean;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.CashSession;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.FiscalStamp;
import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.enums.DiscountType;
import com.cursorpoc.backend.domain.enums.InvoiceStatus;
import com.cursorpoc.backend.domain.enums.SifenSubmissionStatus;
import com.cursorpoc.backend.repository.BusinessProfileRepository;
import com.cursorpoc.backend.repository.CashSessionRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.FiscalStampRepository;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceRecordRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.stock.InvoiceStockEvent;
import com.cursorpoc.backend.web.dto.InvoiceCorrectionRequest;
import com.cursorpoc.backend.web.dto.InvoiceCreateRequest;
import com.cursorpoc.backend.web.dto.InvoiceLineRequest;
import com.cursorpoc.backend.web.dto.InvoicePaymentAllocationRequest;
import com.cursorpoc.backend.web.dto.InvoiceResponse;
import com.cursorpoc.backend.web.dto.InvoiceVoidRequest;
import com.cursorpoc.backend.web.dto.PagedInvoicesResponse;
import java.math.BigDecimal;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.PageImpl;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

@ExtendWith(MockitoExtension.class)
class InvoiceServiceTest {

  @Mock private InvoiceRepository invoiceRepository;
  @Mock private CashSessionRepository cashSessionRepository;
  @Mock private FiscalStampRepository fiscalStampRepository;
  @Mock private ClientRepository clientRepository;
  @Mock private TenantRepository tenantRepository;
  @Mock private SalonServiceRepository salonServiceRepository;
  @Mock private BusinessProfileRepository businessProfileRepository;
  @Mock private ServiceRecordRepository serviceRecordRepository;
  @Mock private com.cursorpoc.backend.repository.AppointmentRepository appointmentRepository;
  @Mock private SifenInvoiceHeaderService sifenInvoiceHeaderService;
  @Mock private SifenNumberVoidingService sifenNumberVoidingService;
  @Mock private SifenInvoiceSubmissionPersistenceService sifenSubmissionPersistence;

  // SIFEN HU-10: a real instance (via @Spy, not @Mock) so @InjectMocks' constructor injection
  // resolves this new dependency to something whose zoneId() actually works, same as every other
  // SIFEN service test that just does `new FemmeTimeProperties()` directly (e.g.
  // SifenInvoiceSubmissionServiceTest) — this test just can't do that construction manually because
  // it relies on @InjectMocks for the rest of InvoiceService's dependencies.
  @Spy private FemmeTimeProperties timeProperties = new FemmeTimeProperties();

  // Issue #268: a real (no-op backed) instance, same @Spy-for-@InjectMocks reason as above.
  @Spy
  private BusinessMetrics businessMetrics =
      new BusinessMetrics(io.opentelemetry.api.OpenTelemetry.noop());

  @InjectMocks private InvoiceService invoiceService;

  private Tenant tenant;
  private CashSession openSession;
  private FiscalStamp activeStamp;

  @BeforeEach
  void setUp() {
    tenant = new Tenant();
    tenant.setId(1L);
    tenant.setName("Demo");

    openSession = new CashSession();
    openSession.setId(10L);
    openSession.setTenant(tenant);

    activeStamp = new FiscalStamp();
    activeStamp.setId(5L);
    activeStamp.setTenant(tenant);
    activeStamp.setStampNumber("12345678");
    activeStamp.setValidFrom(LocalDate.now().minusDays(10));
    activeStamp.setValidUntil(LocalDate.now().plusDays(365));
    activeStamp.setRangeFrom(1);
    activeStamp.setRangeTo(9999999);
    activeStamp.setNextEmissionNumber(1);
    activeStamp.setActive(true);

    // Issue #205 AC-1: default no-op — nothing to skip unless a test stubs an approved voided
    // range covering the candidate number.
    lenient()
        .when(sifenNumberVoidingService.skipApprovedVoidedNumbers(anyLong(), anyLong(), anyInt()))
        .thenAnswer(invocation -> invocation.getArgument(2));
  }

  @Test
  void issueInvoice_success_singlePaymentCash() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class)))
        .thenAnswer(
            inv -> {
              Invoice i = inv.getArgument(0);
              i.setId(100L);
              return i;
            });

    var line = new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.id()).isEqualTo(100L);
    assertThat(result.invoiceNumber()).isEqualTo(1);
    assertThat(result.invoiceNumberFormatted()).isEqualTo("0000001");
    assertThat(result.subtotal()).isEqualByComparingTo(new BigDecimal("50000.00"));
    assertThat(result.total()).isEqualByComparingTo(new BigDecimal("50000.00"));
    assertThat(result.status()).isEqualTo(InvoiceStatus.ISSUED.name());
    assertThat(result.discountType()).isEqualTo(DiscountType.NONE.name());
    assertThat(result.lines()).hasSize(1);
    assertThat(result.payments()).hasSize(1);

    // Verify stamp incremented
    assertThat(activeStamp.getNextEmissionNumber()).isEqualTo(2);
    assertThat(activeStamp.isLockedAfterInvoice()).isTrue();
  }

  /** Issue #290: a stamp without "fin de vigencia" / "número hasta" can still issue invoices. */
  @Test
  void issueInvoice_stampWithoutValidUntilOrRangeTo_succeeds() {
    activeStamp.setValidUntil(null);
    activeStamp.setRangeTo(null);
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class)))
        .thenAnswer(
            inv -> {
              Invoice i = inv.getArgument(0);
              i.setId(100L);
              return i;
            });

    var line = new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.invoiceNumber()).isEqualTo(1);
    assertThat(activeStamp.getNextEmissionNumber()).isEqualTo(2);
  }

  /**
   * Issue #205 AC-1: the counter's next number (1) falls inside an already SIFEN-approved voided
   * range (1-3) — {@code issueInvoice} must skip past the whole range instead of assigning a
   * permanently-dead number, landing on 4 (the first free number after it).
   */
  @Test
  void issueInvoice_nextNumberInsideApprovedVoidedRange_skipsPastIt() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(sifenNumberVoidingService.skipApprovedVoidedNumbers(1L, 5L, 1)).thenReturn(4);
    when(invoiceRepository.save(any(Invoice.class)))
        .thenAnswer(
            inv -> {
              Invoice i = inv.getArgument(0);
              i.setId(100L);
              return i;
            });

    var line = new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.invoiceNumber()).isEqualTo(4);
    assertThat(activeStamp.getNextEmissionNumber()).isEqualTo(5);
  }

  /**
   * Issue #96: a client is selected but display name and RUC are left blank — both must stay blank
   * on the invoice (the PDF layer prints "Sin nombre" / a blank RUC), not silently fall back to the
   * client's profile name/RUC.
   */
  @Test
  void issueInvoice_clientSelectedBlankDisplayNameAndRuc_staysBlank() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    Client client = new Client();
    client.setId(7L);
    client.setTenant(tenant);
    client.setFullName("Ana García");
    client.setRuc("80000005-6");
    when(clientRepository.findByIdAndTenant_Id(7L, 1L)).thenReturn(Optional.of(client));

    when(invoiceRepository.save(any(Invoice.class)))
        .thenAnswer(
            inv -> {
              Invoice i = inv.getArgument(0);
              i.setId(101L);
              return i;
            });

    var line = new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            7L, "  ", "  ", null, null, List.of(line), List.of(payment), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.clientId()).isEqualTo(7L);
    assertThat(result.clientDisplayName()).isNull();
    assertThat(result.clientRucOverride()).isNull();
  }

  @Test
  void issueInvoice_withFixedDiscount() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "Color", 1, new BigDecimal("100000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("DEBIT_CARD", new BigDecimal("90000.00"), "VISA", null);
    var request =
        new InvoiceCreateRequest(
            null,
            null,
            null,
            "FIXED",
            new BigDecimal("10000.00"),
            List.of(line),
            List.of(payment),
            null,
            null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.subtotal()).isEqualByComparingTo(new BigDecimal("100000.00"));
    assertThat(result.discountType()).isEqualTo(DiscountType.FIXED.name());
    assertThat(result.total()).isEqualByComparingTo(new BigDecimal("90000.00"));
  }

  @Test
  void issueInvoice_withPercentDiscount() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "Mani", 1, new BigDecimal("200000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("180000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null,
            null,
            null,
            "PERCENT",
            new BigDecimal("10"),
            List.of(line),
            List.of(payment),
            null,
            null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.total()).isEqualByComparingTo(new BigDecimal("180000.00"));
  }

  @Test
  void issueInvoice_withDiscountTypeButNoAmount_storesNoDiscount() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "Mani", 1, new BigDecimal("200000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("200000.00"), null, null);
    // «Descuento sobre factura» chosen as percent but left without a value (or 0).
    for (BigDecimal value : new BigDecimal[] {null, BigDecimal.ZERO}) {
      var request =
          new InvoiceCreateRequest(
              null, null, null, "PERCENT", value, List.of(line), List.of(payment), null, null);

      InvoiceResponse result = invoiceService.issueInvoice(1L, request);

      assertThat(result.discountType()).isEqualTo(DiscountType.NONE.name());
      assertThat(result.discountValue()).isNull();
      assertThat(result.total()).isEqualByComparingTo(new BigDecimal("200000.00"));
    }
  }

  @Test
  void issueInvoice_multiplePayments_success() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "Service", 1, new BigDecimal("100000.00"), null, null);
    var p1 = new InvoicePaymentAllocationRequest("CASH", new BigDecimal("60000.00"), null, null);
    var p2 =
        new InvoicePaymentAllocationRequest(
            "CREDIT_CARD", new BigDecimal("40000.00"), "VISA", null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(p1, p2), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.payments()).hasSize(2);
    assertThat(result.total()).isEqualByComparingTo(new BigDecimal("100000.00"));
  }

  @Test
  void issueInvoice_paymentSumMismatch_throwsBadRequest() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    var line = new InvoiceLineRequest(null, "Service", 1, new BigDecimal("100000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("99000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            ex -> {
              ResponseStatusException rse = (ResponseStatusException) ex;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(rse.getReason()).isEqualTo("PAYMENT_SUM_MISMATCH");
            });
  }

  /**
   * Issue #170: SIFEN rejects card payments missing the mandatory E7.1.1/gPagTarCD group — the card
   * brand must be captured at issuance so it can always be emitted.
   */
  @Test
  void issueInvoice_creditCardPaymentWithoutBrand_throwsBadRequest() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    var line = new InvoiceLineRequest(null, "Service", 1, new BigDecimal("100000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CREDIT_CARD", new BigDecimal("100000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            ex -> {
              ResponseStatusException rse = (ResponseStatusException) ex;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(rse.getReason()).isEqualTo("CARD_BRAND_REQUIRED");
            });
  }

  @Test
  void issueInvoice_debitCardPaymentWithOtherBrandButNoDescription_throwsBadRequest() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    var line = new InvoiceLineRequest(null, "Service", 1, new BigDecimal("100000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest(
            "DEBIT_CARD", new BigDecimal("100000.00"), "OTHER", "  ");
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            ex -> {
              ResponseStatusException rse = (ResponseStatusException) ex;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(rse.getReason()).isEqualTo("CARD_BRAND_OTHER_DESCRIPTION_REQUIRED");
            });
  }

  @Test
  void issueInvoice_debitCardPaymentWithOtherBrandAndDescription_succeeds() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "Service", 1, new BigDecimal("100000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest(
            "DEBIT_CARD", new BigDecimal("100000.00"), "OTHER", "Union Pay");
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.payments()).hasSize(1);
    assertThat(result.payments().get(0).cardBrand()).isEqualTo("OTHER");
    assertThat(result.payments().get(0).cardBrandOtherDescription()).isEqualTo("Union Pay");
  }

  @Test
  void issueInvoice_withTipsAmount_paymentsMustCoverTotalPlusTips() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    var line = new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null);
    var paymentWithoutTip =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var requestMissingTip =
        new InvoiceCreateRequest(
            null,
            null,
            null,
            null,
            null,
            List.of(line),
            List.of(paymentWithoutTip),
            null,
            new BigDecimal("10000.00"));

    // Issue #384: the payments must add up to total + tip — paying only the 50000 fiscal total,
    // without the 10000 tip, is rejected.
    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, requestMissingTip))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            ex -> {
              ResponseStatusException rse = (ResponseStatusException) ex;
              assertThat(rse.getReason()).isEqualTo("PAYMENT_SUM_MISMATCH");
            });

    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));
    var paymentCoveringTotalAndTip =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("60000.00"), null, null);
    var requestOk =
        new InvoiceCreateRequest(
            null,
            null,
            null,
            null,
            null,
            List.of(line),
            List.of(paymentCoveringTotalAndTip),
            null,
            new BigDecimal("10000.00"));

    InvoiceResponse result = invoiceService.issueInvoice(1L, requestOk);

    // Tips are collected/stored but never touch the fiscal subtotal/total; the payments cover
    // total + tip.
    assertThat(result.total()).isEqualByComparingTo(new BigDecimal("50000.00"));
    assertThat(result.tipsAmount()).isEqualByComparingTo(new BigDecimal("10000.00"));
  }

  @Test
  void issueInvoice_withServiceRecordId_closesLinkedFichaAndLinksInvoice() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    com.cursorpoc.backend.domain.ServiceRecord serviceRecord =
        new com.cursorpoc.backend.domain.ServiceRecord();
    serviceRecord.setId(200L);
    serviceRecord.setTenant(tenant);
    serviceRecord.setStatus(com.cursorpoc.backend.domain.enums.ServiceRecordStatus.OPEN);
    when(serviceRecordRepository.findByIdAndTenant_Id(200L, 1L))
        .thenReturn(Optional.of(serviceRecord));
    when(invoiceRepository.existsByServiceRecord_Id(200L)).thenReturn(false);

    var line = new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), 200L, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.serviceRecordId()).isEqualTo(200L);
    assertThat(serviceRecord.getStatus())
        .isEqualTo(com.cursorpoc.backend.domain.enums.ServiceRecordStatus.CLOSED);
    assertThat(serviceRecord.getClosedAt()).isNotNull();
  }

  private void stubIssuance() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    org.mockito.Mockito.lenient()
        .when(invoiceRepository.save(any(Invoice.class)))
        .thenAnswer(inv -> inv.getArgument(0));
  }

  private InvoiceCreateRequest requestForTurno(Long serviceRecordId, Long appointmentId) {
    var line = new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    return new InvoiceCreateRequest(
        null,
        null,
        null,
        null,
        null,
        null,
        List.of(line),
        List.of(payment),
        serviceRecordId,
        null,
        null,
        null,
        null,
        null,
        null,
        appointmentId);
  }

  private com.cursorpoc.backend.domain.Appointment turno(
      long id, com.cursorpoc.backend.domain.enums.AppointmentStatus status) {
    var a = new com.cursorpoc.backend.domain.Appointment();
    a.setId(id);
    a.setTenant(tenant);
    a.setStatus(status);
    return a;
  }

  @Test
  void issueInvoice_forAFichaOfATurno_linksAndCompletesTheTurno() {
    stubIssuance();
    var appt = turno(70L, com.cursorpoc.backend.domain.enums.AppointmentStatus.IN_PROGRESS);
    var record = new com.cursorpoc.backend.domain.ServiceRecord();
    record.setId(210L);
    record.setTenant(tenant);
    record.setStatus(com.cursorpoc.backend.domain.enums.ServiceRecordStatus.OPEN);
    record.getAppointments().add(appt);
    when(serviceRecordRepository.findByIdAndTenant_Id(210L, 1L)).thenReturn(Optional.of(record));

    invoiceService.issueInvoice(1L, requestForTurno(210L, null));

    assertThat(appt.getStatus())
        .isEqualTo(com.cursorpoc.backend.domain.enums.AppointmentStatus.COMPLETED);
    org.mockito.ArgumentCaptor<Invoice> saved = org.mockito.ArgumentCaptor.forClass(Invoice.class);
    org.mockito.Mockito.verify(invoiceRepository).save(saved.capture());
    assertThat(saved.getValue().getAppointment()).isSameAs(appt);
  }

  @Test
  void issueInvoice_forAFichaOfSeveralTurnos_completesAllAndLinksTheEarliest() {
    stubIssuance();
    var first = turno(80L, com.cursorpoc.backend.domain.enums.AppointmentStatus.IN_PROGRESS);
    first.setStartAt(java.time.Instant.parse("2026-11-05T14:00:00Z"));
    var second = turno(81L, com.cursorpoc.backend.domain.enums.AppointmentStatus.CONFIRMED);
    second.setStartAt(java.time.Instant.parse("2026-11-05T16:00:00Z"));
    var record = new com.cursorpoc.backend.domain.ServiceRecord();
    record.setId(211L);
    record.setTenant(tenant);
    record.setStatus(com.cursorpoc.backend.domain.enums.ServiceRecordStatus.OPEN);
    record.getAppointments().add(second);
    record.getAppointments().add(first);
    when(serviceRecordRepository.findByIdAndTenant_Id(211L, 1L)).thenReturn(Optional.of(record));

    invoiceService.issueInvoice(1L, requestForTurno(211L, null));

    assertThat(first.getStatus())
        .isEqualTo(com.cursorpoc.backend.domain.enums.AppointmentStatus.COMPLETED);
    assertThat(second.getStatus())
        .isEqualTo(com.cursorpoc.backend.domain.enums.AppointmentStatus.COMPLETED);
    org.mockito.ArgumentCaptor<Invoice> saved = org.mockito.ArgumentCaptor.forClass(Invoice.class);
    org.mockito.Mockito.verify(invoiceRepository).save(saved.capture());
    assertThat(saved.getValue().getAppointment()).isSameAs(first);
  }

  @Test
  void issueInvoice_forATurnoWithoutFicha_linksAndCompletesIt() {
    stubIssuance();
    var appt = turno(71L, com.cursorpoc.backend.domain.enums.AppointmentStatus.CONFIRMED);
    when(appointmentRepository.findByIdAndTenant_Id(71L, 1L)).thenReturn(Optional.of(appt));

    invoiceService.issueInvoice(1L, requestForTurno(null, 71L));

    assertThat(appt.getStatus())
        .isEqualTo(com.cursorpoc.backend.domain.enums.AppointmentStatus.COMPLETED);
    org.mockito.ArgumentCaptor<Invoice> saved = org.mockito.ArgumentCaptor.forClass(Invoice.class);
    org.mockito.Mockito.verify(invoiceRepository).save(saved.capture());
    assertThat(saved.getValue().getAppointment()).isSameAs(appt);
  }

  @Test
  void issueInvoice_forATurnoAlreadyInvoiced_throwsConflict() {
    stubIssuance();
    var appt = turno(72L, com.cursorpoc.backend.domain.enums.AppointmentStatus.COMPLETED);
    when(appointmentRepository.findByIdAndTenant_Id(72L, 1L)).thenReturn(Optional.of(appt));
    when(invoiceRepository.existsByAppointment_IdAndStatus(
            72L, com.cursorpoc.backend.domain.enums.InvoiceStatus.ISSUED))
        .thenReturn(true);

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, requestForTurno(null, 72L)))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("APPOINTMENT_ALREADY_INVOICED");
  }

  @Test
  void issueInvoice_forACancelledTurno_doesNotReviveIt() {
    stubIssuance();
    var appt = turno(73L, com.cursorpoc.backend.domain.enums.AppointmentStatus.CANCELLED);
    when(appointmentRepository.findByIdAndTenant_Id(73L, 1L)).thenReturn(Optional.of(appt));

    invoiceService.issueInvoice(1L, requestForTurno(null, 73L));

    assertThat(appt.getStatus())
        .isEqualTo(com.cursorpoc.backend.domain.enums.AppointmentStatus.CANCELLED);
  }

  @Test
  void issueInvoice_withServiceRecordId_alreadyInvoiced_throwsConflict() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    com.cursorpoc.backend.domain.ServiceRecord serviceRecord =
        new com.cursorpoc.backend.domain.ServiceRecord();
    serviceRecord.setId(201L);
    serviceRecord.setTenant(tenant);
    serviceRecord.setStatus(com.cursorpoc.backend.domain.enums.ServiceRecordStatus.OPEN);
    when(serviceRecordRepository.findByIdAndTenant_Id(201L, 1L))
        .thenReturn(Optional.of(serviceRecord));
    when(invoiceRepository.existsByServiceRecord_Id(201L)).thenReturn(true);

    var line = new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), 201L, null);

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            ex -> {
              ResponseStatusException rse = (ResponseStatusException) ex;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
              assertThat(rse.getReason()).isEqualTo("SERVICE_RECORD_ALREADY_INVOICED");
            });
  }

  @Test
  void issueInvoice_noCashSession_throwsConflict() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.empty());

    var line = new InvoiceLineRequest(null, "Service", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            ex -> {
              ResponseStatusException rse = (ResponseStatusException) ex;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
              assertThat(rse.getReason()).isEqualTo("CASH_SESSION_NOT_OPEN");
            });
  }

  @Test
  void issueInvoice_noActiveFiscalStamp_throwsConflict() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L)).thenReturn(Optional.empty());

    var line = new InvoiceLineRequest(null, "Service", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            ex -> {
              ResponseStatusException rse = (ResponseStatusException) ex;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
              assertThat(rse.getReason()).isEqualTo("NO_ACTIVE_FISCAL_STAMP");
            });
  }

  @Test
  void voidInvoice_success() {
    Invoice invoice = buildIssuedInvoice();
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result =
        invoiceService.voidInvoice(1L, 100L, new InvoiceVoidRequest("Error en factura"));

    assertThat(result.status()).isEqualTo(InvoiceStatus.VOIDED.name());
    assertThat(result.voidReason()).isEqualTo("Error en factura");
  }

  /** Stock (HU-63): issuing publishes the event the outbox listener turns into a SALE. */
  @Test
  void issueInvoice_publishesStockIssuedEvent() {
    List<Object> published = new ArrayList<>();
    invoiceService.setApplicationEventPublisher(published::add);
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class)))
        .thenAnswer(
            inv -> {
              Invoice i = inv.getArgument(0);
              i.setId(100L);
              return i;
            });
    var line = new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);

    invoiceService.issueInvoice(
        1L,
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null));

    assertThat(published)
        .singleElement()
        .isInstanceOfSatisfying(
            InvoiceStockEvent.class,
            e -> {
              assertThat(e.kind()).isEqualTo(InvoiceStockEvent.Kind.ISSUED);
              assertThat(e.invoice().getId()).isEqualTo(100L);
            });
  }

  /** Stock (HU-64): voiding publishes the event the outbox listener turns into a REVERSE. */
  @Test
  void voidInvoice_publishesStockVoidedEvent() {
    List<Object> published = new ArrayList<>();
    invoiceService.setApplicationEventPublisher(published::add);
    Invoice invoice = buildIssuedInvoice();
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    invoiceService.voidInvoice(1L, 100L, new InvoiceVoidRequest("Error en factura"));

    assertThat(published)
        .singleElement()
        .isInstanceOfSatisfying(
            InvoiceStockEvent.class,
            e -> {
              assertThat(e.kind()).isEqualTo(InvoiceStockEvent.Kind.VOIDED);
              assertThat(e.reason()).isEqualTo("Error en factura");
            });
  }

  @Test
  void voidInvoice_sessionClosed_throwsConflict() {
    Invoice invoice = buildIssuedInvoice();
    invoice.getCashSession().setClosedAt(Instant.now());
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    assertThatThrownBy(() -> invoiceService.voidInvoice(1L, 100L, new InvoiceVoidRequest("Reason")))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            ex -> {
              ResponseStatusException rse = (ResponseStatusException) ex;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
              assertThat(rse.getReason()).isEqualTo("CASH_SESSION_CLOSED_CANNOT_VOID");
            });
  }

  @Test
  void voidInvoice_alreadyVoided_throwsConflict() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setStatus(InvoiceStatus.VOIDED);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    assertThatThrownBy(() -> invoiceService.voidInvoice(1L, 100L, new InvoiceVoidRequest("Reason")))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            ex -> {
              ResponseStatusException rse = (ResponseStatusException) ex;
              assertThat(rse.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
              assertThat(rse.getReason()).isEqualTo("INVOICE_ALREADY_VOIDED");
            });
  }

  /**
   * SIFEN HU-09: {@code sifenVerificationUrl} in the response must be exactly whatever HU-08
   * persisted on {@code Invoice.sifenQrUrl} at submission time — the same URL encoded in the KuDE's
   * QR code — with no gating on the invoice's current SIFEN status (AC-05: this must keep working
   * for a cancelled invoice too, once that state exists).
   */
  @Test
  void getInvoice_exposesTheSameUrlPersistedAsSifenQrUrl() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenQrUrl("https://ekuatia.set.gov.py/consultas-test/qr?nVersion=150&Id=abc");
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenVerificationUrl())
        .isEqualTo("https://ekuatia.set.gov.py/consultas-test/qr?nVersion=150&Id=abc");
  }

  @Test
  void getInvoice_withoutSifenSubmission_sifenVerificationUrlIsNull() {
    Invoice invoice = buildIssuedInvoice();
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenVerificationUrl()).isNull();
  }

  /**
   * SIFEN HU-10 AC-02: the deadline exposed to the frontend must be exactly {@code sifenSubmittedAt
   * + 48h}, converted through the business zone — the same instant {@code
   * SifenInvoiceCancellationService} itself checks.
   */
  @Test
  void getInvoice_approvedInvoice_exposesTheCancellationDeadline48hAfterSubmission() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.APPROVED);
    java.time.LocalDateTime submittedAt = java.time.LocalDateTime.of(2026, 7, 28, 10, 0, 0);
    invoice.setSifenSubmittedAt(submittedAt);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenCancellationDeadlineAt())
        .isEqualTo(
            submittedAt.plusHours(48).atZone(java.time.ZoneId.of("America/Asuncion")).toInstant());
  }

  /**
   * Issue #145: mirrors the deadline field above, but offset by {@code MINIMUM_CANCELLATION_DELAY}
   * instead of the 48h window — the instant from which cancellation actually becomes accepted.
   */
  @Test
  void getInvoice_approvedInvoice_exposesTheCancellationAvailableAtAfterMinimumDelay() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.APPROVED);
    java.time.LocalDateTime submittedAt = java.time.LocalDateTime.of(2026, 7, 28, 10, 0, 0);
    invoice.setSifenSubmittedAt(submittedAt);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenCancellationAvailableAt())
        .isEqualTo(
            submittedAt
                .plus(SifenInvoiceCancellationService.MINIMUM_CANCELLATION_DELAY)
                .atZone(java.time.ZoneId.of("America/Asuncion"))
                .toInstant());
  }

  @Test
  void getInvoice_pendingVerificationInvoice_hasNoCancellationDeadline() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.PENDING_VERIFICATION);
    invoice.setSifenSubmittedAt(null);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenCancellationDeadlineAt()).isNull();
    assertThat(result.sifenCancellationAvailableAt()).isNull();
  }

  /** AC-05: once cancelled, no more deadline is exposed — the option is gone for good. */
  @Test
  void getInvoice_cancelledInvoice_hasNoCancellationDeadlineButExposesTheAuditTrail() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.CANCELLED);
    invoice.setSifenSubmittedAt(java.time.LocalDateTime.now().minusHours(2));
    java.time.LocalDateTime requestedAt = java.time.LocalDateTime.of(2026, 7, 28, 11, 30, 0);
    invoice.setSifenCancellationRequestedAt(requestedAt);
    invoice.setSifenCancellationRequestedByEmail("isabelzymanscki@gmail.com");
    invoice.setSifenCancellationReason("Error en el monto facturado");
    invoice.setSifenCancellationResultCode("0600");
    invoice.setSifenCancellationMessage("Evento registrado correctamente");
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenCancellationDeadlineAt()).isNull();
    assertThat(result.sifenCancellationAvailableAt()).isNull();
    assertThat(result.sifenCancellationRequestedAt())
        .isEqualTo(requestedAt.atZone(java.time.ZoneId.of("America/Asuncion")).toInstant());
    assertThat(result.sifenCancellationRequestedByEmail()).isEqualTo("isabelzymanscki@gmail.com");
    assertThat(result.sifenCancellationReason()).isEqualTo("Error en el monto facturado");
    assertThat(result.sifenCancellationMessage()).isEqualTo("Evento registrado correctamente");
  }

  /**
   * SIFEN HU-11 AC-01: the "identify client" option is only exposed when the invoice is approved,
   * has no client data, and hasn't already been identified.
   */
  @Test
  void getInvoice_approvedInvoiceWithoutClientData_exposesClientIdentificationEligible() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.APPROVED);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));
    when(sifenInvoiceHeaderService.isReceiverUnidentified(invoice)).thenReturn(true);

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenClientIdentificationEligible()).isTrue();
  }

  @Test
  void getInvoice_pendingVerificationInvoice_isNotEligibleForClientIdentification() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.PENDING_VERIFICATION);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenClientIdentificationEligible()).isFalse();
  }

  @Test
  void getInvoice_approvedInvoiceWithClientData_isNotEligibleForClientIdentification() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.APPROVED);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));
    when(sifenInvoiceHeaderService.isReceiverUnidentified(invoice)).thenReturn(false);

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenClientIdentificationEligible()).isFalse();
  }

  @Test
  void getInvoice_alreadyIdentifiedInvoice_isNoLongerEligibleForClientIdentification() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.APPROVED);
    invoice.setSifenClientIdentified(true);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenClientIdentificationEligible()).isFalse();
    assertThat(result.sifenClientIdentified()).isTrue();
  }

  @Test
  void formatInvoiceNumber_pads7Digits() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "S", 1, new BigDecimal("10.00"), null, null);
    var payment = new InvoicePaymentAllocationRequest("CASH", new BigDecimal("10.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, List.of(line), List.of(payment), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.invoiceNumberFormatted()).hasSize(7);
    assertThat(result.invoiceNumberFormatted()).startsWith("000000");
  }

  @Test
  void listInvoices_includesSifenSubmissionStatusInListItem() {
    Invoice submitted = new Invoice();
    submitted.setId(101L);
    submitted.setTenant(tenant);
    submitted.setInvoiceNumber(42);
    submitted.setStatus(InvoiceStatus.ISSUED);
    submitted.setTotal(new BigDecimal("10000"));
    submitted.setIssuedAt(Instant.now());
    submitted.setSifenSubmissionStatus(SifenSubmissionStatus.APPROVED);
    submitted.setSifenSubmittedAt(LocalDateTime.now());

    Invoice neverSubmitted = new Invoice();
    neverSubmitted.setId(102L);
    neverSubmitted.setTenant(tenant);
    neverSubmitted.setInvoiceNumber(43);
    neverSubmitted.setStatus(InvoiceStatus.ISSUED);
    neverSubmitted.setTotal(new BigDecimal("5000"));
    neverSubmitted.setIssuedAt(Instant.now());

    when(invoiceRepository.findByTenantWithFiltersPaged(
            eq(1L),
            any(),
            any(),
            any(),
            any(),
            anyBoolean(),
            any(),
            anyBoolean(),
            any(),
            any(),
            any()))
        .thenReturn(new PageImpl<>(List.of(submitted, neverSubmitted)));
    when(invoiceRepository.sumIssuedTotalWithFilters(eq(1L), any(), any(), any(), any(), any()))
        .thenReturn(BigDecimal.ZERO);

    PagedInvoicesResponse result =
        invoiceService.listInvoices(1L, null, null, null, null, null, 0, 10);

    assertThat(result.content()).hasSize(2);
    assertThat(result.content().get(0).sifenSubmissionStatus()).isEqualTo("APPROVED");
    assertThat(result.content().get(0).sifenSubmittedAt()).isNotNull();
    assertThat(result.content().get(1).sifenSubmissionStatus()).isNull();
    assertThat(result.content().get(1).sifenSubmittedAt()).isNull();
  }

  /**
   * Issue #181: the report list resolves the same filters as the paged list but loads a header-only
   * projection ({@code findReportRows}) — no per-invoice line/payment/client lazy initialization.
   */
  @Test
  void listInvoicesForReport_usesHeaderOnlyProjectionQuery() {
    var row =
        new InvoiceReportRow(
            42,
            "ANA GARCIA",
            InvoiceStatus.ISSUED,
            new BigDecimal("10000"),
            Instant.now(),
            SifenSubmissionStatus.APPROVED,
            1,
            1);
    when(invoiceRepository.findReportRows(
            eq(1L),
            any(),
            any(),
            any(),
            any(),
            anyBoolean(),
            any(),
            anyBoolean(),
            any(),
            any(),
            any()))
        .thenReturn(List.of(row));

    var result = invoiceService.listInvoicesForReport(1L, null, null, null, "ISSUED", null);

    assertThat(result).containsExactly(row);
  }

  @Test
  void resolveStatusFilter_plainStatusesFilterOnlyByInvoiceStatus() {
    var issued = InvoiceService.resolveStatusFilter("ISSUED");
    assertThat(issued.status()).isEqualTo(InvoiceStatus.ISSUED);
    assertThat(issued.sifenFilter()).isFalse();
    var voided = InvoiceService.resolveStatusFilter(" voided ");
    assertThat(voided.status()).isEqualTo(InvoiceStatus.VOIDED);
    assertThat(voided.sifenFilter()).isFalse();
  }

  @Test
  void resolveStatusFilter_blankOrUnknownMeansNoFilter() {
    for (String value : new String[] {null, "", "  ", "NOPE"}) {
      var filter = InvoiceService.resolveStatusFilter(value);
      assertThat(filter.status()).as(String.valueOf(value)).isNull();
      assertThat(filter.sifenFilter()).as(String.valueOf(value)).isFalse();
      // Never empty, so it is always safe to bind to an IN clause.
      assertThat(filter.sifenStatuses()).isNotEmpty();
    }
  }

  @Test
  void resolveStatusFilter_attentionIsAnIssuedInvoiceSifenRejected() {
    var filter = InvoiceService.resolveStatusFilter("attention");
    assertThat(filter.status()).isEqualTo(InvoiceStatus.ISSUED);
    assertThat(filter.sifenFilter()).isTrue();
    assertThat(filter.sifenStatuses()).containsExactly(SifenSubmissionStatus.REJECTED);
    assertThat(filter.includeNoSifen()).isFalse();
  }

  @Test
  void resolveStatusFilter_approvedIncludesInvoicesNeverSentToSifen() {
    var filter = InvoiceService.resolveStatusFilter("APPROVED");
    assertThat(filter.status()).isEqualTo(InvoiceStatus.ISSUED);
    assertThat(filter.sifenFilter()).isTrue();
    assertThat(filter.sifenStatuses())
        .containsExactlyInAnyOrder(
            SifenSubmissionStatus.APPROVED, SifenSubmissionStatus.APPROVED_WITH_OBSERVATION);
    assertThat(filter.includeNoSifen()).isTrue();
  }

  @Test
  void resolveStatusFilter_processingIsQueuedOrWaitingForSifen() {
    var filter = InvoiceService.resolveStatusFilter("processing");
    assertThat(filter.status()).isEqualTo(InvoiceStatus.ISSUED);
    assertThat(filter.sifenFilter()).isTrue();
    assertThat(filter.sifenStatuses())
        .containsExactlyInAnyOrder(
            SifenSubmissionStatus.QUEUED, SifenSubmissionStatus.PENDING_VERIFICATION);
    assertThat(filter.includeNoSifen()).isFalse();
  }

  @Test
  void listInvoices_attentionFilterQueriesIssuedInvoicesSifenRejected() {
    when(invoiceRepository.findByTenantWithFiltersPaged(
            eq(1L),
            any(),
            any(),
            any(),
            any(),
            anyBoolean(),
            any(),
            anyBoolean(),
            any(),
            any(),
            any()))
        .thenReturn(new PageImpl<>(List.of()));
    when(invoiceRepository.sumIssuedTotalWithFilters(eq(1L), any(), any(), any(), any(), any()))
        .thenReturn(BigDecimal.ZERO);

    invoiceService.listInvoices(1L, null, null, null, "ATTENTION", null, 0, 10);

    verify(invoiceRepository)
        .findByTenantWithFiltersPaged(
            eq(1L),
            any(),
            any(),
            any(),
            eq(InvoiceStatus.ISSUED),
            eq(true),
            eq(List.of(SifenSubmissionStatus.REJECTED)),
            eq(false),
            any(),
            any(),
            any());
  }

  @Test
  void listInvoicesForReport_approvedFilterMatchesTheListFilter() {
    when(invoiceRepository.findReportRows(
            eq(1L),
            any(),
            any(),
            any(),
            any(),
            anyBoolean(),
            any(),
            anyBoolean(),
            any(),
            any(),
            any()))
        .thenReturn(List.of());

    invoiceService.listInvoicesForReport(1L, null, null, null, "APPROVED", null);

    verify(invoiceRepository)
        .findReportRows(
            eq(1L),
            any(),
            any(),
            any(),
            eq(InvoiceStatus.ISSUED),
            eq(true),
            any(),
            eq(true),
            any(),
            any(),
            any());
  }

  @Test
  void resolveInvoiceListRange_incompleteRejects() {
    Instant a = Instant.parse("2026-01-01T00:00:00Z");
    assertThatThrownBy(() -> InvoiceService.resolveInvoiceListRange(a, null, null))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            e -> {
              ResponseStatusException r = (ResponseStatusException) e;
              assertThat(r.getStatusCode().value()).isEqualTo(400);
              assertThat(r.getReason()).isEqualTo("INVOICE_LIST_RANGE_INCOMPLETE");
            });
  }

  @Test
  void resolveInvoiceListRange_rejectsFromOlderThanOneYear() {
    ZoneId z = ZoneId.systemDefault();
    // A date well outside the 6-month window
    Instant from = LocalDate.now(z).minusMonths(13).atStartOfDay(z).toInstant();
    Instant to =
        LocalDate.now(z)
            .minusMonths(13)
            .plusDays(5)
            .atTime(23, 59, 59, 999_000_000)
            .atZone(z)
            .toInstant();
    assertThatThrownBy(() -> InvoiceService.resolveInvoiceListRange(from, to, null))
        .isInstanceOf(ResponseStatusException.class)
        .satisfies(
            e -> {
              ResponseStatusException r = (ResponseStatusException) e;
              assertThat(r.getReason()).isEqualTo("INVOICE_LIST_RANGE_TOO_OLD");
            });
  }

  @Test
  void resolveInvoiceListRange_toleratesOneDayOfTimezoneSkewAtTheSixMonthLimit() {
    ZoneId z = ZoneId.systemDefault();
    LocalDate limit = LocalDate.now(z).minusYears(1);
    Instant to = LocalDate.now(z).atTime(23, 59, 59).atZone(z).toInstant();
    // The user's local "one year ago" can be one day earlier than the server's.
    Instant oneDayEarlier = limit.minusDays(1).atStartOfDay(z).toInstant();
    assertThat(InvoiceService.resolveInvoiceListRange(oneDayEarlier, to, null)).isNotNull();
    Instant twoDaysEarlier = limit.minusDays(2).atStartOfDay(z).toInstant();
    assertThatThrownBy(() -> InvoiceService.resolveInvoiceListRange(twoDaysEarlier, to, null))
        .isInstanceOf(ResponseStatusException.class);
  }

  @Test
  void resolveInvoiceListRange_allowsRecentDates() {
    ZoneId z = ZoneId.systemDefault();
    // Dates within the last month are always allowed
    Instant from = LocalDate.now(z).minusDays(7).atStartOfDay(z).toInstant();
    Instant to = LocalDate.now(z).atTime(23, 59, 59, 999_000_000).atZone(z).toInstant();
    Instant[] r = InvoiceService.resolveInvoiceListRange(from, to, null);
    assertThat(r[0]).isEqualTo(from);
    assertThat(r[1]).isEqualTo(to);
  }

  @Test
  void resolveInvoiceListRange_defaultIsLast6Months() {
    Instant[] r = InvoiceService.resolveInvoiceListRange(null, null, null);
    ZoneId z = ZoneId.systemDefault();
    LocalDate d0 = r[0].atZone(z).toLocalDate();
    LocalDate d1 = r[1].atZone(z).toLocalDate();
    // Default from = one year ago (start of that day), to = today end
    assertThat(d0).isEqualTo(LocalDate.now(z).minusMonths(InvoiceService.MAX_INVOICE_LIST_MONTHS));
    assertThat(d1).isEqualTo(LocalDate.now(z));
  }

  @Test
  void resolveInvoiceListRange_withClientIdAndNoDates_defaultsToLast6Months() {
    Instant[] r = InvoiceService.resolveInvoiceListRange(null, null, 42L);
    ZoneId z = ZoneId.systemDefault();
    assertThat(r[0]).isNotNull();
    assertThat(r[1]).isNotNull();
    LocalDate d0 = r[0].atZone(z).toLocalDate();
    assertThat(d0).isEqualTo(LocalDate.now(z).minusMonths(InvoiceService.MAX_INVOICE_LIST_MONTHS));
  }

  /**
   * SIFEN HU-02 AC-05: Gs. 7.000.000+ without any client RUC or identity document is rejected
   * before payments are even considered.
   */
  @Test
  void issueInvoice_atThreshold_withoutClientIdentification_throwsBadRequest() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    var line = new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("7000000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("7000000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, null, List.of(line), List.of(payment), null, null);

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("SIFEN_CLIENT_IDENTIFICATION_REQUIRED");
  }

  /** AC-05: just below the threshold, no identification is required. */
  @Test
  void issueInvoice_justBelowThreshold_withoutClientIdentification_succeeds() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("6999999.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("6999999.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, null, null, null, List.of(line), List.of(payment), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.total()).isEqualByComparingTo(new BigDecimal("6999999.00"));
  }

  /**
   * AC-05: a walk-in client identified only by cédula (no RUC) is enough at/above the threshold.
   */
  @Test
  void issueInvoice_atThreshold_withIdentityDocumentOverride_succeeds() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("7000000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("7000000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null, null, null, "4123456", null, null, List.of(line), List.of(payment), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.clientIdentityDocumentOverride()).isEqualTo("4123456");
  }

  /** AC-05: a saved client with an on-file RUC also satisfies the threshold. */
  @Test
  void issueInvoice_atThreshold_withExplicitClientRucOverride_succeeds() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    Client client = new Client();
    client.setId(7L);
    client.setTenant(tenant);
    client.setFullName("Ana García");
    client.setRuc("80000005-6");
    when(clientRepository.findByIdAndTenant_Id(7L, 1L)).thenReturn(Optional.of(client));

    var line = new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("7000000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("7000000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            7L, null, "80000005-6", null, null, null, List.of(line), List.of(payment), null, null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.clientId()).isEqualTo(7L);
  }

  /**
   * Issue #173: the recipient email typed on the invoice is stored on the invoice only; the linked
   * client's profile email is left untouched.
   */
  @Test
  void issueInvoice_recipientEmail_doesNotUpdateClientProfile() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    Client client = new Client();
    client.setId(7L);
    client.setTenant(tenant);
    client.setFullName("Ana García");
    client.setEmail("old@b.com");
    when(clientRepository.findByIdAndTenant_Id(7L, 1L)).thenReturn(Optional.of(client));

    var line = new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            7L,
            null,
            null,
            null,
            null,
            null,
            List.of(line),
            List.of(payment),
            null,
            null,
            null,
            null,
            "taken@b.com",
            null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.clientId()).isEqualTo(7L);
    assertThat(result.recipientEmail()).isEqualTo("taken@b.com");
    assertThat(client.getEmail()).isEqualTo("old@b.com");
  }

  /**
   * Issue #173: the first time (the linked client has no email yet) the recipient email typed on
   * the invoice is also saved to the client's profile — even if another client already uses it.
   */
  @Test
  void issueInvoice_recipientEmail_savedToProfileWhenClientHasNoEmail() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    Client client = new Client();
    client.setId(7L);
    client.setTenant(tenant);
    client.setFullName("Ana García");
    when(clientRepository.findByIdAndTenant_Id(7L, 1L)).thenReturn(Optional.of(client));

    var line = new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            7L,
            null,
            null,
            null,
            null,
            null,
            List.of(line),
            List.of(payment),
            null,
            null,
            null,
            null,
            "taken@b.com",
            null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.clientId()).isEqualTo(7L);
    assertThat(result.recipientEmail()).isEqualTo("taken@b.com");
    assertThat(client.getEmail()).isEqualTo("taken@b.com");
  }

  /**
   * The linked client's profile RUC is never used as a fallback for identification: an invoice at
   * or above the threshold must be blocked unless the RUC/document is explicitly sent on this
   * invoice, even when a client with a saved RUC is linked — matches
   * SifenInvoiceHeaderService#buildReceiverData, which no longer falls back either.
   */
  @Test
  void issueInvoice_atThreshold_withClientLinkedButNoRucOverride_throwsBadRequest() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    Client client = new Client();
    client.setId(7L);
    client.setTenant(tenant);
    client.setFullName("Ana García");
    client.setRuc("80000005-6");
    when(clientRepository.findByIdAndTenant_Id(7L, 1L)).thenReturn(Optional.of(client));

    var line = new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("7000000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("7000000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            7L, null, null, null, null, null, List.of(line), List.of(payment), null, null);

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("SIFEN_CLIENT_IDENTIFICATION_REQUIRED");
  }

  /** AC-05: an explicit Innominado type override blocks issuance even if a RUC is also sent. */
  @Test
  void issueInvoice_atThreshold_withExplicitInnominadoTypeOverride_throwsBadRequest() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    var line = new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("7000000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("7000000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null,
            null,
            "80000005-6",
            null,
            null,
            null,
            List.of(line),
            List.of(payment),
            null,
            null,
            "INNOMINADO");

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("SIFEN_CLIENT_IDENTIFICATION_REQUIRED");
  }

  /** AC-05: an explicit non-RUC type override (e.g. Pasaporte) satisfies the threshold. */
  @Test
  void issueInvoice_atThreshold_withExplicitPasaporteTypeOverride_succeeds() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("7000000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("7000000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null,
            null,
            null,
            "AB123456",
            null,
            null,
            List.of(line),
            List.of(payment),
            null,
            null,
            "PASAPORTE");

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.clientIdentityDocumentTypeOverride()).isEqualTo("PASAPORTE");
  }

  // ── Issue #174 AC-01: diplomatic-exoneration receiver → amounts net of the included 10% IVA ──

  @Test
  void issueInvoice_diplomaticReceiver_stripsIncludedIva() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    var line = new InvoiceLineRequest(null, "Corte", 1, new BigDecimal("110000.00"), null, null);
    // 110.000 / 1,10 = 100.000 — that's what the payment must now cover.
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("100000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null,
            "MISION DIPLOMATICA",
            null,
            "DIP-001",
            null,
            null,
            List.of(line),
            List.of(payment),
            null,
            null,
            "TARJETA_DIPLOMATICA",
            null,
            null,
            null);

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.subtotal()).isEqualByComparingTo(new BigDecimal("100000.00"));
    assertThat(result.total()).isEqualByComparingTo(new BigDecimal("100000.00"));
    assertThat(result.lines().get(0).unitPrice()).isEqualByComparingTo(new BigDecimal("100000.00"));
    assertThat(result.lines().get(0).taxRate()).isEqualByComparingTo(BigDecimal.ZERO);
    assertThat(result.lines().get(0).taxAmount()).isEqualByComparingTo(BigDecimal.ZERO);
  }

  // ── Issue #174 AC-04: manual emission date must sit inside SIFEN's -720h/+120h window ──

  @Test
  void issueInvoice_backdatedEmissionDateWithinWindow_isHonoured() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));

    Instant backdated = Instant.now().minusSeconds(5L * 24 * 3600);
    var line = new InvoiceLineRequest(null, "Corte", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null,
            null,
            null,
            null,
            null,
            null,
            List.of(line),
            List.of(payment),
            null,
            null,
            null,
            null,
            null,
            backdated.toString());

    InvoiceResponse result = invoiceService.issueInvoice(1L, request);

    assertThat(result.issuedAt()).isEqualTo(backdated);
  }

  @Test
  void issueInvoice_emissionDateTooFarBack_throwsBadRequest() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));

    Instant tooOld = Instant.now().minusSeconds(40L * 24 * 3600);
    var line = new InvoiceLineRequest(null, "Corte", 1, new BigDecimal("50000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("50000.00"), null, null);
    var request =
        new InvoiceCreateRequest(
            null,
            null,
            null,
            null,
            null,
            null,
            List.of(line),
            List.of(payment),
            null,
            null,
            null,
            null,
            null,
            tooOld.toString());

    assertThatThrownBy(() -> invoiceService.issueInvoice(1L, request))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("INVOICE_ISSUE_DATE_OUT_OF_RANGE");
  }

  private Invoice buildIssuedInvoice() {
    Invoice invoice = new Invoice();
    invoice.setId(100L);
    invoice.setTenant(tenant);
    invoice.setCashSession(openSession);
    invoice.setFiscalStamp(activeStamp);
    invoice.setInvoiceNumber(43);
    invoice.setStatus(InvoiceStatus.ISSUED);
    invoice.setSubtotal(new BigDecimal("50000.00"));
    invoice.setTotal(new BigDecimal("50000.00"));
    invoice.setIssuedAt(Instant.now());
    invoice.setDiscountType(DiscountType.NONE);
    return invoice;
  }

  // ── Issue #175: correct & resend a REJECTED invoice under the same CDC ──────────────────────

  private Invoice buildRejectedInvoice() {
    Invoice invoice = buildIssuedInvoice();
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.REJECTED);
    invoice.setSifenControlNumber("01" + "4".repeat(42));
    invoice.setSifenSecurityCode("123456789");
    // A stale line/payment from the rejected attempt, to prove they're replaced.
    var staleLine = new com.cursorpoc.backend.domain.InvoiceLine();
    staleLine.setInvoice(invoice);
    staleLine.setDescription("Servicio viejo");
    staleLine.setQuantity(1);
    staleLine.setUnitPrice(new BigDecimal("999999.00"));
    staleLine.setLineTotal(new BigDecimal("999999.00"));
    staleLine.setTaxRate(BigDecimal.ZERO);
    staleLine.setTaxAmount(BigDecimal.ZERO);
    invoice.getLines().add(staleLine);
    return invoice;
  }

  private InvoiceCorrectionRequest correctionRequest(
      List<InvoiceLineRequest> lines, List<InvoicePaymentAllocationRequest> payments) {
    return new InvoiceCorrectionRequest(
        null, "CLIENTE CORREGIDO", null, null, null, null, null, null, null, lines, payments);
  }

  @Test
  void correctAndResendInvoice_happyPath_rebuildsContent_keepsCdcAndNumber_cancelsVoiding() {
    Invoice invoice = buildRejectedInvoice();
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    var line =
        new InvoiceLineRequest(null, "Corte nuevo", 2, new BigDecimal("30000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("60000.00"), null, null);

    InvoiceResponse result =
        invoiceService.correctAndResendInvoice(
            1L, 100L, correctionRequest(List.of(line), List.of(payment)));

    // Content rebuilt from the new request.
    assertThat(result.lines()).hasSize(1);
    assertThat(result.lines().get(0).description()).isEqualTo("Corte nuevo");
    assertThat(result.total()).isEqualByComparingTo(new BigDecimal("60000.00"));
    assertThat(result.payments()).hasSize(1);
    // CDC and number untouched.
    assertThat(invoice.getSifenControlNumber()).isEqualTo("01" + "4".repeat(42));
    assertThat(invoice.getSifenSecurityCode()).isEqualTo("123456789");
    assertThat(invoice.getInvoiceNumber()).isEqualTo(43);
    // The pending inutilización is called off and the SIFEN result is reset.
    org.mockito.Mockito.verify(sifenNumberVoidingService).requireVoidingStillPending(100L);
    org.mockito.Mockito.verify(sifenNumberVoidingService).cancelPendingForInvoice(100L);
    org.mockito.Mockito.verify(sifenSubmissionPersistence).resetForCorrection(1L, 100L);
  }

  /** Stock (HU-64): a correction reverses the old sale and posts the new lines. */
  @Test
  void correctAndResendInvoice_publishesStockCorrectedEvent() {
    List<Object> published = new ArrayList<>();
    invoiceService.setApplicationEventPublisher(published::add);
    Invoice invoice = buildRejectedInvoice();
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));
    var line =
        new InvoiceLineRequest(null, "Corte nuevo", 2, new BigDecimal("30000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("60000.00"), null, null);

    invoiceService.correctAndResendInvoice(
        1L, 100L, correctionRequest(List.of(line), List.of(payment)));

    assertThat(published)
        .singleElement()
        .isInstanceOfSatisfying(
            InvoiceStockEvent.class,
            e -> assertThat(e.kind()).isEqualTo(InvoiceStockEvent.Kind.CORRECTED));
  }

  @Test
  void correctAndResendInvoice_notRejected_throwsConflict() {
    Invoice issued = buildIssuedInvoice(); // no SIFEN status
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(issued));

    var line = new InvoiceLineRequest(null, "X", 1, new BigDecimal("1000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("1000.00"), null, null);

    assertThatThrownBy(
            () ->
                invoiceService.correctAndResendInvoice(
                    1L, 100L, correctionRequest(List.of(line), List.of(payment))))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("INVOICE_NOT_REJECTED");
    org.mockito.Mockito.verifyNoInteractions(sifenSubmissionPersistence);
  }

  @Test
  void correctAndResendInvoice_voidedInvoice_throwsConflict() {
    Invoice invoice = buildRejectedInvoice();
    invoice.setStatus(InvoiceStatus.VOIDED);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    var line = new InvoiceLineRequest(null, "X", 1, new BigDecimal("1000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("1000.00"), null, null);

    assertThatThrownBy(
            () ->
                invoiceService.correctAndResendInvoice(
                    1L, 100L, correctionRequest(List.of(line), List.of(payment))))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("INVOICE_ALREADY_VOIDED");
    org.mockito.Mockito.verifyNoInteractions(sifenSubmissionPersistence);
    org.mockito.Mockito.verifyNoInteractions(sifenNumberVoidingService);
  }

  @Test
  void correctAndResendInvoice_numberAlreadyVoided_throwsConflict() {
    Invoice invoice = buildRejectedInvoice();
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));
    org.mockito.Mockito.doThrow(
            new ResponseStatusException(HttpStatus.CONFLICT, "SIFEN_NUMBER_ALREADY_VOIDED"))
        .when(sifenNumberVoidingService)
        .requireVoidingStillPending(100L);

    var line = new InvoiceLineRequest(null, "X", 1, new BigDecimal("1000.00"), null, null);
    var payment =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("1000.00"), null, null);

    assertThatThrownBy(
            () ->
                invoiceService.correctAndResendInvoice(
                    1L, 100L, correctionRequest(List.of(line), List.of(payment))))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("SIFEN_NUMBER_ALREADY_VOIDED");
    org.mockito.Mockito.verify(sifenNumberVoidingService, org.mockito.Mockito.never())
        .cancelPendingForInvoice(org.mockito.ArgumentMatchers.anyLong());
    org.mockito.Mockito.verifyNoInteractions(sifenSubmissionPersistence);
  }

  // ── Issue #190: SIFEN 72h resend-window deadline surfaced on the detail DTO ────────────────

  @Test
  void getInvoice_rejected_exposesCorrectResendDeadline72hAfterEmission() {
    Invoice invoice = buildRejectedInvoice();
    Instant emittedAt = Instant.parse("2026-08-01T10:00:00Z");
    invoice.setIssuedAt(emittedAt);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    InvoiceResponse result = invoiceService.getInvoice(1L, 100L);

    assertThat(result.sifenCorrectResendDeadlineAt())
        .isEqualTo(emittedAt.plus(Duration.ofHours(72)));
  }

  @Test
  void getInvoice_notRejected_hasNoCorrectResendDeadline() {
    Invoice issued = buildIssuedInvoice();
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(issued));

    assertThat(invoiceService.getInvoice(1L, 100L).sifenCorrectResendDeadlineAt()).isNull();
  }

  @Test
  void getInvoice_rejectedButVoided_hasNoCorrectResendDeadline() {
    Invoice invoice = buildRejectedInvoice();
    invoice.setStatus(InvoiceStatus.VOIDED);
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    assertThat(invoiceService.getInvoice(1L, 100L).sifenCorrectResendDeadlineAt()).isNull();
  }

  @Test
  void correctAndResendInvoice_stillEnforcesCardBrand_paymentSum_andThreshold() {
    Invoice invoice = buildRejectedInvoice();
    when(invoiceRepository.findByIdAndTenant_Id(100L, 1L)).thenReturn(Optional.of(invoice));

    // Card payment without a brand → CARD_BRAND_REQUIRED (issue #170 rule survives the extraction).
    var line = new InvoiceLineRequest(null, "Corte", 1, new BigDecimal("50000.00"), null, null);
    var noBrand =
        new InvoicePaymentAllocationRequest("CREDIT_CARD", new BigDecimal("50000.00"), null, null);
    assertThatThrownBy(
            () ->
                invoiceService.correctAndResendInvoice(
                    1L, 100L, correctionRequest(List.of(line), List.of(noBrand))))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("CARD_BRAND_REQUIRED");

    // Payment sum ≠ total → PAYMENT_SUM_MISMATCH.
    var short_ =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("40000.00"), null, null);
    assertThatThrownBy(
            () ->
                invoiceService.correctAndResendInvoice(
                    1L, 100L, correctionRequest(List.of(line), List.of(short_))))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("PAYMENT_SUM_MISMATCH");

    // Gs. 7.000.000+ without identification → SIFEN_CLIENT_IDENTIFICATION_REQUIRED.
    var bigLine =
        new InvoiceLineRequest(null, "Peinado", 1, new BigDecimal("7000000.00"), null, null);
    var bigPay =
        new InvoicePaymentAllocationRequest("CASH", new BigDecimal("7000000.00"), null, null);
    assertThatThrownBy(
            () ->
                invoiceService.correctAndResendInvoice(
                    1L,
                    100L,
                    new InvoiceCorrectionRequest(
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        null,
                        List.of(bigLine),
                        List.of(bigPay))))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("SIFEN_CLIENT_IDENTIFICATION_REQUIRED");
  }

  // ── Propinas on the comprobante form ─────────────────────────────────────────────────────────

  private com.cursorpoc.backend.domain.Professional stubProfessional(long id, String name) {
    com.cursorpoc.backend.domain.Professional p = new com.cursorpoc.backend.domain.Professional();
    p.setId(id);
    p.setFullName(name);
    p.setActive(true);
    return p;
  }

  private void stubIssuePrerequisites() {
    when(cashSessionRepository.findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(1L))
        .thenReturn(Optional.of(openSession));
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(1L))
        .thenReturn(Optional.of(activeStamp));
    when(fiscalStampRepository.lockByIdAndTenantId(5L, 1L)).thenReturn(Optional.of(activeStamp));
    when(tenantRepository.findById(1L)).thenReturn(Optional.of(tenant));
  }

  private InvoiceCreateRequest requestWithTips(
      Long serviceRecordId,
      List<InvoiceLineRequest> lines,
      List<com.cursorpoc.backend.web.dto.InvoiceTipRequest> tips) {
    // Issue #384: the payments cover the 50000 invoiced plus the tips.
    BigDecimal tipsSum =
        tips.stream()
            .map(com.cursorpoc.backend.web.dto.InvoiceTipRequest::amount)
            .reduce(BigDecimal.ZERO, BigDecimal::add);
    var payment =
        new InvoicePaymentAllocationRequest(
            "CASH", new BigDecimal("50000.00").add(tipsSum), null, null);
    return new InvoiceCreateRequest(
        null,
        null,
        null,
        null,
        null,
        null,
        lines,
        List.of(payment),
        serviceRecordId,
        null,
        null,
        null,
        null,
        null,
        tips);
  }

  @Test
  void issueInvoice_withTipsPerProfessional_storesInvoiceTipsAndNeverTouchesTotal() {
    stubIssuePrerequisites();
    var professionalRepository =
        org.mockito.Mockito.mock(com.cursorpoc.backend.repository.ProfessionalRepository.class);
    invoiceService.setProfessionalRepository(professionalRepository);
    var ana = stubProfessional(20L, "Ana");
    when(professionalRepository.findByIdAndTenant_Id(20L, 1L)).thenReturn(Optional.of(ana));

    var line =
        new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null, 20L);
    var captured = new java.util.concurrent.atomic.AtomicReference<Invoice>();
    when(invoiceRepository.save(any(Invoice.class)))
        .thenAnswer(
            inv -> {
              captured.set(inv.getArgument(0));
              return inv.getArgument(0);
            });

    InvoiceResponse result =
        invoiceService.issueInvoice(
            1L,
            requestWithTips(
                null,
                List.of(line),
                List.of(
                    new com.cursorpoc.backend.web.dto.InvoiceTipRequest(
                        20L, new BigDecimal("7000")))));

    assertThat(result.total()).isEqualByComparingTo(new BigDecimal("50000.00"));
    assertThat(result.tipsAmount()).isEqualByComparingTo(new BigDecimal("7000.00"));
    assertThat(captured.get().getTips()).hasSize(1);
    assertThat(captured.get().getTips().get(0).getProfessional()).isSameAs(ana);
    assertThat(captured.get().getTips().get(0).getAmount())
        .isEqualByComparingTo(new BigDecimal("7000.00"));
  }

  @Test
  void issueInvoice_tipForProfessionalNotOnAnyLine_isRejected() {
    stubIssuePrerequisites();
    var professionalRepository =
        org.mockito.Mockito.mock(com.cursorpoc.backend.repository.ProfessionalRepository.class);
    invoiceService.setProfessionalRepository(professionalRepository);
    when(professionalRepository.findByIdAndTenant_Id(20L, 1L))
        .thenReturn(Optional.of(stubProfessional(20L, "Ana")));

    var line =
        new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("50000.00"), null, null, 20L);

    assertThatThrownBy(
            () ->
                invoiceService.issueInvoice(
                    1L,
                    requestWithTips(
                        null,
                        List.of(line),
                        List.of(
                            new com.cursorpoc.backend.web.dto.InvoiceTipRequest(
                                99L, new BigDecimal("5000"))))))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("INVOICE_TIP_PROFESSIONAL_NOT_IN_LINES");
  }

  @Test
  void issueInvoice_fromFicha_tipsReplaceTheFichaTipsInsteadOfDuplicatingThem() {
    stubIssuePrerequisites();
    when(invoiceRepository.save(any(Invoice.class))).thenAnswer(inv -> inv.getArgument(0));
    var professionalRepository =
        org.mockito.Mockito.mock(com.cursorpoc.backend.repository.ProfessionalRepository.class);
    invoiceService.setProfessionalRepository(professionalRepository);
    var ana = stubProfessional(20L, "Ana");
    var bea = stubProfessional(21L, "Bea");
    when(professionalRepository.findByIdAndTenant_Id(20L, 1L)).thenReturn(Optional.of(ana));
    when(professionalRepository.findByIdAndTenant_Id(21L, 1L)).thenReturn(Optional.of(bea));

    com.cursorpoc.backend.domain.ServiceRecord serviceRecord =
        new com.cursorpoc.backend.domain.ServiceRecord();
    serviceRecord.setId(300L);
    serviceRecord.setTenant(tenant);
    serviceRecord.setStatus(com.cursorpoc.backend.domain.enums.ServiceRecordStatus.OPEN);
    var fichaTip = new com.cursorpoc.backend.domain.ServiceRecordTip();
    fichaTip.setServiceRecord(serviceRecord);
    fichaTip.setProfessional(ana);
    fichaTip.setAmount(new BigDecimal("4000.00"));
    serviceRecord.getTips().add(fichaTip);
    when(serviceRecordRepository.findByIdAndTenant_Id(300L, 1L))
        .thenReturn(Optional.of(serviceRecord));
    when(invoiceRepository.existsByServiceRecord_Id(300L)).thenReturn(false);

    var lineAna =
        new InvoiceLineRequest(null, "Haircut", 1, new BigDecimal("30000.00"), null, null, 20L);
    var lineBea =
        new InvoiceLineRequest(null, "Color", 1, new BigDecimal("20000.00"), null, null, 21L);

    InvoiceResponse result =
        invoiceService.issueInvoice(
            1L,
            requestWithTips(
                300L,
                List.of(lineAna, lineBea),
                List.of(
                    new com.cursorpoc.backend.web.dto.InvoiceTipRequest(
                        20L, new BigDecimal("6000")),
                    new com.cursorpoc.backend.web.dto.InvoiceTipRequest(
                        21L, new BigDecimal("3000")))));

    assertThat(result.tipsAmount()).isEqualByComparingTo(new BigDecimal("9000.00"));
    assertThat(serviceRecord.getTips()).hasSize(2);
    assertThat(fichaTip.getAmount()).isEqualByComparingTo(new BigDecimal("6000.00"));
    assertThat(serviceRecord.getTips())
        .anySatisfy(
            t -> {
              assertThat(t.getProfessional()).isSameAs(bea);
              assertThat(t.getAmount()).isEqualByComparingTo(new BigDecimal("3000.00"));
            });
  }
}
