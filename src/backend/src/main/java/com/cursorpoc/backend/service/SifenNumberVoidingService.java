package com.cursorpoc.backend.service;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.FiscalStamp;
import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.SifenNumberVoidingEvent;
import com.cursorpoc.backend.domain.enums.InvoiceStatus;
import com.cursorpoc.backend.domain.enums.SifenNumberVoidingStatus;
import com.cursorpoc.backend.domain.enums.SifenSubmissionStatus;
import com.cursorpoc.backend.repository.FiscalStampRepository;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.repository.SifenNumberVoidingEventRepository;
import com.cursorpoc.backend.stock.InvoiceStockEvent;
import com.cursorpoc.backend.web.dto.PagedSifenNumberVoidingResponse;
import com.cursorpoc.backend.web.dto.SifenNumberVoidingEventResponse;
import java.text.Normalizer;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.stream.Stream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.context.ApplicationEventPublisherAware;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.domain.Sort;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import org.w3c.dom.Document;

/**
 * RT-25 (Hardening_SIFEN.md): "Inutilización de numeración" governance — Manual Técnico V150
 * sección 11.6.2 requires reporting an unused document number range within the first 15 natural
 * days of the month following the event, and makes it mandatory when a rejected DE leaves a number
 * that will never be reused (the CDC embeds the invoice number, so a rejected invoice's number
 * can't simply be retried under the same CDC — Manual Técnico V150 sección 11.1, Tabla J). Only
 * {@link SifenNumberVoidingEventXmlService} existed before this, exercised solely by homologación
 * tests — no endpoint, no production trigger.
 *
 * <p><b>Deliberately synchronous, unlike {@link SifenInvoiceSubmissionService}'s RT-20 split.</b>
 * RT-20 moved SIFEN transmission off the request thread because it sits in the customer-facing
 * "issue an invoice" hot path. Submitting a voiding event is an admin-initiated, low-frequency
 * action — the same category {@link SifenInvoiceCancellationService} (HU-10) already handles
 * synchronously, and this mirrors that class's structure directly: build the unsigned event ({@link
 * SifenNumberVoidingEventXmlService}), sign it ({@link SifenDocumentSigningService#signEvent}),
 * send it ({@link SifenEventClient}), persist the result. No new queue abstraction is introduced.
 *
 * <p><b>Automatic trigger.</b> {@code recordPendingForRejectedInvoice} is called by {@code
 * SifenSubmissionQueueListener} the moment a transmit attempt resolves {@code REJECTED} — it only
 * *records* the pending voiding (status {@link SifenNumberVoidingStatus#PENDING}, a placeholder
 * reason, and the computed 15-day deadline); it never auto-submits to SIFEN. An admin reviews and
 * confirms the reason before it's actually sent — same "informative, not a hard action" posture
 * RT-19 uses for the homologación status. Idempotent: {@link
 * SifenNumberVoidingEventRepository#findByInvoiceId} guards against creating a second record for
 * the same invoice.
 */
@Service
public class SifenNumberVoidingService implements ApplicationEventPublisherAware {

  /**
   * Stock integration (HU-64): an approved number inutilización reverses the sale in Stock.
   * Defaults to a no-op so plain unit tests that construct this service directly need no publisher.
   */
  private ApplicationEventPublisher events = event -> {};

  @Override
  public void setApplicationEventPublisher(ApplicationEventPublisher applicationEventPublisher) {
    this.events = applicationEventPublisher;
  }

  private static final Logger log = LoggerFactory.getLogger(SifenNumberVoidingService.class);

  static final String AUTO_TRIGGER_REASON_PLACEHOLDER =
      "Factura rechazada por SIFEN; la numeración no será reutilizada.";

  /** HU-80: why an administrator may declare a rejected voiding resolved outside the app. */
  static final Set<String> RESOLUTION_REASON_CODES =
      Set.of("ALREADY_REPORTED", "NOT_APPLICABLE", "OTHER");

  static final int RESOLUTION_DETAIL_MIN_LENGTH = 10;
  static final int RESOLUTION_DETAIL_MAX_LENGTH = 500;

  /** "Genuinely dead" per Manual Técnico V150 — SIFEN accepted the inutilización. */
  private static final List<SifenNumberVoidingStatus> APPROVED_STATUSES =
      List.of(
          SifenNumberVoidingStatus.APPROVED, SifenNumberVoidingStatus.APPROVED_WITH_OBSERVATION);

  /** Statuses that still require admin action / count as "pending to resolve". */
  private static final List<SifenNumberVoidingStatus> ACTIONABLE_STATUSES =
      List.of(SifenNumberVoidingStatus.PENDING, SifenNumberVoidingStatus.REJECTED);

