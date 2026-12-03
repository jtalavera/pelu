package com.cursorpoc.backend.web;

import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.technical.TechnicalEntryService;
import com.cursorpoc.backend.technical.TechnicalRecordAccess;
import com.cursorpoc.backend.web.dto.PageResponse;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-FTE-03: the technical records of a client's past visits, to start a new one from the last (or
 * from any other). Flag {@code TECHNICAL_RECORD}; the administrator and the professional reach it
 * (both may read the client's history). Logs request and response with the salon (CLAUDE.md).
 */
@RestController
@RequestMapping("/api/clients/{clientId}/technical-entries")
public class TechnicalHistoryController {

  private static final Logger log = LoggerFactory.getLogger(TechnicalHistoryController.class);
  private static final int DEFAULT_LIMIT = 20;
  private static final int DEFAULT_PAGE_SIZE = 10;
  private static final int MAX_LIMIT = 100;

  private final TechnicalEntryService service;
  private final TechnicalRecordAccess access;

  public TechnicalHistoryController(TechnicalEntryService service, TechnicalRecordAccess access) {
    this.service = service;
    this.access = access;
  }

  /**
   * Without {@code page} (nor {@code size}) it is the plain list of the latest {@code limit}
   * records that «Usar la fórmula de la última visita» draws from; with them it is a {@link
   * PageResponse} for the client's technical history (HU-FTE-04).
   */
  @GetMapping
  public Object history(
      @AuthenticationPrincipal FemmeUserPrincipal p,
      @PathVariable long clientId,
      @RequestParam(required = false) String template,
      @RequestParam(required = false) Long professionalId,
      @RequestParam(required = false) Long excludeRecordId,
      @RequestParam(required = false) Integer limit,
      @RequestParam(required = false) Integer page,
      @RequestParam(required = false) Integer size) {
    long tenantId = access.requireEnabled(p);
    String route = "GET /api/clients/{id}/technical-entries";
    log.info("{} method=GET tenantId={} clientId={}", route, tenantId, clientId);
    try {
      Object out;
      if (page != null || size != null) {
        int s = size == null ? DEFAULT_PAGE_SIZE : Math.max(1, Math.min(size, MAX_LIMIT));
        out =
            service.historyPage(
                tenantId,
                clientId,
                template,
                professionalId,
                excludeRecordId,
                page == null ? 0 : page,
                s);
      } else {
        int n = limit == null ? DEFAULT_LIMIT : Math.max(1, Math.min(limit, MAX_LIMIT));
        out = service.history(tenantId, clientId, template, professionalId, excludeRecordId, n);
      }
      log.info("{} method=GET tenantId={} clientId={} status=200", route, tenantId, clientId);
      return out;
    } catch (ResponseStatusException e) {
      log.error(
          "{} method=GET tenantId={} clientId={} status={} error={}",
          route,
          tenantId,
          clientId,
          e.getStatusCode().value(),
          e.getReason());
      throw e;
    }
  }
}
