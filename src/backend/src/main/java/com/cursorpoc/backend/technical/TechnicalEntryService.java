package com.cursorpoc.backend.technical;

import com.cursorpoc.backend.config.FemmeTimeProperties;
import com.cursorpoc.backend.domain.Professional;
import com.cursorpoc.backend.domain.SalonService;
import com.cursorpoc.backend.domain.ServiceRecord;
import com.cursorpoc.backend.domain.ServiceRecordLine;
import com.cursorpoc.backend.domain.TechnicalEntry;
import com.cursorpoc.backend.domain.TechnicalSettings;
import com.cursorpoc.backend.domain.enums.ServiceKind;
import com.cursorpoc.backend.domain.enums.ServiceRecordStatus;
import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.repository.ClientRepository;
import com.cursorpoc.backend.repository.ProfessionalRepository;
import com.cursorpoc.backend.repository.SalonServiceRepository;
import com.cursorpoc.backend.repository.ServiceRecordRepository;
import com.cursorpoc.backend.repository.TechnicalEntryRepository;
import com.cursorpoc.backend.repository.TechnicalSettingsRepository;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.web.dto.PageResponse;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.hibernate.Hibernate;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.ObjectMapper;

/**
 * HU-FTE-01: the technical record of each visit, inside the service record (ficha). One record per
 * (ficha, service, professional); editing or recreating the ficha's lines never deletes it.
 *
 * <ul>
 *   <li>The administrator edits any record of an OPEN ficha; on a CHARGED one only with a mandatory
 *       reason, which stays in {@code audit_log} (criterio 6). A VOIDED ficha keeps its records
 *       read-only (criterio 7).
 *   <li>A professional edits her OWN records while the ficha is open and from today, and reads
 *       those of a ficha from today; a charged ficha is read-only for her (criterios 5 y 6).
 *   <li>The values follow the template's schema (criterio 9), carry no amounts (criterio 10) and
 *       never cross salons: another salon's ficha is a {@code 404} (criterio 11).
 * </ul>
 */
@Service
public class TechnicalEntryService {

  static final int REASON_MAX = 500;

  /** One saved record, with whether the caller may edit it. */
  public record EntryView(
      long id,
      long serviceId,
      String serviceName,
      long professionalId,
      String professionalName,
      String template,
      int schemaVersion,
      Map<String, Object> values,
      Long basedOnEntryId,
      Instant createdAt,
      Instant updatedAt,
      boolean editable) {}

  /**
   * A (service, professional) of the ficha whose category asks for a record; {@code entryId} is
   * null while it is missing.
   */
  public record Slot(
      long serviceId,
      String serviceName,
      long professionalId,
      String professionalName,
      String template,
      Long entryId,
      boolean editable) {}

  public record RecordView(
      long serviceRecordId,
      long clientId,
      String serviceRecordStatus,
      boolean correctionRequired,
      boolean warnBeforeCharge,
      List<Slot> slots,
      List<EntryView> entries,
      List<EntryView> orphans) {}

  public record PutRequest(
      Long serviceId,
      Long professionalId,
      Map<String, Object> values,
      String correctionReason,
      Long basedOnEntryId) {}

  /**
   * What a save did; {@code corrected} says a charged ficha was corrected (the controller audits it
   * with its reason).
   */
  public record Saved(EntryView entry, boolean corrected, String reason) {}

  /** One record of the client's past visits (HU-FTE-03), to start from or to browse. */
  public record HistoryItem(
      long entryId,
      long serviceRecordId,
      Instant visitDate,
      long serviceId,
      String serviceName,
      long professionalId,
      String professionalName,
      String template,
      int schemaVersion,
      Map<String, Object> values,
      List<Long> unavailableProductIds) {}

  private final TechnicalEntryRepository entries;
  private final ServiceRecordRepository records;
  private final SalonServiceRepository services;
  private final ProfessionalRepository professionals;
  private final TechnicalSettingsRepository settings;
  private final ClientRepository clients;
  private final FemmeTimeProperties timeProperties;
  private final ObjectMapper objectMapper;