  private static final List<SifenNumberVoidingStatus> REUSABLE_NUMBER_STATUSES =
      List.of(
          SifenNumberVoidingStatus.PENDING,
          SifenNumberVoidingStatus.REJECTED,
          SifenNumberVoidingStatus.RESOLVED_MANUALLY);

  /** SIFEN holds the document: its number was used (a cancelled one was approved first). */
  private static final List<SifenSubmissionStatus> ACCEPTED_INVOICE_STATUSES =
      List.of(
          SifenSubmissionStatus.APPROVED,
          SifenSubmissionStatus.APPROVED_WITH_OBSERVATION,
          SifenSubmissionStatus.CANCELLED);

  private final SifenNumberVoidingEventRepository repository;
  private final InvoiceRepository invoiceRepository;
  private final FiscalStampRepository fiscalStampRepository;
  private final SifenNumberVoidingEventXmlService eventXmlService;
  private final SifenDocumentSigningService signingService;
  private final SifenEventClient eventClient;
  private final FemmeTimeProperties timeProperties;

  /**
   * Same self-invocation-bypasses-{@code @Transactional} pitfall {@link
   * SifenInvoiceCancellationService} already found and documented — {@code submit()} calls its own
   * {@code @Transactional} steps through this proxy so they actually commit.
   */
  @Autowired @Lazy private SifenNumberVoidingService selfProxy;

  public SifenNumberVoidingService(
      SifenNumberVoidingEventRepository repository,
      InvoiceRepository invoiceRepository,
      FiscalStampRepository fiscalStampRepository,
      SifenNumberVoidingEventXmlService eventXmlService,
      SifenDocumentSigningService signingService,
      SifenEventClient eventClient,
      FemmeTimeProperties timeProperties) {
    this.repository = repository;
    this.invoiceRepository = invoiceRepository;
    this.fiscalStampRepository = fiscalStampRepository;
    this.eventXmlService = eventXmlService;
    this.signingService = signingService;
    this.eventClient = eventClient;
    this.timeProperties = timeProperties;
  }

  private SifenNumberVoidingService self() {
    return selfProxy != null ? selfProxy : this;
  }

  @Transactional
  public void recordPendingForRejectedInvoice(long tenantId, long invoiceId) {
    // One record per invoice. A CANCELLED one was called off by "correct and resend", which keeps
    // the number: if SIFEN rejects it again, that same record goes back to pending.
    Optional<SifenNumberVoidingEvent> existing = repository.findByInvoiceId(invoiceId);
    if (existing.isPresent()) {
      SifenNumberVoidingEvent event = existing.get();
      if (event.getStatus() == SifenNumberVoidingStatus.CANCELLED) {
        startPending(event, LocalDateTime.now(timeProperties.zoneId()));
        log.info(
            "SIFEN number voiding pending again tenantId={} invoiceId={} deadline={}",
            tenantId,
            invoiceId,
            event.getDeadlineDate());
      }
      return;
    }
    Optional<Invoice> maybeInvoice = invoiceRepository.findByIdAndTenant_Id(invoiceId, tenantId);
    if (maybeInvoice.isEmpty()) {
      return;
    }
    Invoice invoice = maybeInvoice.get();
    FiscalStamp stamp = invoice.getFiscalStamp();

    LocalDateTime now = LocalDateTime.now(timeProperties.zoneId());
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setTenantId(tenantId);
    event.setFiscalStamp(stamp);
    event.setInvoiceId(invoiceId);
    event.setDocumentType(SifenDocumentType.FACTURA);
    event.setRangeFrom(invoice.getInvoiceNumber());
    event.setRangeTo(invoice.getInvoiceNumber());
    startPending(event, now);
    repository.save(event);
    log.info(
        "SIFEN number voiding recorded as pending tenantId={} invoiceId={} deadline={}",
        tenantId,
        invoiceId,
        event.getDeadlineDate());
  }

  /**
   * Current inutilización state for one invoice's number, or empty if none was ever recorded (never
   * rejected, or the auto-trigger hasn't fired). Read-only; used by {@code
   * InvoiceService.toDetailDto} so the frontend can hide "Corregir y reenviar" once the number is
   * genuinely dead.
   */
  /** A rejection starts (or restarts) the record's pending state and its legal deadline. */
  private static void startPending(SifenNumberVoidingEvent event, LocalDateTime now) {
    // Whatever SIFEN or an admin said about voiding it belongs to the previous rejection.
    event.setSubmittedAt(null);
    event.setResultCode(null);
    event.setMessage(null);
    event.setProtocolNumber(null);
    event.setResolvedAt(null);
    event.setResolvedBy(null);
    event.setResolutionReasonCode(null);
    event.setResolutionDetail(null);
    event.setReason(AUTO_TRIGGER_REASON_PLACEHOLDER);
    event.setStatus(SifenNumberVoidingStatus.PENDING);
    event.setDeadlineDate(computeDeadline(now.toLocalDate()));
    event.setCreatedAt(now);
  }

