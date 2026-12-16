package com.cursorpoc.backend.web;

import com.cursorpoc.backend.security.FemmeUserPrincipal;
import com.cursorpoc.backend.technical.TechnicalRecordAccess;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Épica B, B0: the skeleton of the technical record behind its flag. {@code GET access} tells the
 * caller (administrator, professional or a PIN session of a shared device) whether the feature is
 * on for her salon; off, it answers {@code 403 TECHNICAL_RECORD_DISABLED} like every other call of
 * the feature will. The record itself arrives with B1.
 */
@RestController
@RequestMapping("/api/technical-record")
public class TechnicalRecordController {

  private static final Logger log = LoggerFactory.getLogger(TechnicalRecordController.class);

  private final TechnicalRecordAccess access;

  public TechnicalRecordController(TechnicalRecordAccess access) {
    this.access = access;
  }

  @GetMapping("/access")
  public Map<String, Boolean> access(@AuthenticationPrincipal FemmeUserPrincipal p) {
    long tenantId = access.requireEnabled(p);
    log.info("GET /api/technical-record/access method=GET tenantId={} status=200", tenantId);
    return Map.of("enabled", true);
  }
}
