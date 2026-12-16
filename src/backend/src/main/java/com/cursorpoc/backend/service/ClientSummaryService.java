package com.cursorpoc.backend.service;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Invoice;
import com.cursorpoc.backend.domain.InvoiceLine;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.ServiceRecord;
import com.cursorpoc.backend.domain.ServiceRecordLine;
import com.cursorpoc.backend.domain.enums.ServiceKind;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.InvoiceRepository;
import com.cursorpoc.backend.web.dto.ClientSummaryResponse;
import com.cursorpoc.backend.web.dto.ClientSummaryResponse.ProductItem;
import com.cursorpoc.backend.web.dto.ClientSummaryResponse.ProfessionalRank;
import com.cursorpoc.backend.web.dto.ClientSummaryResponse.ServiceItem;
import com.cursorpoc.backend.web.dto.ClientSummaryResponse.TopService;
import com.cursorpoc.backend.web.dto.ClientSummaryResponse.UsualProfessional;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.Clock;
import java.time.Instant;
import java.time.LocalDate;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-67: aggregates a client's ISSUED invoices into the profile summary ("Historial"). The invoice
 * is the source of truth for what the client was charged: a sale issued without a ficha counts the
 * same as one that closed a ficha, and a voided invoice counts for nothing.
 */
@Service
public class ClientSummaryService {

  static final int LAST_ITEMS_LIMIT = 5;
  static final int RANKING_LIMIT = 5;
  static final int USUAL_PROFESSIONAL_WINDOW_MONTHS = 12;

  private final ClientRepository clientRepository;
  private final InvoiceRepository invoiceRepository;
  private final FemmeTimeProperties timeProperties;
  private final Clock clock;

  @Autowired
  public ClientSummaryService(
      ClientRepository clientRepository,
      InvoiceRepository invoiceRepository,
      FemmeTimeProperties timeProperties) {
    this(clientRepository, invoiceRepository, timeProperties, Clock.systemUTC());
  }

  ClientSummaryService(
      ClientRepository clientRepository,
      InvoiceRepository invoiceRepository,
      FemmeTimeProperties timeProperties,
      Clock clock) {
    this.clientRepository = clientRepository;
    this.invoiceRepository = invoiceRepository;
    this.timeProperties = timeProperties;
    this.clock = clock;
  }

  @Transactional(readOnly = true)
  public ClientSummaryResponse getSummary(long tenantId, long clientId) {
    clientRepository
        .findByIdAndTenant_Id(clientId, tenantId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));

    List<Invoice> invoices = invoiceRepository.findIssuedByClientWithLines(tenantId, clientId);

    // Window: from the same day 12 months ago (start of day, server zone) up to now.
    var zone = timeProperties.zoneId();
    LocalDate today = LocalDate.now(clock.withZone(zone));
    Instant windowStart =
        today.minusMonths(USUAL_PROFESSIONAL_WINDOW_MONTHS).atStartOfDay(zone).toInstant();

    Comparator<InvoiceLine> newestFirst =
        Comparator.comparing((InvoiceLine l) -> l.getInvoice().getIssuedAt())
            .thenComparing(InvoiceLine::getId, Comparator.nullsFirst(Comparator.naturalOrder()))
            .reversed();

    List<InvoiceLine> serviceLines = linesOfKind(invoices, ServiceKind.SERVICE, newestFirst);
    List<InvoiceLine> productLines = linesOfKind(invoices, ServiceKind.PRODUCT, newestFirst);

    // A visit is an invoice that billed at least one service (a products-only sale is not one).
    Instant lastVisitAt =
        serviceLines.isEmpty() ? null : serviceLines.get(0).getInvoice().getIssuedAt();

    // Spend and average ticket: everything invoiced in the window, products included.
    List<Invoice> inWindow =
        invoices.stream().filter(i -> !i.getIssuedAt().isBefore(windowStart)).toList();
    BigDecimal spent = null;
    BigDecimal averageTicket = null;
    if (!inWindow.isEmpty()) {
      spent = inWindow.stream().map(Invoice::getTotal).reduce(BigDecimal.ZERO, BigDecimal::add);
      averageTicket = spent.divide(BigDecimal.valueOf(inWindow.size()), 0, RoundingMode.HALF_UP);
    }