  @Transactional(readOnly = true)
  public Optional<SifenNumberVoidingStatus> statusForInvoice(long invoiceId) {
    return repository
        .findByInvoiceId(invoiceId)
        .filter(e -> withoutObsolete(List.of(e)).size() == 1)
        .map(SifenNumberVoidingEvent::getStatus);
  }

  /**
   * Issue #175: a rejected invoice may be corrected and resent under the same CDC (its number is
   * reused, not abandoned) only while the auto-recorded inutilización is still merely {@code
   * PENDING} — once SIFEN has actually approved the voiding, the number is genuinely dead. A
   * missing record (never rejected, or the auto-trigger hasn't fired yet) is fine.
   */
  @Transactional(readOnly = true)
  public void requireVoidingStillPending(long invoiceId) {
    repository
        .findByInvoiceId(invoiceId)
        .ifPresent(
            event -> {
              if (event.getStatus() == SifenNumberVoidingStatus.APPROVED
                  || event.getStatus() == SifenNumberVoidingStatus.APPROVED_WITH_OBSERVATION) {
                throw new ResponseStatusException(
                    HttpStatus.CONFLICT, "SIFEN_NUMBER_ALREADY_VOIDED");
              }
            });
  }

  /**
   * "Correct and resend" uses the number again, so whatever was pending about voiding it is called
   * off: not yet sent, refused by SIFEN or resolved by hand. An approved voiding stays (that resend
   * is refused beforehand by {@link #requireVoidingStillPending}).
   */
  @Transactional
  public void cancelPendingForInvoice(long invoiceId) {
    repository
        .findByInvoiceId(invoiceId)
        .ifPresent(
            event -> {
              if (REUSABLE_NUMBER_STATUSES.contains(event.getStatus())) {
                event.setStatus(SifenNumberVoidingStatus.CANCELLED);
                log.info(
                    "SIFEN number voiding cancelled (corrected & resent) invoiceId={}", invoiceId);
              }
            });
  }

  /**
   * Issue #205 AC-1: an approved inutilización means those numbers are permanently unusable —
   * {@code InvoiceService.issueInvoice} calls this to skip the whole covering range (and any
   * further adjacent ones) instead of assigning a dead number. No-op (returns {@code
   * candidateNumber} unchanged) when nothing covers it.
   */
  @Transactional(readOnly = true)
  public int skipApprovedVoidedNumbers(long tenantId, long fiscalStampId, int candidateNumber) {
    int number = candidateNumber;
    Optional<SifenNumberVoidingEvent> covering;
    while ((covering = highestCoveringEvent(tenantId, fiscalStampId, APPROVED_STATUSES, number))
        .isPresent()) {
      number = covering.get().getRangeTo() + 1;
    }
    return number;
  }

  /**
   * Issue #205 AC-4: a {@code PENDING}/{@code REJECTED} event is "superseded" once a separate
   * (different id) {@code APPROVED}/{@code APPROVED_WITH_OBSERVATION} event's range already covers
   * it entirely — e.g. the auto-recorded voiding for a rejected invoice whose number range a
   * broader manual voiding was later approved for. Superseded events are effectively resolved:
   * nothing left to submit, no deadline to track.
   */
  /**
   * Leaves out the records that stopped applying because SIFEN ended up accepting their invoice
   * (rejected at first, approved on a later send): that number is used and must not be voided. The
   * rows stay in the database. A voiding SIFEN already approved is always kept.
   */
  private List<SifenNumberVoidingEvent> withoutObsolete(List<SifenNumberVoidingEvent> events) {
    List<Long> invoiceIds =
        events.stream()
            .map(SifenNumberVoidingEvent::getInvoiceId)
            .filter(Objects::nonNull)
            .toList();
    if (invoiceIds.isEmpty()) {
      return events;
    }
    Set<Long> accepted =
        Set.copyOf(invoiceRepository.findIdsBySifenStatusIn(invoiceIds, ACCEPTED_INVOICE_STATUSES));
    return events.stream()
        .filter(
            e ->
                APPROVED_STATUSES.contains(e.getStatus())
                    || e.getInvoiceId() == null
                    || !accepted.contains(e.getInvoiceId()))
        .toList();
  }

