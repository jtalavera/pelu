package com.cursorpoc.backend.notice;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Appointment;
import com.cursorpoc.backend.domain.Client;
import com.cursorpoc.backend.domain.ClientNoticeLog;
import com.cursorpoc.backend.domain.WhatsAppMessage;
import com.cursorpoc.backend.repository.AppointmentRepository;
import com.cursorpoc.backend.repository.ClientNoticeLogRepository;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.WhatsAppMessageRepository;
import com.cursorpoc.backend.web.dto.ClientNoticeItem;
import com.cursorpoc.backend.web.dto.PageResponse;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-106: the salon's log of notices to its clients — WhatsApp messages ({@code whatsapp_messages})
 * and emails ({@code client_notice_log}) in one list, newest first. Only the last {@code
 * retention-days} (90) are ever shown, even before the retention job has deleted the older rows.
 *
 * <p>The two sources are paged together by asking each for its newest {@code (page+1)*size} rows,
 * merging them and cutting the requested page: exact, and cheap for the window a person reads.
 */
@Service
public class ClientNoticeLogService {

  public static final String CHANNEL_WHATSAPP = "WHATSAPP";
  public static final String CHANNEL_EMAIL = "EMAIL";
  static final int MAX_PAGE_SIZE = 100;
  static final int MAX_WINDOW = 5_000;

  private final ClientNoticeLogRepository emailLog;
  private final WhatsAppMessageRepository whatsappLog;
  private final ClientRepository clients;
  private final AppointmentRepository appointments;
  private final FemmeTimeProperties timeProperties;
  private final int retentionDays;

  public ClientNoticeLogService(
      ClientNoticeLogRepository emailLog,
      WhatsAppMessageRepository whatsappLog,
      ClientRepository clients,
      AppointmentRepository appointments,
      FemmeTimeProperties timeProperties,
      @Value("${app.femme.notices.retention-days:90}") int retentionDays) {
    this.emailLog = emailLog;
    this.whatsappLog = whatsappLog;
    this.clients = clients;
    this.appointments = appointments;
    this.timeProperties = timeProperties;
    this.retentionDays = retentionDays;
  }

  /**
   * @param channel {@code ALL} (default), {@code WHATSAPP} or {@code EMAIL}
   * @param status {@code ALL} (default) or {@code PROBLEMS} (FAILED, and NOT_SENT for emails)
   * @param from / to calendar days {@code yyyy-MM-dd}, inclusive; «from» is never older than the
   *     retention period
   * @param q part of a client's name or of the recipient (number or email)
   */
  @Transactional(readOnly = true)
  public PageResponse<ClientNoticeItem> search(
      long tenantId,
      String channel,
      String status,
      String from,
      String to,
      String q,
      int page,
      int size) {
    String ch = channel == null || channel.isBlank() ? "ALL" : channel.trim().toUpperCase();
    if (!Set.of("ALL", CHANNEL_WHATSAPP, CHANNEL_EMAIL).contains(ch)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_NOTICE_FILTER");
    }
    String st = status == null || status.isBlank() ? "ALL" : status.trim().toUpperCase();
    if (!Set.of("ALL", "PROBLEMS").contains(st)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_NOTICE_FILTER");
    }
    boolean problemsOnly = st.equals("PROBLEMS");

    Instant floor = Instant.now().minus(Duration.ofDays(retentionDays));
    Instant fromInstant = parseDayStart(from);
    if (fromInstant == null || fromInstant.isBefore(floor)) {
      fromInstant = floor;
    }
    Instant toInstant = parseDayStart(to) == null ? null : parseDayStart(to).plusSeconds(86_400);
    if (toInstant != null && !fromInstant.isBefore(toInstant)) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_DATE_RANGE");
    }
    String needle = q == null || q.isBlank() ? null : q.trim();