    return new ClientSummaryResponse(
        usualProfessionals(serviceLines, windowStart),
        lastVisitAt,
        spent,
        averageTicket,
        serviceLines.stream().limit(LAST_ITEMS_LIMIT).map(ClientSummaryService::toService).toList(),
        productLines.stream().limit(LAST_ITEMS_LIMIT).map(ClientSummaryService::toProduct).toList(),
        topServices(serviceLines),
        professionalRanking(serviceLines));
  }

  /**
   * Lines of the given catalog kind, newest first. Free-text lines (no catalog item) cannot be
   * classified, so they only count toward the money totals.
   */
  private static List<InvoiceLine> linesOfKind(
      List<Invoice> invoices, ServiceKind kind, Comparator<InvoiceLine> order) {
    return invoices.stream()
        .flatMap(i -> i.getLines().stream())
        .filter(l -> l.getSalonService() != null && l.getSalonService().getKind() == kind)
        .sorted(order)
        .toList();
  }

  /** Services the client gets most often (all invoices); ties A→Z. */
  private static List<TopService> topServices(List<InvoiceLine> serviceLines) {
    // Keyed by catalog id: two different services may share a name and must not be merged.
    Map<Long, String> names = new HashMap<>();
    Map<Long, Integer> counts = new LinkedHashMap<>();
    for (InvoiceLine line : serviceLines) {
      Long id = line.getSalonService().getId();
      names.put(id, line.getSalonService().getName());
      counts.merge(id, line.getQuantity(), Integer::sum);
    }
    return counts.entrySet().stream()
        .sorted(
            Comparator.comparing((Map.Entry<Long, Integer> e) -> e.getValue())
                .reversed()
                .thenComparing(e -> names.get(e.getKey()), String.CASE_INSENSITIVE_ORDER))
        .limit(RANKING_LIMIT)
        .map(e -> new TopService(names.get(e.getKey()), e.getValue()))
        .toList();
  }

  /** Professionals who attend the client, most services first; ties A→Z. */
  private static List<ProfessionalRank> professionalRanking(List<InvoiceLine> serviceLines) {
    Map<Long, Professional> byId = new HashMap<>();
    Map<Long, Integer> counts = new HashMap<>();
    for (InvoiceLine line : serviceLines) {
      Professional p = professionalOf(line);
      if (p == null) {
        continue;
      }
      byId.put(p.getId(), p);
      counts.merge(p.getId(), 1, Integer::sum);
    }
    return counts.entrySet().stream()
        .sorted(
            Comparator.comparing((Map.Entry<Long, Integer> e) -> e.getValue())
                .reversed()
                .thenComparing(
                    e -> byId.get(e.getKey()).getDisplayName(), String.CASE_INSENSITIVE_ORDER))
        .limit(RANKING_LIMIT)
        .map(
            e -> {
              Professional p = byId.get(e.getKey());
              return new ProfessionalRank(
                  p.getId(), p.getDisplayName(), p.isActive(), e.getValue());
            })
        .toList();
  }

  /** The professional(s) with the most services in the window; ties are all returned, A→Z. */
  private static List<UsualProfessional> usualProfessionals(
      List<InvoiceLine> serviceLines, Instant windowStart) {
    Map<Long, Professional> byId = new HashMap<>();
    Map<Long, Integer> counts = new HashMap<>();
    for (InvoiceLine line : serviceLines) {
      Professional p = professionalOf(line);
      if (p == null || line.getInvoice().getIssuedAt().isBefore(windowStart)) {
        continue;
      }
      byId.put(p.getId(), p);
      counts.merge(p.getId(), 1, Integer::sum);
    }
    int max = counts.values().stream().max(Integer::compare).orElse(0);
    return counts.entrySet().stream()
        .filter(e -> e.getValue() == max)
        .map(e -> byId.get(e.getKey()))
        .sorted(Comparator.comparing(Professional::getDisplayName, String.CASE_INSENSITIVE_ORDER))
        .map(p -> new UsualProfessional(p.getId(), p.getDisplayName(), p.isActive(), max))
        .toList();
  }

  /**
   * The professional who did the line. Invoices issued before lines carried one fall back to the
   * ficha they closed: the same service on the ficha names who performed it.
   */
  private static Professional professionalOf(InvoiceLine line) {
    if (line.getProfessional() != null) {
      return line.getProfessional();
    }
    ServiceRecord ficha = line.getInvoice().getServiceRecord();
    if (ficha == null || line.getSalonService() == null) {
      return null;
    }
    return ficha.getLines().stream()
        .filter(
            fl ->
                fl.getProfessional() != null
                    && fl.getSalonService() != null
                    && Objects.equals(fl.getSalonService().getId(), line.getSalonService().getId()))
        .map(ServiceRecordLine::getProfessional)
        .findFirst()
        .orElse(null);
  }

  private static ServiceItem toService(InvoiceLine line) {
    Professional p = professionalOf(line);
    return new ServiceItem(
        line.getInvoice().getIssuedAt(),
        line.getSalonService().getName(),
        p == null ? null : p.getId(),
        p == null ? null : p.getDisplayName(),
        // What the client actually paid for the line (after its own discount).
        line.getLineTotal());
  }

  private static ProductItem toProduct(InvoiceLine line) {
    return new ProductItem(
        line.getInvoice().getIssuedAt(),
        line.getSalonService().getName(),
        line.getQuantity(),
        line.getUnitPrice());
  }
}