  private boolean isSuperseded(SifenNumberVoidingEvent event) {
    if (!ACTIONABLE_STATUSES.contains(event.getStatus())
        || event.getTenantId() == null
        || event.getFiscalStamp() == null
        || event.getFiscalStamp().getId() == null) {
      return false;
    }
    return highestCoveringEvent(
            event.getTenantId(),
            event.getFiscalStamp().getId(),
            APPROVED_STATUSES,
            event.getRangeFrom(),
            event.getRangeTo())
        .filter(e -> !e.getId().equals(event.getId()))
        .isPresent();
  }

  private Optional<SifenNumberVoidingEvent> highestCoveringEvent(
      long tenantId, long fiscalStampId, List<SifenNumberVoidingStatus> statuses, int number) {
    return highestCoveringEvent(tenantId, fiscalStampId, statuses, number, number);
  }

  private Optional<SifenNumberVoidingEvent> highestCoveringEvent(
      long tenantId,
      long fiscalStampId,
      List<SifenNumberVoidingStatus> statuses,
      int rangeFrom,
      int rangeTo) {
    return repository
        .findByTenantIdAndFiscalStamp_IdAndDocumentTypeAndStatusInAndRangeFromLessThanEqualAndRangeToGreaterThanEqual(
            tenantId, fiscalStampId, SifenDocumentType.FACTURA, statuses, rangeFrom, rangeTo)
        .stream()
        .max(Comparator.comparingInt(SifenNumberVoidingEvent::getRangeTo));
  }

  /** Manual Técnico V150 sección 11.6.2: first 15 natural days of the month following the event. */
  static LocalDate computeDeadline(LocalDate eventDate) {
    return eventDate.plusMonths(1).withDayOfMonth(1).plusDays(14);
  }

  /** HU-84: what the "Numeración inutilizada" tabs show. */
  public enum ListFilter {
    /** PENDING / REJECTED that no approved range already covers: what the salon still has to do. */
    ACTION,
    /** APPROVED / APPROVED_WITH_OBSERVATION. */
    APPROVED,
    /** RESOLVED_MANUALLY, CANCELLED, and the ones superseded by an approved range. */
    RESOLVED,
    ALL;

    /** Unknown or missing values mean {@link #ALL}, like the endpoint did before the tabs. */
    public static ListFilter parse(String raw) {
      if (raw == null || raw.isBlank()) {
        return ALL;
      }
      try {
        return valueOf(raw.trim().toUpperCase(Locale.ROOT));
      } catch (IllegalArgumentException ex) {
        return ALL;
      }
    }
  }

  private static ListFilter categoryOf(SifenNumberVoidingEventResponse row) {
    SifenNumberVoidingStatus status = SifenNumberVoidingStatus.valueOf(row.status());
    if (APPROVED_STATUSES.contains(status)) {
      return ListFilter.APPROVED;
    }
    if (ACTIONABLE_STATUSES.contains(status) && !row.supersededByApproved()) {
      return ListFilter.ACTION;
    }
    return ListFilter.RESOLVED;
  }

  /**
   * Free text over the number (inside the range too), the reason, SIFEN's message and who resolved
   * it.
   */
  private static boolean matchesText(SifenNumberVoidingEventResponse row, String q) {
    String needle = q.trim().toLowerCase(Locale.ROOT);
    if (needle.isEmpty()) {
      return true;
    }
    if (needle.chars().allMatch(Character::isDigit) && needle.length() <= 9) {
      long n = Long.parseLong(needle);
      if (n >= row.rangeFrom() && n <= row.rangeTo()) {
        return true;
      }
    }
    return Stream.of(
            String.valueOf(row.rangeFrom()),
            String.valueOf(row.rangeTo()),
            row.documentType(),
            row.reason(),
            row.message(),
            row.resolutionDetail(),
            row.resolvedBy())
        .filter(Objects::nonNull)
        .anyMatch(v -> v.toLowerCase(Locale.ROOT).contains(needle));
  }