    int safeSize = Math.min(Math.max(size, 1), MAX_PAGE_SIZE);
    int safePage = Math.max(page, 0);
    int window = (safePage + 1) * safeSize;
    if (window > MAX_WINDOW) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "PAGE_TOO_DEEP");
    }

    long total = 0;
    List<Row> merged = new ArrayList<>();
    if (!ch.equals(CHANNEL_WHATSAPP)) {
      Page<ClientNoticeLog> emails =
          emailLog.search(
              tenantId, fromInstant, toInstant, problemsOnly, needle, PageRequest.of(0, window));
      total += emails.getTotalElements();
      emails.forEach(n -> merged.add(new Row(n.getCreatedAt(), n.getId(), null, n)));
    }
    if (!ch.equals(CHANNEL_EMAIL)) {
      Page<WhatsAppMessage> whatsapps =
          whatsappLog.searchForNotices(
              tenantId, fromInstant, toInstant, problemsOnly, needle, PageRequest.of(0, window));
      total += whatsapps.getTotalElements();
      whatsapps.forEach(m -> merged.add(new Row(m.getQueuedAt(), m.getId(), m, null)));
    }
    merged.sort(
        Comparator.comparing(Row::at)
            .reversed()
            .thenComparing(r -> r.whatsapp() != null ? 1 : 0, Comparator.reverseOrder())
            .thenComparing(Row::id, Comparator.reverseOrder()));
    int start = Math.min(safePage * safeSize, merged.size());
    int end = Math.min(start + safeSize, merged.size());
    List<Row> slice = merged.subList(start, end);

    Map<Long, String> clientNames = clientNames(tenantId, slice);
    Map<Long, Instant> appointmentStarts = appointmentStarts(tenantId, slice);
    List<ClientNoticeItem> content =
        slice.stream().map(r -> toItem(r, clientNames, appointmentStarts)).toList();
    int totalPages = (int) ((total + safeSize - 1) / safeSize);
    return new PageResponse<>(content, safePage, safeSize, total, totalPages);
  }

  private record Row(Instant at, Long id, WhatsAppMessage whatsapp, ClientNoticeLog email) {}

  private ClientNoticeItem toItem(
      Row r, Map<Long, String> clientNames, Map<Long, Instant> appointmentStarts) {
    if (r.whatsapp() != null) {
      WhatsAppMessage m = r.whatsapp();
      String status =
          WhatsAppMessage.QUEUED.equals(m.getStatus())
                  || WhatsAppMessage.SENDING.equals(m.getStatus())
              ? "PENDING"
              : m.getStatus();
      return new ClientNoticeItem(
          "WA-" + m.getId(),
          CHANNEL_WHATSAPP,
          m.getPurpose(),
          m.getRecipient(),
          null,
          m.getTemplate(),
          status,
          m.getErrorCode(),
          m.getClientId(),
          m.getClientId() == null ? null : clientNames.get(m.getClientId()),
          m.getAppointmentId(),
          m.getAppointmentId() == null ? null : appointmentStarts.get(m.getAppointmentId()),
          null,
          m.getFallbackEmailSentAt() != null,
          m.getAttempts(),
          r.at());
    }
    ClientNoticeLog n = r.email();
    return new ClientNoticeItem(
        "EM-" + n.getId(),
        CHANNEL_EMAIL,
        n.getPurpose(),
        n.getRecipient(),
        n.getSubject(),
        null,
        n.getStatus(),
        n.getErrorCode(),
        n.getClientId(),
        n.getClientId() == null ? null : clientNames.get(n.getClientId()),
        n.getAppointmentId(),
        n.getAppointmentId() == null ? null : appointmentStarts.get(n.getAppointmentId()),
        n.getInvoiceId(),
        false,
        null,
        r.at());
  }

  private Map<Long, String> clientNames(long tenantId, List<Row> rows) {
    Set<Long> ids =
        rows.stream()
            .map(r -> r.whatsapp() != null ? r.whatsapp().getClientId() : r.email().getClientId())
            .filter(java.util.Objects::nonNull)
            .collect(Collectors.toSet());
    Map<Long, String> out = new HashMap<>();
    for (Client c : clients.findAllById(ids)) {
      out.put(c.getId(), c.getFullName());
    }
    return out;
  }

  private Map<Long, Instant> appointmentStarts(long tenantId, List<Row> rows) {
    Set<Long> ids =
        rows.stream()
            .map(
                r ->
                    r.whatsapp() != null
                        ? r.whatsapp().getAppointmentId()
                        : r.email().getAppointmentId())
            .filter(java.util.Objects::nonNull)
            .collect(Collectors.toSet());
    Map<Long, Instant> out = new HashMap<>();
    for (Appointment a : appointments.findAllById(ids)) {
      if (a.getTenant() != null && a.getTenant().getId() == tenantId) {
        out.put(a.getId(), a.getStartAt());
      }
    }
    return out;
  }

  private Instant parseDayStart(String day) {
    if (day == null || day.isBlank()) {
      return null;
    }
    try {
      return LocalDate.parse(day.trim()).atStartOfDay(timeProperties.zoneId()).toInstant();
    } catch (DateTimeParseException e) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "INVALID_DATE_RANGE");
    }
  }
}