  public TechnicalEntryService(
      TechnicalEntryRepository entries,
      ServiceRecordRepository records,
      SalonServiceRepository services,
      ProfessionalRepository professionals,
      TechnicalSettingsRepository settings,
      ClientRepository clients,
      FemmeTimeProperties timeProperties,
      ObjectMapper objectMapper) {
    this.entries = entries;
    this.records = records;
    this.services = services;
    this.professionals = professionals;
    this.settings = settings;
    this.clients = clients;
    this.timeProperties = timeProperties;
    this.objectMapper = objectMapper;
  }

  // ── Read ──────────────────────────────────────────────────────────────────────────────────

  @Transactional(readOnly = true)
  public RecordView view(long tenantId, long recordId, FemmeUserPrincipal caller) {
    ServiceRecord record = visibleRecord(tenantId, recordId, caller);
    Hibernate.initialize(record.getLines());
    return build(tenantId, record, caller);
  }

  private RecordView build(long tenantId, ServiceRecord record, FemmeUserPrincipal caller) {
    List<TechnicalEntry> saved =
        entries.findByTenantIdAndServiceRecordIdOrderByIdAsc(tenantId, record.getId());
    Map<String, TechnicalEntry> byKey = new LinkedHashMap<>();
    for (TechnicalEntry e : saved) {
      byKey.put(key(e.getSalonServiceId(), e.getProfessionalId()), e);
    }
    List<Slot> slots = new ArrayList<>();
    List<EntryView> shown = new ArrayList<>();
    java.util.Set<String> seen = new java.util.HashSet<>();
    for (ServiceRecordLine line : record.getLines()) {
      Professional pro = line.getProfessional();
      String template = line.getSalonService().getCategory().getTechnicalTemplate();
      if (pro == null || template == null) {
        continue;
      }
      long serviceId = line.getSalonService().getId();
      String k = key(serviceId, pro.getId());
      if (!seen.add(k)) {
        continue; // two lines of the same service and professional share one record
      }
      TechnicalEntry entry = byKey.get(k);
      boolean editable = canEdit(record, caller, pro.getId());
      slots.add(
          new Slot(
              serviceId,
              line.getSalonService().getName(),
              pro.getId(),
              pro.getDisplayName(),
              template,
              entry == null ? null : entry.getId(),
              editable));
      if (entry != null) {
        shown.add(toView(entry, line.getSalonService().getName(), pro.getDisplayName(), editable));
      }
    }
    List<EntryView> orphans = new ArrayList<>();
    for (Map.Entry<String, TechnicalEntry> e : byKey.entrySet()) {
      if (!seen.contains(e.getKey())) {
        TechnicalEntry o = e.getValue();
        orphans.add(
            toView(
                o,
                services.findById(o.getSalonServiceId()).map(SalonService::getName).orElse("—"),
                professionals
                    .findById(o.getProfessionalId())
                    .map(Professional::getDisplayName)
                    .orElse("—"),
                canEdit(record, caller, o.getProfessionalId())));
      }
    }
    boolean warn =
        settings.findById(tenantId).map(TechnicalSettings::isWarnBeforeCharge).orElse(false);
    return new RecordView(
        record.getId(),
        record.getClient().getId(),
        record.getStatus().name(),
        record.getStatus() == ServiceRecordStatus.CLOSED && isAdmin(caller),
        warn,
        slots,
        shown,
        orphans);
  }

  // ── Write ─────────────────────────────────────────────────────────────────────────────────

  @Transactional
  public Saved put(long tenantId, long recordId, FemmeUserPrincipal caller, PutRequest request) {
    if (request == null || request.serviceId() == null || request.professionalId() == null) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TECHNICAL_ENTRY_TARGET_REQUIRED");
    }
    ServiceRecord record = visibleRecord(tenantId, recordId, caller);
    Hibernate.initialize(record.getLines());
    String reason =
        requireWritable(record, caller, request.professionalId(), request.correctionReason());

