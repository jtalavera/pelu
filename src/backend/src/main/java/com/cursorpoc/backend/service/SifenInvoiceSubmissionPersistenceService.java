package com.cursorpoc.backend.service;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.enums.SifenInvoiceEventType;
import com.cursorpoc.backend.domain.enums.SifenSubmissionStatus;
import com.cursorpoc.backend.repository.InvoiceRepository;
import java.time.Duration;
import java.time.LocalDateTime;
import java.util.Optional;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * SIFEN HU-06/HU-07: the short, separately-transactional DB reads/writes {@link
 * SifenInvoiceSubmissionService#submit} and {@link
 * SifenInvoiceSubmissionService#checkPendingStatus} need around the (non-transactional, potentially
 * slow) network call to SIFEN.
 *
 * <p>Split into its own bean — not just package-private methods on {@code
 * SifenInvoiceSubmissionService} — because Spring's {@code @Transactional} proxy only intercepts
 * calls that arrive from <b>outside</b> the bean; a same-class ("self-invoked") call bypasses the
 * proxy entirely and silently runs with no transaction at all, so any field mutated here would
 * never actually flush to the database if these methods stayed on the calling class. This was a
 * real, latent bug: every SIFEN e2e/homologation test exercised {@code submit}/{@code
 * checkPendingStatus} either through a fully-mocked repository (no real persistence context to
 * lose) or a JUnit "live" test with its own `@Transactional` test method wrapping everything in one
 * transaction — neither setup could have caught it. SIFEN HU-22 (Fase 5) is the first caller that
 * runs {@code submit()} through a real, no-test-shortcuts Spring context (a real invoice, issued
 * through {@code InvoiceController}, with no wrapping transaction), which is what surfaced it: the
 * invoice's {@code sifenSubmissionStatus}/{@code sifenQrUrl}/{@code sifenSignedAt} never persisted
 * even though the HTTP call to SIFEN's real (deliberately unreachable in {@code e2e}) endpoint
 * behaved exactly as documented.
 */
@Service
class SifenInvoiceSubmissionPersistenceService {

  /**
   * AC-07: Manual Técnico V150 ("La transmisión del DE firmado digitalmente contempla un plazo de
   * hasta 72 horas posteriores a la firma digital") — no es una regla propia, es la ventana real
   * que SIFEN exige.
   */
  static final Duration SIGNATURE_TRANSMISSION_WINDOW = Duration.ofHours(72);

  /**
   * Real finding, confirmed live against the actual SIFEN test sandbox through this exact
   * production code path (not just a test fixture): SIFEN's own server clock runs measurably behind
   * real UTC (verified against an external HTTP Date header at diagnosis time), so a
   * correctly-timestamped {@code dFecFirma} routinely gets rejected as {@code dCodRes=1004} "La
   * fecha y hora de la firma digital es adelantada". Every EP-05 homologación live test already
   * worked around this with its own local buffer (see e.g. {@code
   * SifenHomologationInvoiceSubmissionLiveTest}'s {@code CLOCK_SAFETY_BUFFER}) — this was
   * previously undocumented as a production-code gap because no test before this exercised {@code
   * prepareForSubmission} against the real sandbox through the real Spring-wired service (every
   * prior "live" test built its own document in isolation). Applied only to the value persisted as
   * {@code sifenSignedAt}/sent as {@code dFecFirma} — the local AC-07 window check below still
   * compares against the true, unbuffered {@code now}.
   */
  private static final Duration SIFEN_CLOCK_SKEW_BUFFER = Duration.ofMinutes(2);

  private final InvoiceRepository invoiceRepository;
  private final FemmeTimeProperties timeProperties;
  private final SifenInvoiceEventLogService eventLogService;
  private final BusinessMetrics businessMetrics;

