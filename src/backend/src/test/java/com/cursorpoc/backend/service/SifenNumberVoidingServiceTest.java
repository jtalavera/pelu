package com.cursorpoc.backend.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.FiscalStamp;
import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.SifenNumberVoidingEvent;
import com.cursorpoc.backend.domain.enums.InvoiceStatus;
import com.cursorpoc.backend.domain.enums.SifenNumberVoidingStatus;
import com.cursorpoc.backend.domain.enums.SifenSubmissionStatus;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.repository.SifenNumberVoidingEventRepository;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import javax.xml.parsers.DocumentBuilderFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.Spy;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;
import org.w3c.dom.Document;

/** RT-25 (Hardening_SIFEN.md). */
@ExtendWith(MockitoExtension.class)
class SifenNumberVoidingServiceTest {

  private static final long TENANT_ID = 1L;
  private static final long INVOICE_ID = 100L;

  @Mock private SifenNumberVoidingEventRepository repository;
  @Mock private InvoiceRepository invoiceRepository;
  @Mock private com.cursorpoc.backend.repository.FiscalStampRepository fiscalStampRepository;
  @Mock private SifenNumberVoidingEventXmlService eventXmlService;
  @Mock private SifenDocumentSigningService signingService;
  @Mock private SifenEventClient eventClient;
  @Spy private FemmeTimeProperties timeProperties = new FemmeTimeProperties();

  private SifenNumberVoidingService service;

  @BeforeEach
  void setUp() {
    service =
        new SifenNumberVoidingService(
            repository,
            invoiceRepository,
            fiscalStampRepository,
            eventXmlService,
            signingService,
            eventClient,
            timeProperties);
  }

  private FiscalStamp stamp() {
    FiscalStamp stamp = new FiscalStamp();
    stamp.setId(9L);
    stamp.setStampNumber("12345678");
    stamp.setEstablishment(1);
    stamp.setExpeditionPoint(1);
    stamp.setRangeFrom(1);
    stamp.setRangeTo(1_000);
    return stamp;
  }

  private Invoice invoice() {
    Invoice invoice = new Invoice();
    invoice.setInvoiceNumber(42);
    invoice.setFiscalStamp(stamp());
    return invoice;
  }

  @Test
  void computeDeadline_isDay15OfTheFollowingMonth() {
    assertThat(SifenNumberVoidingService.computeDeadline(LocalDate.of(2026, 8, 13)))
        .isEqualTo(LocalDate.of(2026, 9, 15));
    assertThat(SifenNumberVoidingService.computeDeadline(LocalDate.of(2026, 12, 20)))
        .isEqualTo(LocalDate.of(2027, 1, 15));
  }

  @Test
  void recordPendingForRejectedInvoice_createsARowWithTheInvoiceNumberAsTheRange() {
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.empty());
    when(invoiceRepository.findByIdAndTenant_Id(INVOICE_ID, TENANT_ID))
        .thenReturn(Optional.of(invoice()));

    service.recordPendingForRejectedInvoice(TENANT_ID, INVOICE_ID);