  /**
   * Issue #194 + HU-84: the "Numeración inutilizada" tab pages this list server-side. {@code
   * filter} picks the tab and {@code q} narrows it by text; the response always carries the
   * tenant-wide counts, so the tabs and the "X para resolver" line stay right on any page and
   * search.
   */
  @Transactional(readOnly = true)
  public PagedSifenNumberVoidingResponse listForTenant(
      long tenantId, int page, int size, ListFilter filter, String q) {
    // Deadline first (soonest on top), then newest first within the same deadline so a just-created
    // row lands on page 1.
    List<SifenNumberVoidingEventResponse> all =
        withoutObsolete(
                repository.findByTenantId(
                    tenantId, Sort.by(Sort.Order.asc("deadlineDate"), Sort.Order.desc("id"))))
            .stream()
            .map(this::toResponse)
            .toList();

    int action = 0;
    int approved = 0;
    int resolved = 0;
    int overdue = 0;
    LocalDate today = LocalDate.now(timeProperties.zoneId());
    LocalDate soonestAhead = null;
    for (SifenNumberVoidingEventResponse row : all) {
      switch (categoryOf(row)) {
        case ACTION -> {
          action++;
          if (row.deadlineDate().isBefore(today)) {
            overdue++;
          } else if (soonestAhead == null || row.deadlineDate().isBefore(soonestAhead)) {
            soonestAhead = row.deadlineDate();
          }
        }
        case APPROVED -> approved++;
        default -> resolved++;
      }
    }

    String text = q == null ? "" : q;
    List<SifenNumberVoidingEventResponse> matching =
        all.stream()
            .filter(r -> filter == ListFilter.ALL || categoryOf(r) == filter)
            .filter(r -> matchesText(r, text))
            .toList();

    int pageSize = Math.max(1, Math.min(size, 200));
    int totalPages = (int) Math.ceil(matching.size() / (double) pageSize);
    int pageIndex = Math.max(0, page);
    int from = Math.min(pageIndex * pageSize, matching.size());
    int to = Math.min(from + pageSize, matching.size());
    Optional<PendingVoidingSummary> summary = pendingSummary(tenantId);
    return new PagedSifenNumberVoidingResponse(
        matching.subList(from, to),
        pageIndex,
        pageSize,
        matching.size(),
        totalPages,
        summary.map(PendingVoidingSummary::count).orElse(0),
        summary.map(PendingVoidingSummary::soonestDeadline).orElse(null),
        new PagedSifenNumberVoidingResponse.Counts(action, approved, resolved, all.size()),
        overdue,
        soonestAhead);
  }

  /** Without tabs or search: every row, like before HU-84. */
  @Transactional(readOnly = true)
  public PagedSifenNumberVoidingResponse listForTenant(long tenantId, int page, int size) {
    return listForTenant(tenantId, page, size, ListFilter.ALL, null);
  }

  /**
   * Count + soonest deadline of the tenant's still-{@code PENDING} inutilizaciones (for the
   * dashboard alert).
   */
  public record PendingVoidingSummary(int count, LocalDate soonestDeadline) {}

  @Transactional(readOnly = true)
  public Optional<PendingVoidingSummary> pendingSummary(long tenantId) {
    List<SifenNumberVoidingEvent> pending =
        withoutObsolete(
                repository.findByTenantIdAndStatus(tenantId, SifenNumberVoidingStatus.PENDING))
            .stream()
            .filter(e -> !isSuperseded(e))
            .toList();
    if (pending.isEmpty()) {
      return Optional.empty();
    }
    LocalDate soonest =
        pending.stream()
            .map(SifenNumberVoidingEvent::getDeadlineDate)
            .min(LocalDate::compareTo)
            .orElseThrow();
    return Optional.of(new PendingVoidingSummary(pending.size(), soonest));
  }

  /**
   * RT-25 "manual" path: an ADMIN declares a range of <b>unused</b> document numbers voided
   * (numbers skipped by a system error, a batch never issued, …). Creates a {@code PENDING} event —
   * the admin then submits it to SIFEN with the same per-row "Submit to SIFEN" action the
   * auto-recorded ones use. Guards (all {@link ResponseStatusException}):
   *
   * <ul>
   *   <li>{@code NO_ACTIVE_FISCAL_STAMP} — no active timbrado to anchor the range on.
   *   <li>{@code INVALID_NUMBER_RANGE} — {@code from < 1} or {@code from > to}.
   *   <li>{@code EMISSION_OUT_OF_RANGE} — the range escapes the active stamp's own range.
   *   <li>{@code SIFEN_VOIDING_RANGE_HAS_ISSUED_INVOICES} — a number in the range was actually
   *       issued.
   *   <li>{@code SIFEN_VOIDING_RANGE_OVERLAPS} — overlaps another non-CANCELLED voiding for this
   *       stamp.
   * </ul>
   */
  @Transactional
  public SifenNumberVoidingEventResponse createManual(
      long tenantId, int rangeFrom, int rangeTo, String reason) {
    FiscalStamp stamp =
        fiscalStampRepository
            .findByTenant_IdAndActiveTrue(tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.CONFLICT, "NO_ACTIVE_FISCAL_STAMP"));

