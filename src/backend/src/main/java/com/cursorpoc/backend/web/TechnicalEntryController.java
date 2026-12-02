package com.cursorpoc.backend.web;

import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.service.AuditLogService;
import com.cursorpoc.backend.technical.TechnicalEntryService;
import com.cursorpoc.backend.technical.TechnicalEntryService.PutRequest;
import com.cursorpoc.backend.technical.TechnicalEntryService.RecordView;
import com.cursorpoc.backend.technical.TechnicalEntryService.Saved;
import com.cursorpoc.backend.technical.TechnicalRecordAccess;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-FTE-01: the technical record of a ficha (service record). Flag {@code TECHNICAL_RECORD} (403
 * {@code TECHNICAL_RECORD_DISABLED} when off); the administrator, the professional and a PIN
 * session of a shared device reach it, and the service trims what each may see and edit. Every call
 * logs its request and its response with the salon (CLAUDE.md), and a refusal at ERROR level.
 */
@RestController
@RequestMapping("/api/service-records/{recordId}/technical-entries")
public class TechnicalEntryController {

  private static final Logger log = LoggerFactory.getLogger(TechnicalEntryController.class);

  private final TechnicalEntryService service;
  private final TechnicalRecordAccess access;
  private final AuditLogService audit;

  public TechnicalEntryController(
      TechnicalEntryService service, TechnicalRecordAccess access, AuditLogService audit) {
    this.service = service;
    this.access = access;
    this.audit = audit;
  }

  @GetMapping
  public RecordView get(
      @AuthenticationPrincipal FemmeUserPrincipal p, @PathVariable long recordId) {
    return run(p, "GET", recordId, tenantId -> service.view(tenantId, recordId, p));
  }

  @PutMapping
  public RecordView put(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable long recordId,
      @RequestBody PutRequest body) {
    return run(
        p,
        "PUT",
        recordId,
        tenantId -> {
          Saved saved = service.put(tenantId, recordId, p, body);
          if (saved.corrected()) {
            // RT-08: a charged ficha was corrected; the reason stays in the audit trail.
            audit.recordBusinessActionWithDetail(
                p,
                "technical-entries",
                "correct-charged",
                String.valueOf(saved.entry().id()),
                saved.reason());
          }
          return service.view(tenantId, recordId, p);
        });
  }

  @DeleteMapping("/{entryId}")
  public RecordView delete(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable long recordId,
      @PathVariable long entryId,
      @RequestParam(required = false) String reason) {
    return run(
        p,
        "DELETE",
        recordId,
        tenantId -> {
          Saved saved = service.delete(tenantId, recordId, entryId, p, reason);
          if (saved.corrected()) {
            audit.recordBusinessActionWithDetail(
                p, "technical-entries", "delete-charged", String.valueOf(entryId), saved.reason());
          }
          return service.view(tenantId, recordId, p);
        });
  }

  private RecordView run(
      FemmeUserPrincipal p,
      String method,
      long recordId,
      java.util.function.LongFunction<RecordView> action) {
    long tenantId = access.requireEnabled(p);
    String route = method + " /api/service-records/{id}/technical-entries";
    log.info("{} method={} tenantId={} recordId={}", route, method, tenantId, recordId);
    try {
      RecordView out = action.apply(tenantId);
      log.info(
          "{} method={} tenantId={} recordId={} status=200", route, method, tenantId, recordId);
      return out;
    } catch (ResponseStatusException e) {
      log.error(
          "{} method={} tenantId={} recordId={} status={} error={}",
          route,
          method,
          tenantId,
          recordId,
          e.getStatusCode().value(),
          e.getReason());
      throw e;
    }
  }
}