    ServiceRecordLine line =
        record.getLines().stream()
            .filter(
                l ->
                    l.getProfessional() != null
                        && l.getProfessional().getId().equals(request.professionalId())
                        && l.getSalonService().getId().equals(request.serviceId()))
            .findFirst()
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.BAD_REQUEST, "TECHNICAL_ENTRY_SERVICE_NOT_IN_RECORD"));
    String templateName = line.getSalonService().getCategory().getTechnicalTemplate();
    TechnicalTemplate template =
        TechnicalTemplate.parse(templateName)
            .orElseThrow(
                () ->
                    new ResponseStatusException(
                        HttpStatus.BAD_REQUEST, "TECHNICAL_TEMPLATE_NOT_ASSIGNED"));
    TechnicalEntry entry =
        entries
            .findByServiceRecordIdAndSalonServiceIdAndProfessionalId(
                recordId, request.serviceId(), request.professionalId())
            .orElse(null);
    Map<String, Object> previous =
        entry == null
            ? Map.of()
            : objectMapper.readValue(
                entry.getValuesJson(), new TypeReference<Map<String, Object>>() {});
    Map<String, Object> values =
        TechnicalEntrySchema.validate(
            template, request.values(), productLookup(tenantId), previous);

    // HU-FTE-03 criterio 6: a new base must be a record of THIS ficha's client and template. One
    // that is already saved stays linked even if the ficha later changes client.
    if (request.basedOnEntryId() != null
        && (entry == null || !request.basedOnEntryId().equals(entry.getBasedOnEntryId()))) {
      requireValidBase(tenantId, record, template, request.basedOnEntryId());
    }

    Instant now = Instant.now();
    if (entry == null) {
      entry = new TechnicalEntry(tenantId, recordId, request.serviceId(), request.professionalId());
      entry.setCreatedAt(now);
      entry.setCreatedByUserId(caller.getUserId());
    }
    entry.setTemplate(template.name());
    entry.setSchemaVersion(TechnicalEntrySchema.VERSION);
    entry.setValuesJson(objectMapper.writeValueAsString(values));
    if (request.basedOnEntryId() != null) {
      entry.setBasedOnEntryId(request.basedOnEntryId());
    }
    entry.setUpdatedAt(now);
    entry.setUpdatedByUserId(caller.getUserId());
    TechnicalEntry saved = entries.saveAndFlush(entry);
    return new Saved(
        toView(
            saved, line.getSalonService().getName(), line.getProfessional().getDisplayName(), true),
        reason != null,
        reason);
  }

  /**
   * Deletes one record (e.g. an orphan the salon does not want to keep). Returns the reason when a
   * charged ficha was corrected.
   */
  @Transactional
  public Saved delete(
      long tenantId,
      long recordId,
      long entryId,
      FemmeUserPrincipal caller,
      String correctionReason) {
    ServiceRecord record = visibleRecord(tenantId, recordId, caller);
    TechnicalEntry entry =
        entries
            .findByIdAndTenantId(entryId, tenantId)
            .filter(e -> e.getServiceRecordId().equals(recordId))
            .orElseThrow(
                () ->
                    new ResponseStatusException(HttpStatus.NOT_FOUND, "TECHNICAL_ENTRY_NOT_FOUND"));
    String reason = requireWritable(record, caller, entry.getProfessionalId(), correctionReason);
    entries.delete(entry);
    return new Saved(null, reason != null, reason);
  }

  // ── Rules ─────────────────────────────────────────────────────────────────────────────────

  /**
   * Who sees a ficha's records: the administrator any ficha of her salon; a professional only a
   * ficha created TODAY (any status, the charged one read-only). Anything else is a {@code 404}.
   */
  private ServiceRecord visibleRecord(long tenantId, long recordId, FemmeUserPrincipal caller) {
    ServiceRecord record =
        records
            .findByIdAndTenant_Id(recordId, tenantId)
            .orElseThrow(
                () ->
                    new ResponseStatusException(HttpStatus.NOT_FOUND, "SERVICE_RECORD_NOT_FOUND"));
    if (!isAdmin(caller) && !createdToday(record)) {
      throw new ResponseStatusException(HttpStatus.NOT_FOUND, "SERVICE_RECORD_NOT_FOUND");
    }
    return record;
  }

  /** Whether the caller may edit the record of {@code professionalId} on this ficha right now. */
  private boolean canEdit(ServiceRecord record, FemmeUserPrincipal caller, long professionalId) {
    ServiceRecordStatus status = record.getStatus();
    if (status == ServiceRecordStatus.VOIDED) {
      return false;
    }
    if (isAdmin(caller)) {
      return true; // an open ficha freely, a charged one with a reason
    }
    return status == ServiceRecordStatus.OPEN
        && createdToday(record)
        && caller.getProfessionalId() != null
        && caller.getProfessionalId() == professionalId;
  }

  /**
   * Throws if the caller may not write, and returns the correction reason when a CHARGED ficha is
   * being corrected by the administrator (mandatory), {@code null} otherwise.
   */
  private String requireWritable(
      ServiceRecord record, FemmeUserPrincipal caller, long professionalId, String reason) {
    if (record.getStatus() == ServiceRecordStatus.VOIDED) {
      throw new ResponseStatusException(HttpStatus.CONFLICT, "SERVICE_RECORD_VOIDED");
    }
    if (!isAdmin(caller)) {
      if (caller.getProfessionalId() == null || caller.getProfessionalId() != professionalId) {
        throw new ResponseStatusException(HttpStatus.FORBIDDEN, "TECHNICAL_ENTRY_NOT_OWN");
      }
      if (record.getStatus() != ServiceRecordStatus.OPEN) {
        throw new ResponseStatusException(HttpStatus.CONFLICT, "SERVICE_RECORD_NOT_OPEN");
      }
      return null;
    }
    if (record.getStatus() == ServiceRecordStatus.CLOSED) {
      String why = reason == null ? "" : reason.trim();
      if (why.isEmpty()) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CORRECTION_REASON_REQUIRED");
      }
      if (why.length() > REASON_MAX) {
        throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "CORRECTION_REASON_TOO_LONG");
      }
      return why;
    }
    return null;
  }

  private static boolean isAdmin(FemmeUserPrincipal caller) {
    return caller.getRole() != UserRole.PROFESSIONAL;
  }

  private boolean createdToday(ServiceRecord record) {
    ZoneId zone = timeProperties.zoneId();
    LocalDate today = LocalDate.now(zone);
    return !record.getCreatedAt().isBefore(today.atStartOfDay(zone).toInstant())
        && record.getCreatedAt().isBefore(today.plusDays(1).atStartOfDay(zone).toInstant());
  }

  private static String key(long serviceId, long professionalId) {
    return serviceId + ":" + professionalId;
  }

  private EntryView toView(
      TechnicalEntry e, String serviceName, String professionalName, boolean editable) {
    Map<String, Object> values =
        objectMapper.readValue(e.getValuesJson(), new TypeReference<Map<String, Object>>() {});
    return new EntryView(
        e.getId(),
        e.getSalonServiceId(),
        serviceName,
        e.getProfessionalId(),
        professionalName,
        e.getTemplate(),
        e.getSchemaVersion(),
        values,
        e.getBasedOnEntryId(),
        e.getCreatedAt(),
        e.getUpdatedAt(),
        editable);
  }

  private TechnicalEntrySchema.ProductLookup productLookup(long tenantId) {
    return id ->
        services
            .findByIdAndTenant_Id(id, tenantId)
            .filter(p -> p.getKind() == ServiceKind.PRODUCT)
            .map(p -> new TechnicalEntrySchema.ProductRef(p.getId(), p.getName(), p.isActive()))
            .orElse(null);
  }

  private void requireValidBase(
      long tenantId, ServiceRecord record, TechnicalTemplate template, long baseId) {
    TechnicalEntry base = entries.findByIdAndTenantId(baseId, tenantId).orElse(null);
    ServiceRecord baseRecord =
        base == null
            ? null
            : records.findByIdAndTenant_Id(base.getServiceRecordId(), tenantId).orElse(null);
    if (base == null
        || baseRecord == null
        || !baseRecord.getClient().getId().equals(record.getClient().getId())
        || !template.name().equals(base.getTemplate())) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "TECHNICAL_ENTRY_BASE_INVALID");
    }
  }

  // ── History (HU-FTE-03) ───────────────────────────────────────────────────────────────────

  /**
   * The technical records of the client's past visits (voided fichas excluded), newest first, to
   * start a new one from the last (HU-FTE-03) or to browse (HU-FTE-04). {@code template} and {@code
   * professionalId} narrow it, {@code excludeRecordId} leaves out the ficha being edited. A product
   * that is no longer available is listed in {@code unavailableProductIds} so the screen can turn
   * it into free text.
   */
  @Transactional(readOnly = true)
  public List<HistoryItem> history(
      long tenantId,
      long clientId,
      String template,
      Long professionalId,
      Long excludeRecordId,
      int limit) {
    return historyPage(tenantId, clientId, template, professionalId, excludeRecordId, 0, limit)
        .content();
  }

  /** One page of {@link #history}: {@code page} is 0-based, like the other paged endpoints. */
  @Transactional(readOnly = true)
  public PageResponse<HistoryItem> historyPage(
      long tenantId,
      long clientId,
      String template,
      Long professionalId,
      Long excludeRecordId,
      int page,
      int size) {
    clients
        .findByIdAndTenant_Id(clientId, tenantId)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "CLIENT_NOT_FOUND"));
    List<ServiceRecord> fichas =
        records.findByTenant_IdAndClient_IdAndStatusNotOrderByCreatedAtDesc(
            tenantId, clientId, ServiceRecordStatus.VOIDED);
    Map<Long, ServiceRecord> byId = new LinkedHashMap<>();
    for (ServiceRecord f : fichas) {
      if (excludeRecordId == null || !excludeRecordId.equals(f.getId())) {
        byId.put(f.getId(), f);
      }
    }
    int safeSize = Math.max(1, size);
    int safePage = Math.max(0, page);
    if (byId.isEmpty()) {
      return new PageResponse<>(List.of(), safePage, safeSize, 0, 0);
    }
    List<TechnicalEntry> found =
        new ArrayList<>(entries.findByTenantIdAndServiceRecordIdIn(tenantId, byId.keySet()));
    found.removeIf(
        e ->
            (template != null && !template.equalsIgnoreCase(e.getTemplate()))
                || (professionalId != null && !professionalId.equals(e.getProfessionalId())));
    found.sort(
        (a, b) -> {
          int c =
              byId.get(b.getServiceRecordId())
                  .getCreatedAt()
                  .compareTo(byId.get(a.getServiceRecordId()).getCreatedAt());
          return c != 0 ? c : Long.compare(b.getId(), a.getId());
        });
    long total = found.size();
    int totalPages = (int) ((total + safeSize - 1) / safeSize);
    int from = (int) Math.min((long) safePage * safeSize, total);
    int to = (int) Math.min(from + (long) safeSize, total);
    TechnicalEntrySchema.ProductLookup lookup = productLookup(tenantId);
    List<HistoryItem> out = new ArrayList<>();
    for (TechnicalEntry e : found.subList(from, to)) {
      Map<String, Object> values =
          objectMapper.readValue(e.getValuesJson(), new TypeReference<Map<String, Object>>() {});
      List<Long> unavailable = new ArrayList<>();
      for (Long productId : productIds(values)) {
        var ref = lookup.find(productId);
        if ((ref == null || !ref.active()) && !unavailable.contains(productId)) {
          unavailable.add(productId);
        }
      }
      out.add(
          new HistoryItem(
              e.getId(),
              e.getServiceRecordId(),
              byId.get(e.getServiceRecordId()).getCreatedAt(),
              e.getSalonServiceId(),
              services.findById(e.getSalonServiceId()).map(SalonService::getName).orElse("—"),
              e.getProfessionalId(),
              professionals
                  .findById(e.getProfessionalId())
                  .map(Professional::getDisplayName)
                  .orElse("—"),
              e.getTemplate(),
              e.getSchemaVersion(),
              values,
              unavailable));
    }
    return new PageResponse<>(out, safePage, safeSize, total, totalPages);
  }

  private static List<Long> productIds(Map<String, Object> values) {
    List<Long> ids = new ArrayList<>();
    if (values.get("blocks") instanceof List<?> blocks) {
      for (Object b : blocks) {
        if (b instanceof Map<?, ?> block && block.get("components") instanceof List<?> comps) {
          for (Object c : comps) {
            if (c instanceof Map<?, ?> comp && comp.get("productId") instanceof Number id) {
              ids.add(id.longValue());
            }
          }
        }
      }
    }
    return ids;
  }

  /** For tests and the controller: the saved record of a key, if any. */
  Optional<TechnicalEntry> find(long recordId, long serviceId, long professionalId) {
    return entries.findByServiceRecordIdAndSalonServiceIdAndProfessionalId(
        recordId, serviceId, professionalId);
  }
}
