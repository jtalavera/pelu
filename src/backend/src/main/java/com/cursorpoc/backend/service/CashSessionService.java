package com.cursorpoc.backend.service;

import com.cursorpoc.backend.domain.AppUser;
import com.cursorpoc.backend.domain.CashMovement;
import com.cursorpoc.backend.domain.CashSession;
import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.InvoiceLateTip;
import com.cursorpoc.backend.domain.InvoicePaymentAllocation;
import com.cursorpoc.backend.domain.Tenant;
import com.cursorpoc.backend.domain.enums.CashMovementType;
import com.cursorpoc.backend.domain.enums.InvoiceStatus;
import com.cursorpoc.backend.repository.AppUserRepository;
import com.cursorpoc.backend.repository.CashMovementRepository;
import com.cursorpoc.backend.repository.CashSessionRepository;
import com.cursorpoc.backend.repository.InvoiceLateTipRepository;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.repository.ManualTipRepository;
import com.cursorpoc.backend.repository.TenantRepository;
import com.cursorpoc.backend.web.dto.CashMovementCreateRequest;
import com.cursorpoc.backend.web.dto.CashMovementResponse;
import com.cursorpoc.backend.web.dto.CashSessionCloseRequest;
import com.cursorpoc.backend.web.dto.CashSessionDetailResponse;
import com.cursorpoc.backend.web.dto.CashSessionInvoicesResponse;
import com.cursorpoc.backend.web.dto.CashSessionListItemResponse;
import com.cursorpoc.backend.web.dto.CashSessionOpenRequest;
import com.cursorpoc.backend.web.dto.CashSessionResponse;
import com.cursorpoc.backend.web.dto.PagedCashSessionsResponse;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

@Service
public class CashSessionService {

  private final CashSessionRepository cashSessionRepository;
  private final TenantRepository tenantRepository;
  private final AppUserRepository appUserRepository;
  private final InvoiceRepository invoiceRepository;
  private final CashMovementRepository cashMovementRepository;
  private final InvoiceLateTipRepository invoiceLateTipRepository;
  private final ManualTipRepository manualTipRepository;

  public CashSessionService(
      CashSessionRepository cashSessionRepository,
      TenantRepository tenantRepository,
      AppUserRepository appUserRepository,
      InvoiceRepository invoiceRepository,
      CashMovementRepository cashMovementRepository,
      InvoiceLateTipRepository invoiceLateTipRepository,
      ManualTipRepository manualTipRepository) {
    this.cashSessionRepository = cashSessionRepository;
    this.tenantRepository = tenantRepository;
    this.appUserRepository = appUserRepository;
    this.invoiceRepository = invoiceRepository;
    this.cashMovementRepository = cashMovementRepository;
    this.invoiceLateTipRepository = invoiceLateTipRepository;
    this.manualTipRepository = manualTipRepository;
  }

  @Transactional(readOnly = true)
  public Optional<CashSessionResponse> getCurrentSession(long tenantId) {
    return cashSessionRepository
        .findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(tenantId)
        .map(CashSessionService::toDto);
  }

  @Transactional
  public CashSessionResponse openSession(
      long tenantId, long userId, CashSessionOpenRequest request) {
    cashSessionRepository
        .findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(tenantId)
        .ifPresent(
            existing -> {
              throw new ResponseStatusException(HttpStatus.CONFLICT, "CASH_SESSION_ALREADY_OPEN");
            });

    Tenant tenant =
        tenantRepository
            .findById(tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "TENANT_NOT_FOUND"));

    AppUser openedBy =
        appUserRepository
            .findById(userId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

    CashSession session = new CashSession();
    session.setTenant(tenant);
    session.setOpenedByUser(openedBy);
    session.setOpenedAt(Instant.now());
    session.setOpeningCashAmount(request.openingCashAmount());

    cashSessionRepository.save(session);
    return toDto(session);
  }

