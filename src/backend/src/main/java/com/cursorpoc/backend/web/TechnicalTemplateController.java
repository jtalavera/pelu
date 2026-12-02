package com.cursorpoc.backend.web;

import com.cursorpoc.backend.domain.enums.UserRole;
import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.technical.TechnicalRecordAccess;
import com.cursorpoc.backend.technical.TechnicalTemplateService;
import com.cursorpoc.backend.technical.TechnicalTemplateService.Update;
import com.cursorpoc.backend.technical.TechnicalTemplateService.View;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * HU-FTE-01 criterios 1, 2 y 8: Configuración → Catálogo — the template of each category of
 * services and the salon's switch «Avisar si falta el registro técnico antes de cobrar». Only the
 * administrator, only with the {@code TECHNICAL_RECORD} flag on, always for the caller's own salon.
 */
@RestController
@RequestMapping("/api/settings/technical-templates")
public class TechnicalTemplateController {

  private static final Logger log = LoggerFactory.getLogger(TechnicalTemplateController.class);

  private final TechnicalTemplateService service;
  private final TechnicalRecordAccess access;

  public TechnicalTemplateController(
      TechnicalTemplateService service, TechnicalRecordAccess access) {
    this.service = service;
    this.access = access;
  }

  @GetMapping
  public View get(@AuthenticationPrincipal FemmeUserPrincipal p) {
    long tenantId = admin(p);
    log.info("GET /api/settings/technical-templates method=GET tenantId={}", tenantId);
    View out = service.view(tenantId);
    log.info("GET /api/settings/technical-templates method=GET tenantId={} status=200", tenantId);
    return out;
  }

  @PutMapping
  public View put(@AuthenticationPrincipal FemmeUserPrincipal p, @RequestBody Update body) {
    long tenantId = admin(p);
    log.info("PUT /api/settings/technical-templates method=PUT tenantId={}", tenantId);
    try {
      View out = service.update(tenantId, body);
      log.info("PUT /api/settings/technical-templates method=PUT tenantId={} status=200", tenantId);
      return out;
    } catch (ResponseStatusException e) {
      log.error(
          "PUT /api/settings/technical-templates method=PUT tenantId={} status={} error={}",
          tenantId,
          e.getStatusCode().value(),
          e.getReason());
      throw e;
    }
  }

  private long admin(FemmeUserPrincipal p) {
    long tenantId = access.requireEnabled(p);
    if (p.getRole() != UserRole.ADMIN) {
      throw new ResponseStatusException(HttpStatus.FORBIDDEN, "FORBIDDEN");
    }
    return tenantId;
  }
}