    if (rangeFrom < 1 || rangeFrom > rangeTo) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_NUMBER_RANGE");
    }
    if (rangeFrom < stamp.getRangeFrom()
        || (stamp.getRangeTo() != null && rangeTo > stamp.getRangeTo())) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "EMISSION_OUT_OF_RANGE");
    }
    if (invoiceRepository.existsByTenant_IdAndFiscalStamp_IdAndInvoiceNumberBetween(
        tenantId, stamp.getId(), rangeFrom, rangeTo)) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "SIFEN_VOIDING_RANGE_HAS_ISSUED_INVOICES");
    }
    boolean overlaps =
        repository.findByTenantIdAndFiscalStamp_Id(tenantId, stamp.getId()).stream()
            .filter(e -> e.getStatus() != SifenNumberVoidingStatus.CANCELLED)
            .anyMatch(e -> rangeFrom <= e.getRangeTo() && rangeTo >= e.getRangeFrom());
    if (overlaps) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "SIFEN_VOIDING_RANGE_OVERLAPS");
    }

    LocalDateTime now = LocalDateTime.now(timeProperties.zoneId());
    SifenNumberVoidingEvent event = new SifenNumberVoidingEvent();
    event.setTenantId(tenantId);
    event.setFiscalStamp(stamp);
    event.setInvoiceId(null);
    event.setDocumentType(SifenDocumentType.FACTURA);
    event.setRangeFrom(rangeFrom);
    event.setRangeTo(rangeTo);
    event.setReason(reason.trim());
    event.setStatus(SifenNumberVoidingStatus.PENDING);
    event.setDeadlineDate(computeDeadline(now.toLocalDate()));
    event.setCreatedAt(now);
    repository.save(event);
    log.info(
        "SIFEN number voiding created manually tenantId={} range={}-{} deadline={}",
        tenantId,
        rangeFrom,
        rangeTo,
        event.getDeadlineDate());
    return toResponse(event);
  }

  /**
   * Issue: invoice-scoped entry point for {@code POST /api/invoices/{id}/sifen/nullify-number} —
   * the "Anular comprobante" action on a SIFEN-rejected invoice. Ensures the (auto-recorded)
   * pending inutilización exists, then submits it to SIFEN exactly like {@link #submit}. On a SIFEN
   * approval {@link #recordSubmissionResult} also voids the invoice ({@link
   * #voidInvoiceForApprovedNumberVoiding}). Never emits a cancellation event — a rejected DE was
   * never approved.
   */
  public SifenNumberVoidingEventResponse submitForInvoice(
      long tenantId, long invoiceId, String reason) {
    Invoice invoice =
        invoiceRepository
            .findByIdAndTenant_Id(invoiceId, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "INVOICE_NOT_FOUND"));
    if (invoice.getSifenSubmissionStatus() != SifenSubmissionStatus.REJECTED) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "INVOICE_NOT_REJECTED");
    }
    self().recordPendingForRejectedInvoice(tenantId, invoiceId);
    SifenNumberVoidingEvent event =
        repository
            .findByInvoiceId(invoiceId)
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "SIFEN_NUMBER_VOIDING_NOT_FOUND"));
    return submit(tenantId, event.getId(), reason);
  }

  public SifenNumberVoidingEventResponse submit(long tenantId, long id, String reason) {
    SubmitPreparation prep = self().prepareForSubmission(tenantId, id);

    Document unsigned =
        eventXmlService.buildNumberVoidingEvent(
            prep.stampNumber(),
            prep.establishment(),
            prep.expeditionPoint(),
            prep.documentType(),
            prep.rangeFrom(),
            prep.rangeTo(),
            reason,
            prep.eventId(),
            prep.signedAt());
    Document signed = signingService.signEvent(tenantId, unsigned);
    String xml = SifenDocumentXmlService.serialize(signed);

    Optional<SifenSubmissionResult> response = eventClient.send(tenantId, xml, "number-voiding");
    if (response.isEmpty()) {
      log.error("SIFEN number voiding got no response tenantId={} id={}", tenantId, id);
      throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, "SIFEN_NUMBER_VOIDING_NO_RESPONSE");
    }

    SifenNumberVoidingEventResponse result =
        self().recordSubmissionResult(tenantId, id, reason, response.get());
    log.info(
        "SIFEN number voiding resolved tenantId={} id={} status={}", tenantId, id, result.status());
    return result;
  }

  @Transactional
  SubmitPreparation prepareForSubmission(long tenantId, long id) {
    SifenNumberVoidingEvent event = requireEvent(tenantId, id);
    requireSubmittable(event);
    if (withoutObsolete(List.of(event)).isEmpty()) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "SIFEN_INVOICE_ALREADY_APPROVED");
    }
    FiscalStamp stamp = event.getFiscalStamp();
    // Same epoch-seconds rationale as SifenInvoiceCancellationService.prepareForCancellation:
    // rEve's own Id attribute (tdIdEve) allows only 1-10 digits, which millis would overflow.
    long eventId = Instant.now().getEpochSecond();
    LocalDateTime signedAt = LocalDateTime.now(timeProperties.zoneId());
    return new SubmitPreparation(
        stamp.getStampNumber(),
        stamp.getEstablishment(),
        stamp.getExpeditionPoint(),
        event.getDocumentType(),
        event.getRangeFrom(),
        event.getRangeTo(),
        eventId,
        signedAt);
  }

  @Transactional
  SifenNumberVoidingEventResponse recordSubmissionResult(
      long tenantId, long id, String reason, SifenSubmissionResult result) {
    SifenNumberVoidingEvent event = requireEvent(tenantId, id);
    event.setReason(reason.trim());
    event.setSubmittedAt(LocalDateTime.now(timeProperties.zoneId()));
    event.setResultCode(result.resultCode());
    event.setMessage(result.message());
    event.setProtocolNumber(result.protocolNumber());
    SifenNumberVoidingStatus mapped = mapStatus(result.status());
    event.setStatus(mapped);
    if ((mapped == SifenNumberVoidingStatus.APPROVED
            || mapped == SifenNumberVoidingStatus.APPROVED_WITH_OBSERVATION)
        && event.getInvoiceId() != null) {
      voidInvoiceForApprovedNumberVoiding(tenantId, event.getInvoiceId(), result.protocolNumber());
    }
    return toResponse(event);
  }

  /**
   * Once SIFEN approves the inutilización, the rejected DE's number is genuinely dead — the
   * comprobante is voided internally too (reusing {@link com.cursorpoc.backend.domain.enums
   * .InvoiceStatus#VOIDED}, with a system reason), so it stops showing "Corregir y reenviar" and
   * drops out of the "issued" set. No SIFEN cancellation event is involved: a rejected DE was never
   * approved, there is nothing to cancel.
   */
  private void voidInvoiceForApprovedNumberVoiding(
      long tenantId, long invoiceId, String protocolNumber) {
    invoiceRepository
        .findByIdAndTenant_Id(invoiceId, tenantId)
        .filter(inv -> inv.getStatus() == InvoiceStatus.ISSUED)
        .ifPresent(
            inv -> {
              inv.setStatus(InvoiceStatus.VOIDED);
              inv.setVoidReason(
                  protocolNumber == null || protocolNumber.isBlank()
                      ? "Numeración inutilizada ante SIFEN"
                      : "Numeración inutilizada ante SIFEN (protocolo " + protocolNumber + ")");
              // Stock (HU-64): products come back to stock.
              events.publishEvent(InvoiceStockEvent.voided(inv, inv.getVoidReason()));
              log.info(
                  "Invoice voided after SIFEN-approved number inutilización tenantId={} invoiceId={}",
                  tenantId,
                  invoiceId);
            });
  }

  private static SifenNumberVoidingStatus mapStatus(SifenSubmissionStatus status) {
    return switch (status) {
      case APPROVED -> SifenNumberVoidingStatus.APPROVED;
      case APPROVED_WITH_OBSERVATION -> SifenNumberVoidingStatus.APPROVED_WITH_OBSERVATION;
      default -> SifenNumberVoidingStatus.REJECTED;
    };
  }

  private static void requireSubmittable(SifenNumberVoidingEvent event) {
    if (event.getStatus() == SifenNumberVoidingStatus.RESOLVED_MANUALLY) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "SIFEN_NUMBER_VOIDING_ALREADY_RESOLVED");
    }
    if (event.getStatus() == SifenNumberVoidingStatus.APPROVED
        || event.getStatus() == SifenNumberVoidingStatus.APPROVED_WITH_OBSERVATION) {
      throw new ResponseStatusException(
          HttpStatus.CONFLICT, "SIFEN_NUMBER_VOIDING_ALREADY_APPROVED");
    }
  }

  /**
   * HU-80: an administrator declares a {@code REJECTED} voiding resolved outside the app — reported
   * through SIFEN's own portal, or not applicable (test data). Only the record changes: nothing is
   * sent to SIFEN and the invoice is untouched. Keeps who/when/why; {@link #reopen} undoes it.
   *
   * <p>Guards ({@link ResponseStatusException}): {@code INVALID_RESOLUTION_REASON} and {@code
   * RESOLUTION_DETAIL_INVALID} (400); {@code SIFEN_NUMBER_VOIDING_NOT_RESOLVABLE} (409) unless the
   * event is {@code REJECTED} and not superseded by an approved one.
   */
  @Transactional
  public SifenNumberVoidingEventResponse resolveManually(
      long tenantId, long id, String reasonCode, String detail, String resolvedBy) {
    SifenNumberVoidingEvent event = requireEvent(tenantId, id);
    if (reasonCode == null || !RESOLUTION_REASON_CODES.contains(reasonCode)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_RESOLUTION_REASON");
    }
    String trimmed = detail == null ? "" : detail.trim();
    if (trimmed.length() < RESOLUTION_DETAIL_MIN_LENGTH
        || trimmed.length() > RESOLUTION_DETAIL_MAX_LENGTH) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "RESOLUTION_DETAIL_INVALID");
    }
    if (event.getStatus() != SifenNumberVoidingStatus.REJECTED || isSuperseded(event)) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "SIFEN_NUMBER_VOIDING_NOT_RESOLVABLE");
    }
    event.setStatus(SifenNumberVoidingStatus.RESOLVED_MANUALLY);
    event.setResolvedAt(LocalDateTime.now(timeProperties.zoneId()));
    event.setResolvedBy(resolvedBy);
    event.setResolutionReasonCode(reasonCode);
    event.setResolutionDetail(trimmed);
    log.info(
        "SIFEN number voiding resolved manually tenantId={} id={} reasonCode={}",
        tenantId,
        id,
        reasonCode);
    return toResponse(event);
  }

  /** HU-80: undoes {@link #resolveManually} — the event goes back to {@code REJECTED}. */
  @Transactional
  public SifenNumberVoidingEventResponse reopen(long tenantId, long id) {
    SifenNumberVoidingEvent event = requireEvent(tenantId, id);
    if (event.getStatus() != SifenNumberVoidingStatus.RESOLVED_MANUALLY) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "SIFEN_NUMBER_VOIDING_NOT_RESOLVED");
    }
    event.setStatus(SifenNumberVoidingStatus.REJECTED);
    event.setResolvedAt(null);
    event.setResolvedBy(null);
    event.setResolutionReasonCode(null);
    event.setResolutionDetail(null);
    log.info("SIFEN number voiding reopened tenantId={} id={}", tenantId, id);
    return toResponse(event);
  }

  /**
   * HU-80: names a SIFEN rejection the UI knows how to explain. {@code STAMP_NOT_OWNED}: SIFEN says
   * the timbrado does not belong to the contribuyente (message mentions "timbrado" and
   * "contribuyente"), which resending cannot fix. Matching is on the message text, accent- and
   * case-insensitive; null when the cause is not recognised.
   */
  static String classifyRejection(String message) {
    if (message == null) {
      return null;
    }
    String normalized =
        Normalizer.normalize(message, Normalizer.Form.NFD)
            .replaceAll("\\p{M}", "")
            .toLowerCase(Locale.ROOT);
    if (normalized.contains("timbrado") && normalized.contains("contribuyente")) {
      return "STAMP_NOT_OWNED";
    }
    return null;
  }

  private SifenNumberVoidingEvent requireEvent(long tenantId, long id) {
    return repository
        .findByIdAndTenantId(id, tenantId)
        .orElseThrow(
            () ->
                new ResponseStatusException(
                    HttpStatus.NOT_FOUND, "SIFEN_NUMBER_VOIDING_NOT_FOUND"));
  }

  private SifenNumberVoidingEventResponse toResponse(SifenNumberVoidingEvent event) {
    return new SifenNumberVoidingEventResponse(
        event.getId(),
        event.getDocumentType().name(),
        event.getRangeFrom(),
        event.getRangeTo(),
        event.getReason(),
        event.getStatus().name(),
        event.getDeadlineDate(),
        event.getCreatedAt().atZone(timeProperties.zoneId()).toInstant(),
        event.getSubmittedAt() == null
            ? null
            : event.getSubmittedAt().atZone(timeProperties.zoneId()).toInstant(),
        event.getResultCode(),
        event.getMessage(),
        event.getProtocolNumber(),
        event.getInvoiceId(),
        isSuperseded(event),
        event.getStatus() == SifenNumberVoidingStatus.REJECTED
            ? classifyRejection(event.getMessage())
            : null,
        event.getResolutionReasonCode(),
        event.getResolutionDetail(),
        event.getResolvedAt() == null
            ? null
            : event.getResolvedAt().atZone(timeProperties.zoneId()).toInstant(),
        event.getResolvedBy());
  }

  private record SubmitPreparation(
      String stampNumber,
      int establishment,
      int expeditionPoint,
      SifenDocumentType documentType,
      int rangeFrom,
      int rangeTo,
      long eventId,
      LocalDateTime signedAt) {}
}