  @Transactional
  public CashSessionDetailResponse closeSession(
      long tenantId, long userId, CashSessionCloseRequest request) {
    CashSession session =
        cashSessionRepository
            .findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.CONFLICT, "CASH_SESSION_NOT_OPEN"));

    AppUser closedBy =
        appUserRepository
            .findById(userId)
            .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND"));

    session.setClosedAt(Instant.now());
    session.setClosedByUser(closedBy);
    session.setCountedCashAmount(request.countedCashAmount());

    return computeDetail(session);
  }

  @Transactional
  public CashMovementResponse createMovement(
      long tenantId, long userId, CashMovementCreateRequest request) {
    if (request.type() == CashMovementType.TIP_WITHDRAWAL_OUT) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CASH_MOVEMENT_TYPE_INVALID");
    }
    if (request.amount() == null || request.amount().signum() <= 0) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CASH_MOVEMENT_AMOUNT_INVALID");
    }
    if (request.reason() == null || request.reason().isBlank()) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CASH_MOVEMENT_REASON_REQUIRED");
    }

    CashSession session =
        cashSessionRepository
            .findFirstByTenant_IdAndClosedAtIsNullOrderByOpenedAtDesc(tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.CONFLICT, "CASH_SESSION_NOT_OPEN"));

    AppUser createdBy = appUserRepository.findById(userId).orElse(null);

    CashMovement movement = new CashMovement();
    movement.setTenant(session.getTenant());
    movement.setCashSession(session);
    movement.setType(request.type());
    movement.setAmount(request.amount());
    movement.setReason(request.reason());
    movement.setCreatedByUser(createdBy);
    movement.setCreatedAt(Instant.now());
    cashMovementRepository.save(movement);

    return toMovementDto(movement);
  }

  @Transactional(readOnly = true)
  public List<CashMovementResponse> listMovements(long tenantId, long sessionId) {
    cashSessionRepository
        .findByIdAndTenant_Id(sessionId, tenantId)
        .orElseThrow(
            () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CASH_SESSION_NOT_FOUND"));

    return cashMovementRepository
        .findByCashSession_IdAndTenant_IdOrderByCreatedAtAsc(sessionId, tenantId)
        .stream()
        .map(CashSessionService::toMovementDto)
        .toList();
  }

  @Transactional(readOnly = true)
  public PagedCashSessionsResponse listSessions(
      long tenantId,
      Instant fromDate,
      Instant toDate,
      String status,
      String q,
      int page,
      int size) {
    fromDate =
        SearchRangeLimits.resolveFrom(fromDate, ZoneId.systemDefault(), SearchRangeLimits.TOO_OLD);
    Pageable pageable = PageRequest.of(Math.max(0, page), Math.max(1, Math.min(size, 200)));
    String statusTrimmed = status != null && !status.isBlank() ? status.trim() : null;
    String qTrimmed = q != null && !q.isBlank() ? q.trim() : null;
    Page<CashSession> result =
        cashSessionRepository.findByTenantWithFiltersPaged(
            tenantId, fromDate, toDate, statusTrimmed, qTrimmed, pageable);

    List<CashSessionListItemResponse> content =
        result.getContent().stream().map(this::toListItem).toList();

    return new PagedCashSessionsResponse(
        content,
        result.getNumber(),
        result.getSize(),
        result.getTotalElements(),
        result.getTotalPages());
  }

  @Transactional(readOnly = true)
  public CashSessionDetailResponse getSessionDetail(long tenantId, long sessionId) {
    CashSession session =
        cashSessionRepository
            .findByIdAndTenant_Id(sessionId, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CASH_SESSION_NOT_FOUND"));
    return computeDetail(session);
  }

  /**
   * HU-115: the invoices of one register with their tips and payment methods. Voided invoices and
   * voided late tips are left out, like in the register's own figures, so the totals here match
   * {@link CashSessionDetailResponse#totalInvoiced()} and the per-method breakdown.
   */
  @Transactional(readOnly = true)
  public CashSessionInvoicesResponse listSessionInvoices(long tenantId, long sessionId) {
    CashSession session =
        cashSessionRepository
            .findByIdAndTenant_Id(sessionId, tenantId)
            .orElseThrow(
                () -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CASH_SESSION_NOT_FOUND"));

    Map<Long, List<InvoiceLateTip>> lateTipsByInvoice = new LinkedHashMap<>();
    for (InvoiceLateTip tip : invoiceLateTipRepository.findByCashSession(sessionId, tenantId)) {
      if (tip.isVoided() || tip.getInvoice().getStatus() != InvoiceStatus.ISSUED) {
        continue;
      }
      lateTipsByInvoice.computeIfAbsent(tip.getInvoice().getId(), k -> new ArrayList<>()).add(tip);
    }

    List<CashSessionInvoicesResponse.Row> rows = new ArrayList<>();
    BigDecimal totalInvoiced = BigDecimal.ZERO;
    BigDecimal totalIssuanceTips = BigDecimal.ZERO;
    BigDecimal totalLateTips = BigDecimal.ZERO;
    int invoiceCount = 0;

    List<Invoice> invoices =
        invoiceRepository.findByCashSession_IdAndTenant_Id(session.getId(), tenantId).stream()
            .filter(i -> i.getStatus() == InvoiceStatus.ISSUED)
            .toList();
    for (Invoice invoice : invoices) {
      List<InvoiceLateTip> lateTips = lateTipsByInvoice.remove(invoice.getId());
      Map<String, BigDecimal> byMethod = new LinkedHashMap<>();
      BigDecimal paid = BigDecimal.ZERO;
      for (InvoicePaymentAllocation p : invoice.getPaymentAllocations()) {
        byMethod.merge(p.getMethod().name(), p.getAmount(), BigDecimal::add);
        paid = paid.add(p.getAmount());
      }
      // Payments cover total + the tip given with the invoice (PAYMENT_SUM_MISMATCH otherwise).
      BigDecimal issuanceTip = paid.subtract(invoice.getTotal()).max(BigDecimal.ZERO);
      BigDecimal lateTip = addLateTips(byMethod, lateTips);
      rows.add(
          toInvoiceRow(invoice, invoice.getTotal(), issuanceTip, lateTip, byMethod, paid, false));
      totalInvoiced = totalInvoiced.add(invoice.getTotal());
      totalIssuanceTips = totalIssuanceTips.add(issuanceTip);
      totalLateTips = totalLateTips.add(lateTip);
      invoiceCount++;
    }

    // Late tips of invoices issued in another register: only the tip entered this one.
    for (List<InvoiceLateTip> tips : lateTipsByInvoice.values()) {
      Map<String, BigDecimal> byMethod = new LinkedHashMap<>();
      BigDecimal lateTip = addLateTips(byMethod, tips);
      rows.add(
          toInvoiceRow(
              tips.get(0).getInvoice(),
              BigDecimal.ZERO,
              BigDecimal.ZERO,
              lateTip,
              byMethod,
              BigDecimal.ZERO,
              true));
      totalLateTips = totalLateTips.add(lateTip);
    }

    rows.sort(
        Comparator.comparing(
                CashSessionInvoicesResponse.Row::issuedAt,
                Comparator.nullsLast(Comparator.naturalOrder()))
            .reversed());
    return new CashSessionInvoicesResponse(
        rows,
        invoiceCount,
        totalInvoiced,
        totalIssuanceTips,
        totalLateTips,
        totalInvoiced.add(totalIssuanceTips).add(totalLateTips));
  }

  private static BigDecimal addLateTips(
      Map<String, BigDecimal> byMethod, List<InvoiceLateTip> tips) {
    BigDecimal sum = BigDecimal.ZERO;
    if (tips == null) {
      return sum;
    }
    for (InvoiceLateTip tip : tips) {
      byMethod.merge(tip.getPaymentMethod().name(), tip.getAmount(), BigDecimal::add);
      sum = sum.add(tip.getAmount());
    }
    return sum;
  }

  private static CashSessionInvoicesResponse.Row toInvoiceRow(
      Invoice invoice,
      BigDecimal total,
      BigDecimal issuanceTip,
      BigDecimal lateTip,
      Map<String, BigDecimal> byMethod,
      BigDecimal paid,
      boolean tipOnly) {
    List<CashSessionDetailResponse.PaymentMethodSummary> payments =
        byMethod.entrySet().stream()
            .map(e -> new CashSessionDetailResponse.PaymentMethodSummary(e.getKey(), e.getValue()))
            .toList();
    return new CashSessionInvoicesResponse.Row(
        invoice.getId(),
        String.format("%07d", invoice.getInvoiceNumber()),
        invoice.getIssuedAt(),
        invoice.getClient() != null
            ? invoice.getClient().getFullName()
            : invoice.getClientDisplayName(),
        total,
        issuanceTip,
        lateTip,
        paid.add(lateTip),
        payments,
        tipOnly);
  }

  private CashSessionListItemResponse toListItem(CashSession session) {
    ExpectedCash expected = computeExpectedCash(session);
    BigDecimal countedCash = session.getCountedCashAmount();
    AppUser closedByUser = session.getClosedByUser();

    return new CashSessionListItemResponse(
        session.getId(),
        session.getOpenedAt(),
        session.getClosedAt(),
        session.getOpenedByUser().getEmail(),
        closedByUser != null ? closedByUser.getEmail() : null,
        session.getOpeningCashAmount(),
        countedCash,
        expected.expectedCash(),
        countedCash != null ? countedCash.subtract(expected.expectedCash()) : null,
        session.getClosedAt() == null);
  }

  /**
   * Recomputes a session's full detail from Invoice/InvoicePaymentAllocation/CashMovement — never
   * persisted.
   */
  private CashSessionDetailResponse computeDetail(CashSession session) {
    long sessionId = session.getId();

    BigDecimal totalInvoiced =
        invoiceRepository.sumTotalByCashSessionAndStatus(sessionId, InvoiceStatus.ISSUED);
    long invoiceCount =
        invoiceRepository.countByCashSessionAndStatus(sessionId, InvoiceStatus.ISSUED);

    ExpectedCash expected = computeExpectedCash(session);

    BigDecimal countedCash = session.getCountedCashAmount();
    BigDecimal cashDifference =
        countedCash != null ? countedCash.subtract(expected.expectedCash()) : null;

    List<CashMovementResponse> movements =
        cashMovementRepository
            .findByCashSession_IdAndTenant_IdOrderByCreatedAtAsc(
                sessionId, session.getTenant().getId())
            .stream()
            .map(CashSessionService::toMovementDto)
            .toList();

    AppUser closedByUser = session.getClosedByUser();

    return new CashSessionDetailResponse(
        session.getId(),
        session.getTenant().getId(),
        session.getOpenedAt(),
        session.getOpenedByUser().getEmail(),
        session.getClosedAt(),
        closedByUser != null ? closedByUser.getEmail() : null,
        session.getOpeningCashAmount(),
        countedCash,
        expected.expectedCash(),
        cashDifference,
        totalInvoiced,
        (int) invoiceCount,
        expected.paymentSummary(),
        movements,
        session.getClosedAt() == null,
        invoiceLateTipRepository.findByCashSession(sessionId, session.getTenant().getId()).stream()
            .map(CashSessionService::toLateTipDto)
            .toList());
  }

  private static CashSessionDetailResponse.LateTipSummary toLateTipDto(InvoiceLateTip t) {
    AppUser createdBy = t.getCreatedBy();
    AppUser voidedBy = t.getVoidedBy();
    return new CashSessionDetailResponse.LateTipSummary(
        t.getId(),
        t.getProfessional().getDisplayName(),
        String.format("%07d", t.getInvoice().getInvoiceNumber()),
        t.getAmount(),
        t.getPaymentMethod().name(),
        t.getCardBrand() != null ? t.getCardBrand().name() : null,
        t.getCreatedAt(),
        createdBy != null ? createdBy.getEmail() : null,
        t.isVoided(),
        t.getVoidReason(),
        voidedBy != null ? voidedBy.getEmail() : null);
  }

  /**
   * Cash that should be in the drawer: the opening amount, plus the cash-payment sales, plus manual
   * ingresos, minus manual egresos and auto-linked tip withdrawals. Movements recorded after the
   * register closed are excluded, so a closed register's figures never change.
   */
  private ExpectedCash computeExpectedCash(CashSession session) {
    long sessionId = session.getId();
    List<Object[]> paymentRows = cashSessionRepository.sumPaymentsByMethodForSession(sessionId);
    List<CashSessionDetailResponse.PaymentMethodSummary> paymentSummary = new ArrayList<>();
    BigDecimal expectedCash =
        session.getOpeningCashAmount() != null ? session.getOpeningCashAmount() : BigDecimal.ZERO;
    for (Object[] row : paymentRows) {
      String method = String.valueOf(row[0]);
      BigDecimal amount = (BigDecimal) row[1];
      paymentSummary.add(new CashSessionDetailResponse.PaymentMethodSummary(method, amount));
      if ("CASH".equals(method)) {
        expectedCash = expectedCash.add(amount);
      }
    }

    // HU-73: tips left after the invoice was issued — and tips loaded by hand on the Propinas page
    // —
    // enter the register with their own payment method: they join the per-method breakdown and,
    // when paid in cash, the expected cash.
    List<Object[]> extraTipRows = new ArrayList<>();
    extraTipRows.addAll(
        invoiceLateTipRepository.sumByMethodForSession(sessionId, InvoiceStatus.ISSUED));
    extraTipRows.addAll(manualTipRepository.sumByMethodForSession(sessionId));
    for (Object[] row : extraTipRows) {
      String method = String.valueOf(row[0]);
      BigDecimal amount = (BigDecimal) row[1];
      boolean merged = false;
      for (int i = 0; i < paymentSummary.size(); i++) {
        if (paymentSummary.get(i).method().equals(method)) {
          paymentSummary.set(
              i,
              new CashSessionDetailResponse.PaymentMethodSummary(
                  method, paymentSummary.get(i).total().add(amount)));
          merged = true;
          break;
        }
      }
      if (!merged) {
        paymentSummary.add(new CashSessionDetailResponse.PaymentMethodSummary(method, amount));
      }
      if ("CASH".equals(method)) {
        expectedCash = expectedCash.add(amount);
      }
    }

    for (Object[] row : cashSessionRepository.sumMovementsByTypeForSession(sessionId)) {
      String type = String.valueOf(row[0]);
      BigDecimal amount = (BigDecimal) row[1];
      switch (type) {
        case "MANUAL_IN" -> expectedCash = expectedCash.add(amount);
        case "MANUAL_OUT", "TIP_WITHDRAWAL_OUT" -> expectedCash = expectedCash.subtract(amount);
        default -> {}
      }
    }

    return new ExpectedCash(expectedCash, paymentSummary);
  }

  private record ExpectedCash(
      BigDecimal expectedCash,
      List<CashSessionDetailResponse.PaymentMethodSummary> paymentSummary) {}

  private static CashMovementResponse toMovementDto(CashMovement m) {
    AppUser createdBy = m.getCreatedByUser();
    return new CashMovementResponse(
        m.getId(),
        m.getCashSession().getId(),
        m.getType(),
        m.getAmount(),
        m.getReason(),
        createdBy != null ? createdBy.getEmail() : null,
        m.getCreatedAt(),
        m.getTipWithdrawalId(),
        m.isAfterClose());
  }

  private static CashSessionResponse toDto(CashSession s) {
    return new CashSessionResponse(
        s.getId(),
        s.getTenant().getId(),
        s.getOpenedByUser().getId(),
        s.getOpenedByUser().getEmail(),
        s.getOpenedAt(),
        s.getOpeningCashAmount(),
        s.getClosedAt() == null);
  }
}