    ArgumentCaptor<SifenNumberVoidingEvent> captor =
        ArgumentCaptor.forClass(SifenNumberVoidingEvent.class);
    verify(repository).save(captor.capture());
    SifenNumberVoidingEvent saved = captor.getValue();
    assertThat(saved.getTenantId()).isEqualTo(TENANT_ID);
    assertThat(saved.getInvoiceId()).isEqualTo(INVOICE_ID);
    assertThat(saved.getRangeFrom()).isEqualTo(42);
    assertThat(saved.getRangeTo()).isEqualTo(42);
    assertThat(saved.getStatus()).isEqualTo(SifenNumberVoidingStatus.PENDING);
    assertThat(saved.getDeadlineDate()).isNotNull();
    assertThat(saved.getReason()).isNotBlank();
  }

  // ── Issue #175: correct & resend guards ───────────────────────────────────────────────────

  @Test
  void requireVoidingStillPending_isNoOp_whenNoRecordOrStillPending() {
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.empty());
    service.requireVoidingStillPending(INVOICE_ID); // no throw

    SifenNumberVoidingEvent pending = new SifenNumberVoidingEvent();
    pending.setStatus(SifenNumberVoidingStatus.PENDING);
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.of(pending));
    service.requireVoidingStillPending(INVOICE_ID); // no throw
  }

  @Test
  void requireVoidingStillPending_throws_onceSifenApprovedTheVoiding() {
    SifenNumberVoidingEvent approved = new SifenNumberVoidingEvent();
    approved.setStatus(SifenNumberVoidingStatus.APPROVED);
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.of(approved));

    org.assertj.core.api.Assertions.assertThatThrownBy(
            () -> service.requireVoidingStillPending(INVOICE_ID))
        .isInstanceOf(org.springframework.web.server.ResponseStatusException.class)
        .hasMessageContaining("SIFEN_NUMBER_ALREADY_VOIDED");
  }

  @Test
  void cancelPendingForInvoice_marksAPendingRecordCancelled() {
    SifenNumberVoidingEvent pending = new SifenNumberVoidingEvent();
    pending.setStatus(SifenNumberVoidingStatus.PENDING);
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.of(pending));

    service.cancelPendingForInvoice(INVOICE_ID);

    assertThat(pending.getStatus()).isEqualTo(SifenNumberVoidingStatus.CANCELLED);
  }

  /** The number is used again, so a refused or hand-resolved voiding no longer applies. */
  @Test
  void cancelPendingForInvoice_alsoCallsOffARejectedOrManuallyResolvedRecord() {
    for (SifenNumberVoidingStatus status :
        java.util.List.of(
            SifenNumberVoidingStatus.REJECTED, SifenNumberVoidingStatus.RESOLVED_MANUALLY)) {
      SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
      event.setStatus(status);
      when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.of(event));

      service.cancelPendingForInvoice(INVOICE_ID);

      assertThat(event.getStatus()).isEqualTo(SifenNumberVoidingStatus.CANCELLED);
    }
  }

  @Test
  void cancelPendingForInvoice_leavesAnApprovedVoidingUntouched() {
    SifenNumberVoidingEvent approved = new SifenNumberVoidingEvent();
    approved.setStatus(SifenNumberVoidingStatus.APPROVED);
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.of(approved));

    service.cancelPendingForInvoice(INVOICE_ID);

    assertThat(approved.getStatus()).isEqualTo(SifenNumberVoidingStatus.APPROVED);
  }

  /** Idempotency: a lease-related retry or reconciler pass must never double-record. */
  @Test
  void recordPendingForRejectedInvoice_isIdempotent_whenARowAlreadyExists() {
    when(repository.findByInvoiceId(INVOICE_ID))
        .thenReturn(Optional.of(new SifenNumberVoidingEvent()));

    service.recordPendingForRejectedInvoice(TENANT_ID, INVOICE_ID);

    verify(repository, never()).save(any());
    verify(invoiceRepository, never()).findByIdAndTenant_Id(anyLong(), anyLong());
  }

  @Test
  void listForTenant_mapsRowsToResponses_andCarriesThePendingSummary() {
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setId(5L);
    event.setDocumentType(SifenDocumentType.FACTURA);
    event.setRangeFrom(10);
    event.setRangeTo(10);
    event.setReason("Motivo de prueba suficientemente largo");
    event.setStatus(SifenNumberVoidingStatus.PENDING);
    event.setDeadlineDate(LocalDate.of(2026, 9, 15));
    event.setCreatedAt(LocalDateTime.of(2026, 8, 13, 10, 0));
    when(repository.findByTenantId(eq(TENANT_ID), any(org.springframework.data.domain.Sort.class)))
        .thenReturn(List.of(event));
    when(repository.findByTenantIdAndStatus(TENANT_ID, SifenNumberVoidingStatus.PENDING))
        .thenReturn(List.of(event));

    com.cursorpoc.backend.web.dto.PagedSifenNumberVoidingResponse out =
        service.listForTenant(TENANT_ID, 0, 10);

    assertThat(out.content()).hasSize(1);
    assertThat(out.content().get(0).id()).isEqualTo(5L);
    assertThat(out.content().get(0).status()).isEqualTo("PENDING");
    assertThat(out.content().get(0).rangeFrom()).isEqualTo(10);
    assertThat(out.totalElements()).isEqualTo(1);
    assertThat(out.pendingCount()).isEqualTo(1);
    assertThat(out.soonestPendingDeadline()).isEqualTo(LocalDate.of(2026, 9, 15));
  }

  @Test
  void submit_recordsApprovedResult() {
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setId(7L);
    event.setTenantId(TENANT_ID);
    event.setFiscalStamp(stamp());
    event.setDocumentType(SifenDocumentType.FACTURA);
    event.setRangeFrom(10);
    event.setRangeTo(10);
    event.setStatus(SifenNumberVoidingStatus.PENDING);
    event.setDeadlineDate(LocalDate.of(2026, 9, 15));
    event.setCreatedAt(LocalDateTime.now());
    when(repository.findByIdAndTenantId(7L, TENANT_ID))
        .thenReturn(Optional.of(event))
        .thenReturn(Optional.of(event));

    when(eventXmlService.buildNumberVoidingEvent(
            anyString(),
            anyInt(),
            anyInt(),
            eq(SifenDocumentType.FACTURA),
            anyLong(),
            anyLong(),
            anyString(),
            anyLong(),
            any()))
        .thenReturn(newDocument());
    when(signingService.signEvent(eq(TENANT_ID), any())).thenReturn(newDocument());
    when(eventClient.send(eq(TENANT_ID), anyString(), eq("number-voiding")))
        .thenReturn(
            Optional.of(
                new SifenSubmissionResult(
                    SifenSubmissionStatus.APPROVED,
                    "999",
                    "0600",
                    "Aprobado",
                    LocalDateTime.now())));

    var result = service.submit(TENANT_ID, 7L, "Motivo suficientemente largo para el evento");

    assertThat(result.status()).isEqualTo("APPROVED");
    assertThat(event.getStatus()).isEqualTo(SifenNumberVoidingStatus.APPROVED);
    assertThat(event.getSubmittedAt()).isNotNull();
  }

  @Test
  void submit_throwsBadGateway_whenSifenNeverResponds() {
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setId(7L);
    event.setTenantId(TENANT_ID);
    event.setFiscalStamp(stamp());
    event.setDocumentType(SifenDocumentType.FACTURA);
    event.setRangeFrom(10);
    event.setRangeTo(10);
    event.setStatus(SifenNumberVoidingStatus.PENDING);
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));
    when(eventXmlService.buildNumberVoidingEvent(
            anyString(),
            anyInt(),
            anyInt(),
            eq(SifenDocumentType.FACTURA),
            anyLong(),
            anyLong(),
            anyString(),
            anyLong(),
            any()))
        .thenReturn(newDocument());
    when(signingService.signEvent(eq(TENANT_ID), any())).thenReturn(newDocument());
    when(eventClient.send(eq(TENANT_ID), anyString(), eq("number-voiding")))
        .thenReturn(Optional.empty());

    assertThatThrownBy(
            () -> service.submit(TENANT_ID, 7L, "Motivo suficientemente largo para el evento"))
        .isInstanceOf(ResponseStatusException.class)
        .extracting("statusCode")
        .isEqualTo(HttpStatus.BAD_GATEWAY);
  }

  // ── Follow-up: auto-void the invoice + invoice-scoped submit ─────────────────────────────

  @Test
  void statusForInvoice_returnsTheRecordedStatusOrEmpty() {
    SifenNumberVoidingEvent e = new SifenNumberVoidingEvent();
    e.setStatus(SifenNumberVoidingStatus.PENDING);
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.of(e));
    assertThat(service.statusForInvoice(INVOICE_ID)).contains(SifenNumberVoidingStatus.PENDING);

    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.empty());
    assertThat(service.statusForInvoice(INVOICE_ID)).isEmpty();
  }

  private SifenNumberVoidingEvent pendingEventForInvoice() {
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setId(7L);
    event.setInvoiceId(INVOICE_ID);
    event.setDocumentType(SifenDocumentType.FACTURA);
    event.setRangeFrom(42);
    event.setRangeTo(42);
    event.setStatus(SifenNumberVoidingStatus.PENDING);
    event.setDeadlineDate(LocalDate.of(2026, 9, 15));
    event.setCreatedAt(LocalDateTime.now());
    return event;
  }

  @Test
  void recordSubmissionResult_approvedWithInvoice_voidsTheInvoice() {
    SifenNumberVoidingEvent event = pendingEventForInvoice();
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));
    Invoice inv = new Invoice();
    inv.setStatus(InvoiceStatus.ISSUED);
    when(invoiceRepository.findByIdAndTenant_Id(INVOICE_ID, TENANT_ID))
        .thenReturn(Optional.of(inv));

    service.recordSubmissionResult(
        TENANT_ID,
        7L,
        "Motivo suficientemente largo para el evento",
        new SifenSubmissionResult(
            SifenSubmissionStatus.APPROVED, "P123", "0600", "Aprobado", LocalDateTime.now()));

    assertThat(event.getStatus()).isEqualTo(SifenNumberVoidingStatus.APPROVED);
    assertThat(inv.getStatus()).isEqualTo(InvoiceStatus.VOIDED);
    assertThat(inv.getVoidReason()).contains("P123");
  }

  /** Stock (HU-64): an approved inutilización voids the invoice and reverses its sale. */
  @Test
  void recordSubmissionResult_approvedWithInvoice_publishesStockVoidedEvent() {
    java.util.List<Object> published = new java.util.ArrayList<>();
    service.setApplicationEventPublisher(published::add);
    SifenNumberVoidingEvent event = pendingEventForInvoice();
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));
    Invoice inv = new Invoice();
    inv.setStatus(InvoiceStatus.ISSUED);
    when(invoiceRepository.findByIdAndTenant_Id(INVOICE_ID, TENANT_ID))
        .thenReturn(Optional.of(inv));

    service.recordSubmissionResult(
        TENANT_ID,
        7L,
        "Motivo suficientemente largo para el evento",
        new SifenSubmissionResult(
            SifenSubmissionStatus.APPROVED, "P123", "0600", "Aprobado", LocalDateTime.now()));

    assertThat(published)
        .singleElement()
        .isInstanceOfSatisfying(
            com.cursorpoc.backend.stock.InvoiceStockEvent.class,
            e -> assertThat(e.invoice()).isSameAs(inv));
  }

  @Test
  void recordSubmissionResult_rejected_leavesTheInvoiceUntouched() {
    SifenNumberVoidingEvent event = pendingEventForInvoice();
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));

    service.recordSubmissionResult(
        TENANT_ID,
        7L,
        "Motivo suficientemente largo para el evento",
        new SifenSubmissionResult(
            SifenSubmissionStatus.REJECTED, null, "4004", "Rechazado", LocalDateTime.now()));

    assertThat(event.getStatus()).isEqualTo(SifenNumberVoidingStatus.REJECTED);
    verify(invoiceRepository, never()).findByIdAndTenant_Id(anyLong(), anyLong());
  }

  @Test
  void submitForInvoice_throws_whenInvoiceIsNotRejected() {
    Invoice inv = new Invoice();
    inv.setSifenSubmissionStatus(SifenSubmissionStatus.APPROVED);
    when(invoiceRepository.findByIdAndTenant_Id(INVOICE_ID, TENANT_ID))
        .thenReturn(Optional.of(inv));

    assertThatThrownBy(
            () ->
                service.submitForInvoice(
                    TENANT_ID, INVOICE_ID, "Motivo suficientemente largo para el evento"))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("INVOICE_NOT_REJECTED");
    verify(repository, never()).save(any());
  }

  @Test
  void submit_rejectsResubmission_whenAlreadyApproved() {
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setId(7L);
    event.setStatus(SifenNumberVoidingStatus.APPROVED);
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));

    assertThatThrownBy(() -> service.submit(TENANT_ID, 7L, "Motivo suficientemente largo"))
        .isInstanceOf(ResponseStatusException.class)
        .extracting("statusCode")
        .isEqualTo(HttpStatus.CONFLICT);
  }

  // ── RT-25 "manual" path + dashboard summary ──────────────────────────────────────────────

  @Test
  void createManual_happyPath_createsAPendingRowWithNoInvoice() {
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(TENANT_ID))
        .thenReturn(Optional.of(stamp()));
    when(invoiceRepository.existsByTenant_IdAndFiscalStamp_IdAndInvoiceNumberBetween(
            TENANT_ID, 9L, 500, 510))
        .thenReturn(false);
    when(repository.findByTenantIdAndFiscalStamp_Id(TENANT_ID, 9L)).thenReturn(List.of());

    var out = service.createManual(TENANT_ID, 500, 510, "Numeración saltada por error del sistema");

    ArgumentCaptor<SifenNumberVoidingEvent> captor =
        ArgumentCaptor.forClass(SifenNumberVoidingEvent.class);
    verify(repository).save(captor.capture());
    SifenNumberVoidingEvent saved = captor.getValue();
    assertThat(saved.getInvoiceId()).isNull();
    assertThat(saved.getRangeFrom()).isEqualTo(500);
    assertThat(saved.getRangeTo()).isEqualTo(510);
    assertThat(saved.getStatus()).isEqualTo(SifenNumberVoidingStatus.PENDING);
    assertThat(saved.getDocumentType()).isEqualTo(SifenDocumentType.FACTURA);
    assertThat(saved.getDeadlineDate()).isNotNull();
    assertThat(out.rangeFrom()).isEqualTo(500);
  }

  @Test
  void createManual_noActiveStamp_throwsConflict() {
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(TENANT_ID))
        .thenReturn(Optional.empty());
    assertThatThrownBy(() -> service.createManual(TENANT_ID, 1, 2, "Motivo válido largo"))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("NO_ACTIVE_FISCAL_STAMP");
  }

  @Test
  void createManual_invertedRange_throwsBadRequest() {
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(TENANT_ID))
        .thenReturn(Optional.of(stamp()));
    assertThatThrownBy(() -> service.createManual(TENANT_ID, 10, 5, "Motivo válido largo"))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("INVALID_NUMBER_RANGE");
  }

  @Test
  void createManual_outsideStampRange_throwsBadRequest() {
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(TENANT_ID))
        .thenReturn(Optional.of(stamp()));
    assertThatThrownBy(() -> service.createManual(TENANT_ID, 900, 1_500, "Motivo válido largo"))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("EMISSION_OUT_OF_RANGE");
  }

  @Test
  void createManual_rangeHasIssuedInvoices_throwsConflict() {
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(TENANT_ID))
        .thenReturn(Optional.of(stamp()));
    when(invoiceRepository.existsByTenant_IdAndFiscalStamp_IdAndInvoiceNumberBetween(
            TENANT_ID, 9L, 500, 510))
        .thenReturn(true);
    assertThatThrownBy(() -> service.createManual(TENANT_ID, 500, 510, "Motivo válido largo"))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("SIFEN_VOIDING_RANGE_HAS_ISSUED_INVOICES");
  }

  @Test
  void createManual_overlapsAnotherNonCancelledEvent_throwsConflict() {
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(TENANT_ID))
        .thenReturn(Optional.of(stamp()));
    when(invoiceRepository.existsByTenant_IdAndFiscalStamp_IdAndInvoiceNumberBetween(
            TENANT_ID, 9L, 500, 510))
        .thenReturn(false);
    SifenNumberVoidingEvent existing = new SifenNumberVoidingEvent();
    existing.setRangeFrom(505);
    existing.setRangeTo(520);
    existing.setStatus(SifenNumberVoidingStatus.PENDING);
    when(repository.findByTenantIdAndFiscalStamp_Id(TENANT_ID, 9L)).thenReturn(List.of(existing));

    assertThatThrownBy(() -> service.createManual(TENANT_ID, 500, 510, "Motivo válido largo"))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("SIFEN_VOIDING_RANGE_OVERLAPS");
  }

  @Test
  void createManual_ignoresACancelledOverlappingEvent() {
    when(fiscalStampRepository.findByTenant_IdAndActiveTrue(TENANT_ID))
        .thenReturn(Optional.of(stamp()));
    when(invoiceRepository.existsByTenant_IdAndFiscalStamp_IdAndInvoiceNumberBetween(
            TENANT_ID, 9L, 500, 510))
        .thenReturn(false);
    SifenNumberVoidingEvent cancelled = new SifenNumberVoidingEvent();
    cancelled.setRangeFrom(505);
    cancelled.setRangeTo(520);
    cancelled.setStatus(SifenNumberVoidingStatus.CANCELLED);
    when(repository.findByTenantIdAndFiscalStamp_Id(TENANT_ID, 9L)).thenReturn(List.of(cancelled));

    service.createManual(TENANT_ID, 500, 510, "Motivo válido largo");

    verify(repository).save(any());
  }

  @Test
  void pendingSummary_countsPendingAndSoonestDeadline_ignoringTerminals() {
    SifenNumberVoidingEvent p1 = new SifenNumberVoidingEvent();
    p1.setStatus(SifenNumberVoidingStatus.PENDING);
    p1.setDeadlineDate(LocalDate.of(2026, 10, 15));
    SifenNumberVoidingEvent p2 = new SifenNumberVoidingEvent();
    p2.setStatus(SifenNumberVoidingStatus.PENDING);
    p2.setDeadlineDate(LocalDate.of(2026, 9, 15));
    when(repository.findByTenantIdAndStatus(TENANT_ID, SifenNumberVoidingStatus.PENDING))
        .thenReturn(List.of(p1, p2));

    var summary = service.pendingSummary(TENANT_ID);

    assertThat(summary).isPresent();
    assertThat(summary.get().count()).isEqualTo(2);
    assertThat(summary.get().soonestDeadline()).isEqualTo(LocalDate.of(2026, 9, 15));
  }

  @Test
  void pendingSummary_emptyWhenNoPending() {
    when(repository.findByTenantIdAndStatus(TENANT_ID, SifenNumberVoidingStatus.PENDING))
        .thenReturn(List.of());
    assertThat(service.pendingSummary(TENANT_ID)).isEmpty();
  }

  // ── Issue #205 AC-1: skip approved voided numbers at emission time ───────────────────────────

  @Test
  void skipApprovedVoidedNumbers_skipsPastAnApprovedCoveringRange() {
    SifenNumberVoidingEvent approved = new SifenNumberVoidingEvent();
    approved.setId(1L);
    approved.setStatus(SifenNumberVoidingStatus.APPROVED);
    approved.setRangeFrom(1);
    approved.setRangeTo(3);

    when(repository
            .findByTenantIdAndFiscalStamp_IdAndDocumentTypeAndStatusInAndRangeFromLessThanEqualAndRangeToGreaterThanEqual(
                eq(TENANT_ID), eq(9L), eq(SifenDocumentType.FACTURA), any(), eq(1), eq(1)))
        .thenReturn(List.of(approved));
    when(repository
            .findByTenantIdAndFiscalStamp_IdAndDocumentTypeAndStatusInAndRangeFromLessThanEqualAndRangeToGreaterThanEqual(
                eq(TENANT_ID), eq(9L), eq(SifenDocumentType.FACTURA), any(), eq(4), eq(4)))
        .thenReturn(List.of());

    assertThat(service.skipApprovedVoidedNumbers(TENANT_ID, 9L, 1)).isEqualTo(4);
  }

  @Test
  void skipApprovedVoidedNumbers_noOpWhenNothingCovers() {
    when(repository
            .findByTenantIdAndFiscalStamp_IdAndDocumentTypeAndStatusInAndRangeFromLessThanEqualAndRangeToGreaterThanEqual(
                eq(TENANT_ID), eq(9L), eq(SifenDocumentType.FACTURA), any(), eq(1), eq(1)))
        .thenReturn(List.of());

    assertThat(service.skipApprovedVoidedNumbers(TENANT_ID, 9L, 1)).isEqualTo(1);
  }

  // ── Issue #205 AC-4: superseded (redundant) pending/rejected events ──────────────────────────

  /**
   * Reproduces the "comprobante 1060" bug report: an auto-recorded {@code PENDING} voiding for one
   * invoice number, plus a separate manual voiding whose already-{@code APPROVED} range also covers
   * it. The redundant pending event must not count toward {@code pendingSummary}, and the paged
   * list must flag it {@code supersededByApproved}.
   */
  @Test
  void listForTenant_flagsASupersededPendingEvent_andExcludesItFromThePendingSummary() {
    SifenNumberVoidingEvent pending = new SifenNumberVoidingEvent();
    pending.setId(10L);
    pending.setTenantId(TENANT_ID);
    pending.setFiscalStamp(stamp());
    pending.setDocumentType(SifenDocumentType.FACTURA);
    pending.setStatus(SifenNumberVoidingStatus.PENDING);
    pending.setRangeFrom(1060);
    pending.setRangeTo(1060);
    pending.setReason("Factura rechazada por SIFEN; la numeración no será reutilizada.");
    pending.setDeadlineDate(LocalDate.of(2026, 10, 15));
    pending.setCreatedAt(LocalDateTime.of(2026, 9, 1, 10, 0));

    SifenNumberVoidingEvent approved = new SifenNumberVoidingEvent();
    approved.setId(11L);
    approved.setStatus(SifenNumberVoidingStatus.APPROVED);
    approved.setRangeFrom(1055);
    approved.setRangeTo(1070);

    when(repository.findByTenantId(eq(TENANT_ID), any(org.springframework.data.domain.Sort.class)))
        .thenReturn(List.of(pending));
    when(repository.findByTenantIdAndStatus(TENANT_ID, SifenNumberVoidingStatus.PENDING))
        .thenReturn(List.of(pending));
    when(repository
            .findByTenantIdAndFiscalStamp_IdAndDocumentTypeAndStatusInAndRangeFromLessThanEqualAndRangeToGreaterThanEqual(
                eq(TENANT_ID), eq(9L), eq(SifenDocumentType.FACTURA), any(), eq(1060), eq(1060)))
        .thenReturn(List.of(approved));

    var out = service.listForTenant(TENANT_ID, 0, 10);

    assertThat(out.content()).hasSize(1);
    assertThat(out.content().get(0).supersededByApproved()).isTrue();
    assertThat(out.pendingCount()).isZero();
    assertThat(out.soonestPendingDeadline()).isNull();
  }

  // ── HU-84: tabs, search and counts ───────────────────────────────────────────────────────

  private SifenNumberVoidingEvent listed(
      long id, int number, SifenNumberVoidingStatus status, LocalDate deadline, String message) {
    SifenNumberVoidingEvent e = new SifenNumberVoidingEvent();
    e.setId(id);
    e.setTenantId(TENANT_ID);
    e.setFiscalStamp(stamp());
    e.setDocumentType(SifenDocumentType.FACTURA);
    e.setRangeFrom(number);
    e.setRangeTo(number);
    e.setStatus(status);
    e.setReason("Motivo de prueba suficientemente largo");
    e.setMessage(message);
    e.setDeadlineDate(deadline);
    e.setCreatedAt(LocalDateTime.of(2026, 9, 1, 10, 0));
    return e;
  }

  private List<SifenNumberVoidingEvent> aMixedList() {
    LocalDate past = LocalDate.now().minusDays(5);
    LocalDate future = LocalDate.now().plusDays(9);
    return List.of(
        listed(1, 33, SifenNumberVoidingStatus.REJECTED, past, "Número de timbrado no corresponde"),
        listed(2, 10001, SifenNumberVoidingStatus.PENDING, future, null),
        listed(3, 10002, SifenNumberVoidingStatus.PENDING, future.plusDays(3), null),
        listed(4, 10011, SifenNumberVoidingStatus.APPROVED, future, null),
        listed(5, 10012, SifenNumberVoidingStatus.RESOLVED_MANUALLY, past, null),
        listed(6, 10013, SifenNumberVoidingStatus.CANCELLED, past, null));
  }

  private void stubMixedList() {
    when(repository.findByTenantId(eq(TENANT_ID), any(org.springframework.data.domain.Sort.class)))
        .thenReturn(aMixedList());
  }

  @Test
  void listForTenant_countsEachTab_andSizesTheActionSummary() {
    stubMixedList();

    var out =
        service.listForTenant(TENANT_ID, 0, 10, SifenNumberVoidingService.ListFilter.ALL, null);

    assertThat(out.counts().action()).isEqualTo(3);
    assertThat(out.counts().approved()).isEqualTo(1);
    assertThat(out.counts().resolved()).isEqualTo(2);
    assertThat(out.counts().all()).isEqualTo(6);
    assertThat(out.overdueActionCount()).isEqualTo(1);
    assertThat(out.soonestActionDeadline()).isEqualTo(LocalDate.now().plusDays(9));
  }

  @Test
  void listForTenant_eachFilterReturnsOnlyItsRows_andTheCountsStayTenantWide() {
    stubMixedList();

    var action =
        service.listForTenant(TENANT_ID, 0, 10, SifenNumberVoidingService.ListFilter.ACTION, null);
    var approved =
        service.listForTenant(
            TENANT_ID, 0, 10, SifenNumberVoidingService.ListFilter.APPROVED, null);
    var resolved =
        service.listForTenant(
            TENANT_ID, 0, 10, SifenNumberVoidingService.ListFilter.RESOLVED, null);

    assertThat(action.content()).extracting(r -> r.id()).containsExactly(1L, 2L, 3L);
    assertThat(approved.content()).extracting(r -> r.id()).containsExactly(4L);
    assertThat(resolved.content()).extracting(r -> r.id()).containsExactly(5L, 6L);
    assertThat(action.totalElements()).isEqualTo(3);
    assertThat(action.counts().all()).isEqualTo(6);
  }

  @Test
  void listForTenant_aSupersededRowCountsAsResolved_notAsActionable() {
    SifenNumberVoidingEvent pending =
        listed(10, 1060, SifenNumberVoidingStatus.PENDING, LocalDate.now().plusDays(9), null);
    SifenNumberVoidingEvent approved = new SifenNumberVoidingEvent();
    approved.setId(11L);
    approved.setStatus(SifenNumberVoidingStatus.APPROVED);
    approved.setRangeFrom(1055);
    approved.setRangeTo(1070);
    when(repository.findByTenantId(eq(TENANT_ID), any(org.springframework.data.domain.Sort.class)))
        .thenReturn(List.of(pending));
    when(repository
            .findByTenantIdAndFiscalStamp_IdAndDocumentTypeAndStatusInAndRangeFromLessThanEqualAndRangeToGreaterThanEqual(
                eq(TENANT_ID), eq(9L), eq(SifenDocumentType.FACTURA), any(), eq(1060), eq(1060)))
        .thenReturn(List.of(approved));

    var out =
        service.listForTenant(
            TENANT_ID, 0, 10, SifenNumberVoidingService.ListFilter.RESOLVED, null);

    assertThat(out.content()).hasSize(1);
    assertThat(out.counts().action()).isZero();
    assertThat(out.counts().resolved()).isEqualTo(1);
  }

  @Test
  void listForTenant_searchMatchesTheNumber_theRange_theMessageAndTheReason() {
    stubMixedList();
    var ALL = SifenNumberVoidingService.ListFilter.ALL;

    assertThat(service.listForTenant(TENANT_ID, 0, 10, ALL, "10001").content())
        .extracting(r -> r.id())
        .containsExactly(2L);
    assertThat(service.listForTenant(TENANT_ID, 0, 10, ALL, "TIMBRADO").content())
        .extracting(r -> r.id())
        .containsExactly(1L);
    assertThat(service.listForTenant(TENANT_ID, 0, 10, ALL, "suficientemente").content())
        .hasSize(6);
    assertThat(service.listForTenant(TENANT_ID, 0, 10, ALL, "zzz").content()).isEmpty();
    // The counts do not move with the text.
    assertThat(service.listForTenant(TENANT_ID, 0, 10, ALL, "zzz").counts().all()).isEqualTo(6);
  }

  @Test
  void listForTenant_searchByANumberInsideARange() {
    SifenNumberVoidingEvent range =
        listed(20, 100, SifenNumberVoidingStatus.PENDING, LocalDate.now().plusDays(9), null);
    range.setRangeTo(120);
    when(repository.findByTenantId(eq(TENANT_ID), any(org.springframework.data.domain.Sort.class)))
        .thenReturn(List.of(range));

    var out =
        service.listForTenant(TENANT_ID, 0, 10, SifenNumberVoidingService.ListFilter.ALL, "110");

    assertThat(out.content()).hasSize(1);
  }

  @Test
  void listForTenant_pagesTheFilteredRows() {
    stubMixedList();

    var second =
        service.listForTenant(TENANT_ID, 1, 2, SifenNumberVoidingService.ListFilter.ALL, null);

    assertThat(second.content()).extracting(r -> r.id()).containsExactly(3L, 4L);
    assertThat(second.totalPages()).isEqualTo(3);
    assertThat(second.totalElements()).isEqualTo(6);
    assertThat(
            service
                .listForTenant(TENANT_ID, 9, 2, SifenNumberVoidingService.ListFilter.ALL, null)
                .content())
        .isEmpty();
  }

  @Test
  void listFilter_parse_unknownOrMissingMeansAll() {
    assertThat(SifenNumberVoidingService.ListFilter.parse(null))
        .isEqualTo(SifenNumberVoidingService.ListFilter.ALL);
    assertThat(SifenNumberVoidingService.ListFilter.parse("  "))
        .isEqualTo(SifenNumberVoidingService.ListFilter.ALL);
    assertThat(SifenNumberVoidingService.ListFilter.parse("nonsense"))
        .isEqualTo(SifenNumberVoidingService.ListFilter.ALL);
    assertThat(SifenNumberVoidingService.ListFilter.parse("action"))
        .isEqualTo(SifenNumberVoidingService.ListFilter.ACTION);
  }

  // ── HU-80: resolve a rejected voiding manually ───────────────────────────────────────────

  private SifenNumberVoidingEvent eventWithStatus(SifenNumberVoidingStatus status) {
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setId(7L);
    event.setTenantId(TENANT_ID);
    event.setFiscalStamp(stamp());
    event.setInvoiceId(INVOICE_ID);
    event.setDocumentType(SifenDocumentType.FACTURA);
    event.setRangeFrom(42);
    event.setRangeTo(42);
    event.setStatus(status);
    event.setDeadlineDate(LocalDate.of(2026, 10, 15));
    event.setCreatedAt(LocalDateTime.of(2026, 9, 1, 10, 0));
    event.setMessage("Número de timbrado no corresponde al contribuyente");
    return event;
  }

  @Test
  void resolveManually_marksARejectedEventAndKeepsWhoWhenAndWhy() {
    SifenNumberVoidingEvent event = eventWithStatus(SifenNumberVoidingStatus.REJECTED);
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));

    var out =
        service.resolveManually(
            TENANT_ID, 7L, "ALREADY_REPORTED", "  Ya la reporté desde el portal  ", "Tania Nuñez");

    assertThat(event.getStatus()).isEqualTo(SifenNumberVoidingStatus.RESOLVED_MANUALLY);
    assertThat(event.getResolvedBy()).isEqualTo("Tania Nuñez");
    assertThat(event.getResolvedAt()).isNotNull();
    assertThat(event.getResolutionReasonCode()).isEqualTo("ALREADY_REPORTED");
    assertThat(event.getResolutionDetail()).isEqualTo("Ya la reporté desde el portal");
    assertThat(out.status()).isEqualTo("RESOLVED_MANUALLY");
    assertThat(out.resolvedBy()).isEqualTo("Tania Nuñez");
    assertThat(out.resolutionDetail()).isEqualTo("Ya la reporté desde el portal");
    assertThat(out.resolvedAt()).isNotNull();
    assertThat(out.rejectionKind()).isNull();
    // Nothing is ever sent to SIFEN by resolving.
    verify(eventClient, never()).send(anyLong(), anyString(), anyString());
  }

  @Test
  void resolveManually_rejectsAnUnknownReasonAndAShortDetail() {
    SifenNumberVoidingEvent event = eventWithStatus(SifenNumberVoidingStatus.REJECTED);
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));

    assertThatThrownBy(
            () -> service.resolveManually(TENANT_ID, 7L, "WHATEVER", "Detalle suficiente", "x"))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            ex -> {
              assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(ex.getReason()).isEqualTo("INVALID_RESOLUTION_REASON");
            });
    assertThatThrownBy(() -> service.resolveManually(TENANT_ID, 7L, "OTHER", "corto", "x"))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            ex -> {
              assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.BAD_REQUEST);
              assertThat(ex.getReason()).isEqualTo("RESOLUTION_DETAIL_INVALID");
            });
    assertThat(event.getStatus()).isEqualTo(SifenNumberVoidingStatus.REJECTED);
  }

  @Test
  void resolveManually_onlyAppliesToRejectedEvents() {
    for (SifenNumberVoidingStatus status :
        List.of(
            SifenNumberVoidingStatus.PENDING,
            SifenNumberVoidingStatus.APPROVED,
            SifenNumberVoidingStatus.CANCELLED,
            SifenNumberVoidingStatus.RESOLVED_MANUALLY)) {
      SifenNumberVoidingEvent event = eventWithStatus(status);
      when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));
      assertThatThrownBy(
              () -> service.resolveManually(TENANT_ID, 7L, "OTHER", "Detalle suficiente", "Tania"))
          .isInstanceOfSatisfying(
              ResponseStatusException.class,
              ex -> {
                assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
                assertThat(ex.getReason()).isEqualTo("SIFEN_NUMBER_VOIDING_NOT_RESOLVABLE");
              });
      assertThat(event.getStatus()).isEqualTo(status);
    }
  }

  @Test
  void reopen_goesBackToRejectedAndClearsTheResolution() {
    SifenNumberVoidingEvent event = eventWithStatus(SifenNumberVoidingStatus.RESOLVED_MANUALLY);
    event.setResolvedAt(LocalDateTime.of(2026, 12, 17, 10, 0));
    event.setResolvedBy("Tania Nuñez");
    event.setResolutionReasonCode("OTHER");
    event.setResolutionDetail("Detalle suficiente");
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));

    var out = service.reopen(TENANT_ID, 7L);

    assertThat(event.getStatus()).isEqualTo(SifenNumberVoidingStatus.REJECTED);
    assertThat(event.getResolvedAt()).isNull();
    assertThat(event.getResolvedBy()).isNull();
    assertThat(event.getResolutionReasonCode()).isNull();
    assertThat(event.getResolutionDetail()).isNull();
    assertThat(out.status()).isEqualTo("REJECTED");
    assertThat(out.rejectionKind()).isEqualTo("STAMP_NOT_OWNED");
  }

  @Test
  void reopen_failsWhenTheEventWasNotResolvedManually() {
    SifenNumberVoidingEvent event = eventWithStatus(SifenNumberVoidingStatus.REJECTED);
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));

    assertThatThrownBy(() -> service.reopen(TENANT_ID, 7L))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            ex -> {
              assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
              assertThat(ex.getReason()).isEqualTo("SIFEN_NUMBER_VOIDING_NOT_RESOLVED");
            });
  }

  @Test
  void submit_isRefusedForAnEventResolvedManually_untilItIsReopened() {
    SifenNumberVoidingEvent event = eventWithStatus(SifenNumberVoidingStatus.RESOLVED_MANUALLY);
    when(repository.findByIdAndTenantId(7L, TENANT_ID)).thenReturn(Optional.of(event));

    assertThatThrownBy(() -> service.submit(TENANT_ID, 7L, "Motivo válido"))
        .isInstanceOfSatisfying(
            ResponseStatusException.class,
            ex -> {
              assertThat(ex.getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
              assertThat(ex.getReason()).isEqualTo("SIFEN_NUMBER_VOIDING_ALREADY_RESOLVED");
            });
    verify(eventClient, never()).send(anyLong(), anyString(), anyString());
  }

  @Test
  void classifyRejection_recognisesAStampThatDoesNotBelongToTheTaxpayer() {
    assertThat(
            SifenNumberVoidingService.classifyRejection(
                "Número de timbrado no corresponde al contribuyente"))
        .isEqualTo("STAMP_NOT_OWNED");
    assertThat(
            SifenNumberVoidingService.classifyRejection(
                "NUMERO DE TIMBRADO NO CORRESPONDE AL CONTRIBUYENTE"))
        .isEqualTo("STAMP_NOT_OWNED");
    assertThat(SifenNumberVoidingService.classifyRejection("Rango de numeración inconsistente"))
        .isNull();
    assertThat(SifenNumberVoidingService.classifyRejection(null)).isNull();
  }

  private static Document newDocument() {
    try {
      DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
      factory.setNamespaceAware(true);
      return factory.newDocumentBuilder().newDocument();
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  /** Rejected, corrected and resent (record cancelled), then rejected again. */
  @Test
  void recordPendingForRejectedInvoice_reopensTheCancelledRecord_onASecondRejection() {
    SifenNumberVoidingEvent cancelled = new SifenNumberVoidingEvent();
    cancelled.setInvoiceId(INVOICE_ID);
    cancelled.setStatus(SifenNumberVoidingStatus.CANCELLED);
    cancelled.setDeadlineDate(LocalDate.of(2020, 1, 15));
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.of(cancelled));

    service.recordPendingForRejectedInvoice(TENANT_ID, INVOICE_ID);

    assertThat(cancelled.getStatus()).isEqualTo(SifenNumberVoidingStatus.PENDING);
    assertThat(cancelled.getDeadlineDate())
        .isEqualTo(
            SifenNumberVoidingService.computeDeadline(LocalDate.now(timeProperties.zoneId())));
  }

  @Test
  void everyNewRejectionAfterAResend_isPendingAgain_withoutThePreviousAnswer() {
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setInvoiceId(INVOICE_ID);
    event.setStatus(SifenNumberVoidingStatus.PENDING);
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.of(event));

    for (int rejection = 2; rejection <= 4; rejection++) {
      event.setStatus(SifenNumberVoidingStatus.RESOLVED_MANUALLY);
      event.setSubmittedAt(java.time.LocalDateTime.now());
      event.setResultCode("4004");
      event.setMessage("Rango inconsistente");
      event.setResolvedBy("admin");
      event.setResolutionReasonCode("OTHER");
      event.setResolutionDetail("resuelto en el portal");
      service.cancelPendingForInvoice(INVOICE_ID);

      service.recordPendingForRejectedInvoice(TENANT_ID, INVOICE_ID);

      assertThat(event.getStatus()).isEqualTo(SifenNumberVoidingStatus.PENDING);
      assertThat(event.getSubmittedAt()).isNull();
      assertThat(event.getResultCode()).isNull();
      assertThat(event.getMessage()).isNull();
      assertThat(event.getResolvedBy()).isNull();
      assertThat(event.getResolutionReasonCode()).isNull();
      assertThat(event.getResolutionDetail()).isNull();
    }
  }

  // --- A voiding record of an invoice SIFEN ended up accepting ---

  private SifenNumberVoidingEvent pendingEventOfInvoice() {
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setTenantId(TENANT_ID);
    event.setFiscalStamp(stamp());
    event.setInvoiceId(INVOICE_ID);
    event.setDocumentType(SifenDocumentType.FACTURA);
    event.setRangeFrom(42);
    event.setRangeTo(42);
    event.setReason("x");
    event.setStatus(SifenNumberVoidingStatus.PENDING);
    event.setDeadlineDate(LocalDate.of(2027, 1, 15));
    event.setCreatedAt(java.time.LocalDateTime.of(2026, 12, 29, 17, 56));
    return event;
  }

  private void invoiceWasAccepted() {
    when(invoiceRepository.findIdsBySifenStatusIn(
            org.mockito.ArgumentMatchers.anyCollection(),
            org.mockito.ArgumentMatchers.anyCollection()))
        .thenReturn(java.util.List.of(INVOICE_ID));
  }

  @Test
  void listForTenant_leavesOutTheRecordOfAnAcceptedInvoice() {
    when(repository.findByTenantId(
            org.mockito.ArgumentMatchers.eq(TENANT_ID),
            org.mockito.ArgumentMatchers.any(org.springframework.data.domain.Sort.class)))
        .thenReturn(java.util.List.of(pendingEventOfInvoice()));
    invoiceWasAccepted();

    var page = service.listForTenant(TENANT_ID, 0, 10);

    assertThat(page.content()).isEmpty();
    assertThat(page.counts().all()).isZero();
  }

  @Test
  void pendingSummary_doesNotWarnAboutAnAcceptedInvoice() {
    when(repository.findByTenantIdAndStatus(TENANT_ID, SifenNumberVoidingStatus.PENDING))
        .thenReturn(java.util.List.of(pendingEventOfInvoice()));
    invoiceWasAccepted();

    assertThat(service.pendingSummary(TENANT_ID)).isEmpty();
  }

  @Test
  void statusForInvoice_isEmptyOnceTheInvoiceWasAccepted() {
    when(repository.findByInvoiceId(INVOICE_ID)).thenReturn(Optional.of(pendingEventOfInvoice()));
    invoiceWasAccepted();

    assertThat(service.statusForInvoice(INVOICE_ID)).isEmpty();
  }

  @Test
  void submit_refusesToVoidTheNumberOfAnAcceptedInvoice() {
    when(repository.findByIdAndTenantId(7L, TENANT_ID))
        .thenReturn(Optional.of(pendingEventOfInvoice()));
    invoiceWasAccepted();

    org.assertj.core.api.Assertions.assertThatThrownBy(
            () -> service.submit(TENANT_ID, 7L, "motivo"))
        .isInstanceOf(ResponseStatusException.class)
        .hasMessageContaining("SIFEN_INVOICE_ALREADY_APPROVED");
  }
}