  SifenInvoiceSubmissionPersistenceService(
      InvoiceRepository invoiceRepository,
      FemmeTimeProperties timeProperties,
      SifenInvoiceEventLogService eventLogService,
      BusinessMetrics businessMetrics) {
    this.invoiceRepository = invoiceRepository;
    this.timeProperties = timeProperties;
    this.eventLogService = eventLogService;
    this.businessMetrics = businessMetrics;
  }

  /**
   * AC-06/AC-07 guards, plus first-time persistence of {@code sifenSignedAt} — all inside one short
   * transaction, before any signing or network activity.
   */
  @Transactional
  LocalDateTime prepareForSubmission(long tenantId, long invoiceId) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    requireNotAlreadyApproved(invoice);

    LocalDateTime now = LocalDateTime.now(timeProperties.zoneId());
    LocalDateTime signedAt = invoice.getSifenSignedAt();
    if (signedAt == null) {
      signedAt = now.minus(SIFEN_CLOCK_SKEW_BUFFER);
      invoice.setSifenSignedAt(signedAt);
    }

    requireWithinTransmissionWindow(invoice, signedAt, now);
    return signedAt;
  }

  /**
   * Issue #175: wipes every SIFEN-result field on a {@code REJECTED} invoice so {@code
   * correctAndResendInvoice} can re-run it through the normal {@code prepareAndSign} + transmit
   * pipeline. Deliberately keeps {@code sifenControlNumber} and {@code sifenSecurityCode} — the CDC
   * never changes for a same-number correction (Manual Técnico V150 §6.5). {@code sifenSignedAt} is
   * cleared so {@link #prepareForSubmission} re-stamps it with the real resend instant (the
   * signature's {@code dFecFirma} must reflect when the corrected document is actually signed), and
   * the attempt/lease/retry bookkeeping is reset so the resend starts clean.
   */
  @Transactional
  void resetForCorrection(long tenantId, long invoiceId) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    if (invoice.getSifenSubmissionStatus() != SifenSubmissionStatus.REJECTED) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "INVOICE_NOT_REJECTED");
    }
    invoice.setSifenSubmissionStatus(null);
    invoice.setSifenSubmissionProtocolNumber(null);
    invoice.setSifenSubmissionResultCode(null);
    invoice.setSifenSubmissionMessage(null);
    invoice.setSifenSubmittedAt(null);
    invoice.setSifenQueryDocumentContent(null);
    invoice.setSifenBatchNumber(null);
    invoice.setSifenBatchPollCount(0);
    invoice.setSifenSignedAt(null);
    invoice.setSifenAttemptCount(0);
    invoice.setSifenNextAttemptAt(null);
    invoice.setSifenProcessingStartedAt(null);
  }

  @Transactional
  void persistQrData(long tenantId, long invoiceId, String qrUrl, String publicConsultationUrl) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    invoice.setSifenQrUrl(qrUrl);
    invoice.setSifenPublicConsultationUrl(publicConsultationUrl);
  }

  /**
   * RT-20: marks the invoice deliverable-but-not-yet-transmitted, right after signing and before
   * any network call to SIFEN — the state {@code InvoiceController#issue} leaves it in when it
   * returns, and what makes the KuDE (RT-28) already downloadable at that point.
   */
  @Transactional
  void markQueued(long tenantId, long invoiceId) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    invoice.setSifenSubmissionStatus(SifenSubmissionStatus.QUEUED);
  }

  /**
   * RT-20: claims exclusive processing rights for one transmit attempt under a pessimistic row lock
   * (see {@code InvoiceRepository#lockByIdAndTenantId}) — the actual defense against two Service
   * Bus consumers transmitting the same fiscal document twice, since Basic-tier PeekLock alone only
   * guarantees one consumer per message, not per invoice. Returns the attempt number
   * (post-increment) if claimed, empty if another attempt already holds an unexpired lease.
   */
  @Transactional
  Optional<Integer> claimForSubmission(long tenantId, long invoiceId, Duration leaseTtl) {
    Invoice invoice =
        invoiceRepository
            .lockByIdAndTenantId(invoiceId, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "INVOICE_NOT_FOUND"));
    LocalDateTime now = LocalDateTime.now(timeProperties.zoneId());
    LocalDateTime processingStartedAt = invoice.getSifenProcessingStartedAt();
    boolean leaseAvailable =
        processingStartedAt == null || processingStartedAt.isBefore(now.minus(leaseTtl));
    if (!leaseAvailable) {
      return Optional.empty();
    }
    invoice.setSifenProcessingStartedAt(now);
    int attempt = invoice.getSifenAttemptCount() + 1;
    invoice.setSifenAttemptCount(attempt);
    return Optional.of(attempt);
  }

  /** RT-20: releases the lease {@link #claimForSubmission} took, regardless of the outcome. */
  @Transactional
  void releaseLease(long tenantId, long invoiceId) {
    requireInvoice(tenantId, invoiceId).setSifenProcessingStartedAt(null);
  }

  /** RT-20: schedules the next backoff attempt — read back by {@code SifenSubmissionReconciler}. */
  @Transactional
  void scheduleRetry(long tenantId, long invoiceId, LocalDateTime nextAttemptAt) {
    requireInvoice(tenantId, invoiceId).setSifenNextAttemptAt(nextAttemptAt);
  }

  /** RT-20: clears the retry schedule once an invoice reaches a terminal outcome. */
  @Transactional
  void clearRetrySchedule(long tenantId, long invoiceId) {
    requireInvoice(tenantId, invoiceId).setSifenNextAttemptAt(null);
  }

  /**
   * @param documentContent HU-07 AC-03: the full document content SIFEN returns from a query
   *     resolution (null for a HU-06 reception-service result, which never includes it).
   */
  @Transactional
  void recordResult(
      long tenantId,
      long invoiceId,
      SifenSubmissionResult result,
      boolean responseReceived,
      String documentContent) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    // Issue #268: count a SIFEN verdict once, when the status actually changes (a re-query that
    // confirms an already-recorded verdict is not a new result).
    if (invoice.getSifenSubmissionStatus() != result.status()) {
      businessMetrics.sifenResult(tenantId, result.status());
    }
    invoice.setSifenSubmissionStatus(result.status());
    invoice.setSifenSubmissionProtocolNumber(result.protocolNumber());
    invoice.setSifenSubmissionResultCode(result.resultCode());
    invoice.setSifenSubmissionMessage(result.message());
    // AC-05: sifenSubmittedAt stays null while pending verification — no response was ever
    // actually received, so AC-07's "never sent before" condition must still hold on retry.
    if (responseReceived) {
      invoice.setSifenSubmittedAt(result.processedAt());
    }
    if (documentContent != null) {
      invoice.setSifenQueryDocumentContent(documentContent);
    }
    eventLogService.record(
        tenantId,
        invoiceId,
        SifenInvoiceEventType.SUBMISSION,
        result.resultCode(),
        result.message());
  }

  /**
   * SIFEN envío por lote: records (or, with {@code null}, forgets) the {@code dProtConsLote} of the
   * lote the invoice was sent in.
   */
  @Transactional
  void setBatchNumber(long tenantId, long invoiceId, String batchNumber) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    invoice.setSifenBatchNumber(batchNumber);
    invoice.setSifenBatchPollCount(0);
  }

  /**
   * SIFEN envío por lote: one more consulta-lote poll was made for the invoice's lote.
   *
   * @return the poll count including this one.
   */
  @Transactional
  int incrementBatchPollCount(long tenantId, long invoiceId) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    int pollsMade = invoice.getSifenBatchPollCount() + 1;
    invoice.setSifenBatchPollCount(pollsMade);
    return pollsMade;
  }

  /** SIFEN envío por lote: the lote number to poll, if the invoice was sent in one. */
  @Transactional(readOnly = true)
  Optional<String> findBatchNumber(long tenantId, long invoiceId) {
    return Optional.ofNullable(requireInvoice(tenantId, invoiceId).getSifenBatchNumber())
        .filter(n -> !n.isBlank());
  }

  /**
   * SIFEN envío por lote: how many consulta-lote polls the invoice's lote has had — empty unless
   * the invoice is pending in a lote. Drives the listener's count-based polling cadence.
   */
  @Transactional(readOnly = true)
  Optional<Integer> findPendingBatchPollCount(long tenantId, long invoiceId) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    boolean pendingInBatch =
        invoice.getSifenSubmissionStatus() == SifenSubmissionStatus.PENDING_VERIFICATION
            && invoice.getSifenBatchNumber() != null
            && !invoice.getSifenBatchNumber().isBlank();
    return pendingInBatch ? Optional.of(invoice.getSifenBatchPollCount()) : Optional.empty();
  }

  /**
   * True while SIFEN has never answered about this document (no {@code sifenSubmittedAt}) and it
   * can still be transmitted: inside the 72h signature window.
   */
  @Transactional(readOnly = true)
  boolean isAwaitingFirstAcknowledgement(long tenantId, long invoiceId) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    LocalDateTime signedAt = invoice.getSifenSignedAt();
    return invoice.getSifenSubmittedAt() == null
        && (signedAt == null
            || Duration.between(signedAt, LocalDateTime.now(timeProperties.zoneId()))
                    .compareTo(SIGNATURE_TRANSMISSION_WINDOW)
                <= 0);
  }

  /** Hands the invoice back to {@code SifenSubmissionReconciler} with a fresh set of attempts. */
  @Transactional
  void requeueForResend(long tenantId, long invoiceId) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    invoice.setSifenAttemptCount(0);
    invoice.setSifenNextAttemptAt(LocalDateTime.now(timeProperties.zoneId()));
  }

  @Transactional(readOnly = true)
  boolean isPendingVerification(long tenantId, long invoiceId) {
    return requireInvoice(tenantId, invoiceId).getSifenSubmissionStatus()
        == SifenSubmissionStatus.PENDING_VERIFICATION;
  }

  @Transactional(readOnly = true)
  String requirePendingInvoiceControlNumber(long tenantId, long invoiceId) {
    Invoice invoice = requireInvoice(tenantId, invoiceId);
    if (invoice.getSifenSubmissionStatus() != SifenSubmissionStatus.PENDING_VERIFICATION) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "SIFEN_INVOICE_NOT_PENDING_VERIFICATION");
    }
    String cdc = invoice.getSifenControlNumber();
    if (cdc == null || cdc.isBlank()) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "SIFEN_INVOICE_MISSING_CONTROL_NUMBER");
    }
    return cdc;
  }

  private Invoice requireInvoice(long tenantId, long invoiceId) {
    return invoiceRepository
        .findByIdAndTenant_Id(invoiceId, tenantId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "INVOICE_NOT_FOUND"));
  }

  /** AC-06: an invoice already Aprobado/Aprobado con observación can never be sent again. */
  private static void requireNotAlreadyApproved(Invoice invoice) {
    SifenSubmissionStatus status = invoice.getSifenSubmissionStatus();
    if (status == SifenSubmissionStatus.APPROVED
        || status == SifenSubmissionStatus.APPROVED_WITH_OBSERVATION) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "SIFEN_INVOICE_ALREADY_APPROVED");
    }
  }

  /**
   * AC-07: blocked only if this document was signed more than 72h ago AND has never actually
   * received a response from SIFEN before (a rejected-then-retried or pending-then-retried
   * submission this stale should go through HU-07's status check instead of a blind resend).
   */
  private static void requireWithinTransmissionWindow(
      Invoice invoice, LocalDateTime signedAt, LocalDateTime now) {
    boolean neverReceivedAResponse = invoice.getSifenSubmittedAt() == null;
    if (neverReceivedAResponse
        && Duration.between(signedAt, now).compareTo(SIGNATURE_TRANSMISSION_WINDOW) > 0) {
      throw new ResponseStatusException(HttpStatus.PRECONDITION_FAILED, "SIFEN_SIGNATURE_EXPIRED");
    }
  }
}
